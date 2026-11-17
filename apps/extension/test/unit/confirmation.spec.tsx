// @vitest-environment jsdom
// phase_ui_panel.md U7: masked previews (U.22), the confirmation card (U.23), the on-page outline
// (U.24), and the message/port plumbing between them.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyRisk, riskReasons, type RiskSignals } from '../../src/host/actions/risk';
import { Vault } from '../../src/host/privacy/vault';
import { bootContentScript, type PortLike } from '../../src/content/port';
import { OVERLAY_HOST_TAG, TargetOutline } from '../../src/content/overlay/target-outline';
import { extractScreenGraph } from '../../src/content/screen-graph/extractor';
import { ContainerResolver, createNodeIdentityRegistry } from '../../src/content/screen-graph/identity';
import { isHostToContentMessage, PORT_NAME, type WireAction } from '../../src/shared/messages';
import { actionLine, CONFIRM_TIMEOUT_MS, ConfirmAction } from '../../src/ui/ConfirmAction';
import { confirmRequest } from './status-actions';

class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', StubResizeObserver);

/** jsdom has no layout: give the test button a box and make it the topmost element everywhere,
 * so the screen-graph extractor keeps it as a visible node. */
function layoutButton(): HTMLElement {
  document.body.innerHTML = '<button id="t">Sign in</button>';
  const el = document.getElementById('t')!;
  el.getBoundingClientRect = () => new DOMRect(10, 10, 80, 30);
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [el] });
  return el;
}

const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
  document.body.innerHTML = '';
  for (const host of document.querySelectorAll(OVERLAY_HOST_TAG)) host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  act(() => render(vnode, el));
  return el;
}
const button = (root: Element, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const key = (target: Element, init: KeyboardEventInit) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));

// ---------------------------------------------------------------------------------------------
// U.22 — masked preview, built in the vault
// ---------------------------------------------------------------------------------------------

describe('Vault.preview (U.22)', () => {
  const ctx = { originKey: 'o', stepId: 's-1', class: 'CRITICAL' as const };

  it('shows only the last 4 characters behind bullets, never the value', () => {
    const vault = new Vault();
    const ref = vault.mint('AADHAAR', '2345 6789 0124', ctx);
    const preview = vault.preview(ref, true)!;
    expect(preview).toBe('••••••••0124');
    expect(preview).not.toContain('2345');
    expect(preview).not.toContain('6789');
  });

  it('bullets are capped at 8, so the exact length of a long value is not shown', () => {
    const vault = new Vault();
    const ref = vault.mint('EMAIL', 'a.very.long.address@example.com', { ...ctx, class: 'HIGH' });
    expect(vault.preview(ref, true)).toBe('••••••••.com');
  });

  it('a secret (revealTail false) shows bullets only, always 8 of them', () => {
    const vault = new Vault();
    const short = vault.mint('PASSWORD', 'hunter2!', ctx);
    const long = vault.mint('PASSWORD', 'correct-horse-battery-staple', ctx);
    expect(vault.preview(short, false)).toBe('••••••••');
    expect(vault.preview(long, false)).toBe('••••••••');
  });

  it('a value under 8 characters shows no characters at all', () => {
    const vault = new Vault();
    const ref = vault.mint('PIN_CODE', '560001', { ...ctx, class: 'MEDIUM' });
    expect(vault.preview(ref, true)).toBe('••••••••');
  });

  it('an unknown ref has no preview', () => {
    expect(new Vault().preview('⟪AADHAAR#9⟫', true)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------
// Risk reasons: one per rule classifyRisk applies
// ---------------------------------------------------------------------------------------------

describe('riskReasons', () => {
  const click: WireAction = { op: 'click', node: 'n-1' };

  it('every signal that raises the level has a reason, and a level above low always has one', () => {
    const all: Array<keyof RiskSignals> = ['formHasSensitiveField', 'onBankingPage', 'highRiskVerbInName', 'predictedCrossOriginNavigation', 'isDownloadLink', 'rehydratingCritical'];
    for (const signal of all) {
      const signals: RiskSignals = { [signal]: true };
      expect(classifyRisk(click, signals), signal).not.toBe('low');
      expect(riskReasons(click, signals), signal).toHaveLength(1);
    }
    expect(riskReasons({ op: 'click_point', x: 1, y: 1, label: 'x' }, {})).toEqual(['click_point']);
    expect(riskReasons(click, {}, 'high')).toEqual(['model_hint']);
    expect(riskReasons(click, {})).toEqual([]);
    expect(classifyRisk(click, {})).toBe('low');
  });
});

// ---------------------------------------------------------------------------------------------
// U.23 — the card
// ---------------------------------------------------------------------------------------------

describe('ConfirmAction (U.23)', () => {
  it('Deny comes first and has focus when the card opens', () => {
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={() => {}} />);
    const labels = [...el.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toEqual(['Deny', 'Allow once']);
    expect(document.activeElement).toBe(button(el, 'Deny'));
  });

  it('Enter on the focused card denies (Deny has focus), never approves', () => {
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={onDecide} />);
    act(() => (document.activeElement as HTMLButtonElement).click()); // what Enter does on a focused button
    expect(onDecide).toHaveBeenCalledExactlyOnceWith(false);
    void el;
  });

  it('Esc denies; Alt+A allows once', () => {
    const deny = vi.fn();
    const a = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={deny} />);
    key(button(a, 'Deny'), { key: 'Escape' });
    expect(deny).toHaveBeenCalledExactlyOnceWith(false);

    const allow = vi.fn();
    const b = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={allow} />);
    key(button(b, 'Deny'), { key: 'å', code: 'KeyA', altKey: true }); // macOS types å for Alt+A
    expect(allow).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('a plain "a" (no Alt) does nothing', () => {
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={onDecide} />);
    key(button(el, 'Deny'), { key: 'a', code: 'KeyA' });
    expect(onDecide).not.toHaveBeenCalled();
  });

  it('the 60 s timeout denies, once; the countdown is shown as m:ss', () => {
    vi.useFakeTimers();
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={onDecide} />);
    expect(el.querySelector('.a-confirm__clock')?.textContent).toBe('1:00');
    act(() => void vi.advanceTimersByTime(13_000));
    expect(el.querySelector('.a-confirm__clock')?.textContent).toBe('0:47');
    act(() => void vi.advanceTimersByTime(CONFIRM_TIMEOUT_MS));
    expect(onDecide).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('decides exactly once: a click after the timeout fired is ignored', () => {
    vi.useFakeTimers();
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={onDecide} />);
    act(() => void vi.advanceTimersByTime(CONFIRM_TIMEOUT_MS + 500));
    act(() => button(el, 'Allow once').click());
    expect(onDecide).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('the countdown is hidden from screen readers; one static sentence explains it', () => {
    const el = mount(<ConfirmAction risk="high" request={confirmRequest()} onDecide={() => {}} />);
    expect(el.querySelector('.a-confirm__clock')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.a-confirm__timer')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.a-sr-only')?.textContent).toContain('Denied automatically after 60 seconds');
    expect(el.querySelector('[aria-live]')).toBeNull();
  });

  it('shows the risk with its reasons, the action with the sanitized target, and each value masked', () => {
    const request = confirmRequest({
      op: 'type',
      targetName: 'Aadhaar number for ⟪EMAIL#1⟫',
      reasons: ['rehydrate_critical'],
      values: [{ ref: '⟪AADHAAR#2⟫', entity: 'AADHAAR', sensitivity: 'CRITICAL', masked: '••••••••0124' }],
    });
    const el = mount(<ConfirmAction risk="high" request={request} onDecide={() => {}} />);
    expect(el.querySelector('.a-confirm__risk')?.textContent).toBe('High risk · Fills in a CRITICAL value');
    const action = el.querySelector('.a-confirm__action')!;
    expect(action.textContent).toBe('Type into “Aadhaar number for EMAIL #1”');
    expect(action.querySelector('.a-chip--sealed')).not.toBeNull(); // the placeholder in the name is a chip
    const value = el.querySelector('.a-confirm__value')!;
    expect(value.querySelector('.a-chip--sealed')?.textContent).toBe('AADHAAR #2');
    expect(value.querySelector('.a-confirm__masked')?.textContent).toBe('••••••••0124');
    expect(el.textContent).toContain('It is outlined on the page.');
    expect(el.querySelector('[role="alertdialog"]')?.getAttribute('aria-labelledby')).toBe('a-confirm-title');
  });

  it('no outline line when nothing was outlined (e.g. a page scroll)', () => {
    const el = mount(<ConfirmAction risk="medium" request={confirmRequest({ op: 'scroll', targetName: undefined, outlined: false })} onDecide={() => {}} />);
    expect(el.textContent).not.toContain('outlined');
    expect(el.querySelector('.a-confirm__action')?.textContent).toBe('Scroll the page');
  });

  it('actionLine covers every op, with and without a target', () => {
    expect(actionLine({ op: 'click', targetName: 'Sign in' })).toEqual({ verb: 'Click', target: 'Sign in' });
    expect(actionLine({ op: 'click' })).toEqual({ verb: 'Click an element on the page', target: null });
    expect(actionLine({ op: 'select', targetName: 'State' })).toEqual({ verb: 'Choose an option in', target: 'State' });
    expect(actionLine({ op: 'click_point', targetName: 'ignored' })).toEqual({ verb: 'Click a point on the page', target: null });
    expect(actionLine({ op: 'type', targetName: '   ' })).toEqual({ verb: 'Type into a field on the page', target: null });
  });
});

// ---------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------

describe('overlay messages are validated', () => {
  it.each([
    [{ type: 'overlay-target', verb: 'click', nodeId: 'n-1' }, true],
    [{ type: 'overlay-target', verb: 'type', point: { x: 1, y: 2 } }, true],
    [{ type: 'overlay-clear' }, true],
    [{ type: 'overlay-target', verb: 'click' }, false], // no target
    [{ type: 'overlay-target', verb: 'click', nodeId: 'n-1', point: { x: 1, y: 2 } }, false], // two targets
    [{ type: 'overlay-target', verb: 'hack', nodeId: 'n-1' }, false],
    [{ type: 'overlay-target', verb: 'click', nodeId: '' }, false],
    [{ type: 'overlay-target', verb: 'click', point: { x: Number.NaN, y: 2 } }, false],
    [{ type: 'overlay-target', verb: 'click', nodeId: 7 }, false],
  ])('%j → %s', (message, ok) => {
    expect(isHostToContentMessage(message)).toBe(ok);
  });
});

// ---------------------------------------------------------------------------------------------
// U.24 — the outline itself
// ---------------------------------------------------------------------------------------------

describe('TargetOutline (U.24)', () => {
  const target = layoutButton;

  it('lives OUTSIDE <body>, in a CLOSED shadow root, and never takes pointer events', () => {
    const outline = new TargetOutline();
    outline.show(target(), 'click');
    const host = document.querySelector(OVERLAY_HOST_TAG) as HTMLElement;
    expect(host).not.toBeNull();
    expect(host.parentElement).toBe(document.documentElement);
    expect(document.body.contains(host)).toBe(false);
    expect(host.shadowRoot).toBeNull(); // closed: the page cannot reach in
    expect(host.style.getPropertyValue('pointer-events')).toBe('none');
    expect(host.style.getPropertyPriority('pointer-events')).toBe('important');
    expect(host.getAttribute('aria-hidden')).toBe('true');
  });

  it('its label is not page text: <body> text and the screen graph are unchanged', () => {
    const el = target();
    const before = document.body.textContent;
    const graphBefore = extractScreenGraph(createNodeIdentityRegistry(), new ContainerResolver(), { frame: 'f-0' }).nodes.map((n) => n.name);
    new TargetOutline().show(el, 'click');
    expect(document.body.textContent).toBe(before);
    expect(document.body.textContent).not.toContain('AEGIS wants');
    const graphAfter = extractScreenGraph(createNodeIdentityRegistry(), new ContainerResolver(), { frame: 'f-0' }).nodes.map((n) => n.name);
    expect(graphBefore).toEqual(['Sign in']); // the check is not vacuous: the page has a node
    expect(graphAfter).toEqual(graphBefore);
  });

  it('clear removes it; showing again replaces, never stacks', () => {
    const outline = new TargetOutline();
    const el = target();
    outline.show(el, 'click');
    outline.show(el, 'type');
    expect(document.querySelectorAll(OVERLAY_HOST_TAG)).toHaveLength(1);
    outline.clear();
    expect(document.querySelector(OVERLAY_HOST_TAG)).toBeNull();
    expect(outline.isShown).toBe(false);
    outline.clear(); // idempotent
  });

  it('a point target is drawn around the point', () => {
    const outline = new TargetOutline();
    outline.show({ x: 100, y: 50 }, 'click');
    expect(outline.isShown).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// U.24 — the content port drives it
// ---------------------------------------------------------------------------------------------

class FakePort implements PortLike {
  name = PORT_NAME;
  sender = { id: 'ext' };
  sent: unknown[] = [];
  private listeners: Array<(m: unknown) => void> = [];
  private disconnects: Array<() => void> = [];
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  onMessage = { addListener: (cb: (m: unknown) => void) => this.listeners.push(cb) };
  onDisconnect = { addListener: (cb: () => void) => this.disconnects.push(cb) };
  emit(message: unknown): void {
    for (const cb of this.listeners) cb(message);
  }
  disconnect(): void {
    for (const cb of this.disconnects) cb();
  }
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

async function connected(): Promise<{ port: FakePort; nodeId: string }> {
  layoutButton();
  const port = new FakePort();
  bootContentScript({ isTopFrame: true, onConnect: (listener) => listener(port), extensionId: 'ext' });
  await flush();
  const graph = port.sent.find((m) => (m as { type: string }).type === 'graph') as { nodes: Array<{ id: string; name: string }> };
  const nodeId = graph.nodes.find((n) => n.name === 'Sign in')!.id;
  return { port, nodeId };
}
const outlineShown = () => document.querySelector(OVERLAY_HOST_TAG) !== null;

describe('content port: overlay messages (U.24)', () => {
  it('overlay-target outlines the node; overlay-clear removes it', async () => {
    const { port, nodeId } = await connected();
    port.emit({ type: 'overlay-target', verb: 'click', nodeId });
    await flush();
    expect(outlineShown()).toBe(true);
    port.emit({ type: 'overlay-clear' });
    await flush();
    expect(outlineShown()).toBe(false);
  });

  it('a clear that arrives while the target is still being resolved wins: no stale outline', async () => {
    const { port, nodeId } = await connected();
    port.emit({ type: 'overlay-target', verb: 'click', nodeId });
    port.emit({ type: 'overlay-clear' }); // same tick: before the show's extract finished
    await flush();
    expect(outlineShown()).toBe(false);
  });

  it('a host-requested extract and a dispatch both clear it first', async () => {
    const { port, nodeId } = await connected();
    port.emit({ type: 'overlay-target', verb: 'click', nodeId });
    await flush();
    port.emit({ type: 'extract' });
    await flush();
    expect(outlineShown()).toBe(false);

    port.emit({ type: 'overlay-target', verb: 'click', nodeId });
    await flush();
    expect(outlineShown()).toBe(true);
    port.emit({ type: 'dispatch-action', actionId: 'a-1', action: { op: 'scroll', direction: 'down' } });
    await flush();
    expect(outlineShown()).toBe(false);
  });

  it('an unknown node draws nothing; disconnect clears', async () => {
    const { port, nodeId } = await connected();
    port.emit({ type: 'overlay-target', verb: 'click', nodeId: 'n-does-not-exist' });
    await flush();
    expect(outlineShown()).toBe(false);
    port.emit({ type: 'overlay-target', verb: 'click', nodeId });
    await flush();
    expect(outlineShown()).toBe(true);
    port.disconnect();
    expect(outlineShown()).toBe(false);
  });
});
