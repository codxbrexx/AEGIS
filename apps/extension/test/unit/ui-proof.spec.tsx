// @vitest-environment jsdom
// phase_ui_panel.md U.14–U.17 — the "Server saw" proof tab. This is the surface a judge reads to
// decide whether anything sensitive left the device, so these tests are mostly about it saying
// only true things.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SanitizedContext } from '@aegis/protocol';
import { App, type AppProps } from '../../src/ui/App';
import { CoverageBar } from '../../src/ui/proof/CoverageBar';
import { ExactBytes } from '../../src/ui/proof/ExactBytes';
import { ProofHeadline } from '../../src/ui/proof/ProofHeadline';
import { SanitizedImage } from '../../src/ui/proof/SanitizedImage';
import { StepPicker } from '../../src/ui/proof/StepPicker';
import { RedactionSummary } from '../../src/ui/RedactionSummary';
import { UnredactPanel } from '../../src/ui/UnredactPanel';
import { ServerSawTab } from '../../src/ui/tabs/ServerSawTab';
import { initialModel, panelReducer, type PanelAction, type PanelModel, type PayloadEntry } from '../../src/ui/store';
import type { SessionEvent, StepRecord } from '../../src/host/session';

const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
  vi.restoreAllMocks();
});
function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  act(() => render(vnode, el));
  return el;
}
const click = (el: Element | null) => act(() => void (el as HTMLElement).click());
/** Lets a chain of awaited promises (clipboard write → state update) settle inside act(). */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

type Redaction = SanitizedContext['redactions'][number];
const redaction = (entity: string, cls: string, sources: string[], ref: string | null = null): Redaction =>
  ({ ref, entity, class: cls, boxes: [[0, 0, 10, 10]], method: 'placeholder', confidence: 0.9, sources, unverified: false }) as unknown as Redaction;

function payload(over: Partial<SanitizedContext> = {}, stepId = 's-1'): SanitizedContext {
  return {
    schema: 'AEGIS/1',
    step_id: stepId,
    task: 'log in',
    reason: 'initial',
    viewport: { w: 800, h: 600, dpr: 1, scroll_y: 0, doc_h: 600 },
    page: { category: 'unknown', title: 'Test' },
    nodes: [],
    text: [],
    redactions: [redaction('AADHAAR', 'CRITICAL', ['dom:aadhaar', 'pattern:aadhaar+verhoeff'], '⟪AADHAAR#1⟫'), redaction('PASSWORD', 'CRITICAL', ['dom:password']), redaction('EMAIL', 'HIGH', ['pattern:email'], '⟪EMAIL#2⟫')],
    unexplained: [],
    coverage: { cleared: 0.61, redacted: 0.39, unanalysed: 0 },
    image: null,
    history: [],
    client_timing: {},
    ...over,
  } as SanitizedContext;
}
const entry = (over: Partial<PayloadEntry> = {}): PayloadEntry => ({ stepId: 's-1', status: 'sent', payload: payload(), unredactedRefs: [], ...over });

describe('ProofHeadline — says only what is true (U.14, U.15)', () => {
  it('a sent payload that passed the guard: "N redacted · 0 raw values sent"', () => {
    expect(text(mount(<ProofHeadline entry={entry()} />))).toContain('3 redacted · 0 raw values sent');
  });

  it('while in flight it says so, and still only claims what the guard passed', () => {
    const t = text(mount(<ProofHeadline entry={entry({ status: 'sending' })} />));
    expect(t).toContain('0 raw values sent');
    expect(t).toContain('Sending…');
  });

  it('HONESTY: after the user un-redacted a value, it does NOT claim "0 raw values sent"', () => {
    const t = text(mount(<ProofHeadline entry={entry({ unredactedRefs: ['⟪EMAIL#2⟫'] })} />));
    expect(t).not.toContain('0 raw values');
    expect(t).toContain('you un-redacted 1 value');
    expect(t).toContain('it may be in clear in this payload');
    expect(t).not.toContain('was sent in clear'); // the panel cannot verify that, so it must not assert it
  });

  it('pluralises several un-redacted values', () => {
    expect(text(mount(<ProofHeadline entry={entry({ unredactedRefs: ['⟪A#1⟫', '⟪B#2⟫'] })} />))).toContain('you un-redacted 2 values: they may be in clear');
  });

  it('DR-2: a payload prepared but not sent reads "Prepared, not sent: server unreachable"', () => {
    const el = mount(<ProofHeadline entry={entry({ status: 'unsent' })} />);
    expect(text(el)).toBe('Prepared, not sent: server unreachable');
    expect(text(el)).not.toContain('0 raw values');
  });

  it('an interrupted request is "not confirmed sent", never claimed sent or unsent', () => {
    const t = text(mount(<ProofHeadline entry={entry({ status: 'unconfirmed' })} />));
    expect(t).toContain('not confirmed sent');
    expect(t).not.toContain('0 raw values');
  });

  it('a blocked payload: "Blocked. This was NOT sent." and no raw-values claim', () => {
    const el = mount(<ProofHeadline entry={entry({ status: 'blocked', payload: null, blocked: { rule: 'VAULT_LEAK' } })} />);
    expect(text(el)).toBe('Blocked. This was NOT sent.');
    expect(el.querySelector('[data-status="blocked"]')).not.toBeNull();
  });
});

describe('RedactionSummary (U.14)', () => {
  it('orders groups CRITICAL first and writes the class NAME next to a marker (never colour alone)', () => {
    const el = mount(<RedactionSummary redactions={[redaction('EMAIL', 'HIGH', []), redaction('PIN_CODE', 'LOW', []), redaction('AADHAAR', 'CRITICAL', []), redaction('IFSC', 'MEDIUM', [])]} />);
    const classes = [...el.querySelectorAll('.a-summary__class')].map((c) => text(c));
    expect(classes).toEqual(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']);
    const markers = [...el.querySelectorAll('.a-summary__class .a-marker')].map((m) => m.classList.contains('a-marker--filled'));
    expect(markers).toEqual([true, true, false, false]); // filled for CRITICAL/HIGH, ring for MEDIUM/LOW
  });

  it('counts per entity inside a class', () => {
    const el = mount(<RedactionSummary redactions={[redaction('AADHAAR', 'CRITICAL', []), redaction('AADHAAR', 'CRITICAL', []), redaction('PASSWORD', 'CRITICAL', [])]} />);
    expect(text(el)).toContain('AADHAAR 2');
    expect(text(el)).toContain('PASSWORD 1');
  });

  it('says plainly when nothing was redacted', () => {
    expect(text(mount(<RedactionSummary redactions={[]} />))).toBe('Nothing was redacted in this step.');
  });

  it('the channel breakdown is collapsed, then groups sources by the prefix the recognizers emit', () => {
    const el = mount(<RedactionSummary redactions={[redaction('AADHAAR', 'CRITICAL', ['dom:aadhaar', 'pattern:aadhaar+verhoeff']), redaction('PERSON_NAME', 'MEDIUM', ['ner:person_name']), redaction('FACE', 'CRITICAL', ['vision:face'])]} />);
    expect(el.querySelector('.a-summary__channels')).toBeNull();
    click(el.querySelector('.a-disclosure__trigger'));
    const items = [...el.querySelectorAll('.a-summary__channels li')].map((li) => text(li));
    expect(items).toEqual(['dom 1', 'ner 1', 'pattern 1', 'vision 1']);
  });
});

describe('CoverageBar (U.14)', () => {
  it('shows whole percents that sum to 100, including a 0% unanalysed row', () => {
    const el = mount(<CoverageBar coverage={{ cleared: 0.61, redacted: 0.39, unanalysed: 0 }} />);
    expect(text(el.querySelector('.a-legend'))).toBe('Cleared 61% Redacted 39% Unanalysed 0%');
  });

  it('the bar has a full text alternative', () => {
    const el = mount(<CoverageBar coverage={{ cleared: 0.5, redacted: 0.25, unanalysed: 0.25 }} />);
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Coverage: 50 percent cleared, 25 percent redacted, 25 percent unanalysed');
  });

  it('three thirds do not show 99%', () => {
    const el = mount(<CoverageBar coverage={{ cleared: 1 / 3, redacted: 1 / 3, unanalysed: 1 / 3 }} />);
    const nums = [...text(el.querySelector('.a-legend')).matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
    expect(nums.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('with no coverage data it says so rather than drawing an empty bar', () => {
    const el = mount(<CoverageBar coverage={{ cleared: 0, redacted: 0, unanalysed: 0 }} />);
    expect(el.querySelector('.a-stackedbar')).toBeNull();
    expect(text(el)).toContain('Coverage not available');
  });
});

describe('SanitizedImage (U.14)', () => {
  const image = { level: 'L1', region: [0, 0, 100, 100], scale: 1, format: 'image/webp', sha256: 'a'.repeat(64), data: 'ZmFrZQ==', legend: 'Grey = unanalysed.' } as NonNullable<SanitizedContext['image']>;

  it('with no image: "Text only this step (L0). No image was sent."', () => {
    const el = mount(<SanitizedImage image={null} redactions={[]} />);
    expect(text(el)).toBe('Text only this step (L0). No image was sent.');
    expect(el.querySelector('img')).toBeNull();
  });

  it('shows the exact image the server got, with its legend and a descriptive alt', () => {
    const el = mount(<SanitizedImage image={image} redactions={payload().redactions} />);
    const img = el.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('data:image/webp;base64,ZmFrZQ==');
    expect(img.getAttribute('alt')).toBe('Sanitized screenshot sent to the server, with 3 regions redacted');
    expect(text(el)).toContain('Grey = unanalysed.');
  });

  it('enlarges inside the panel (a dialog, never a new tab), and Esc closes it', () => {
    const el = mount(<SanitizedImage image={image} redactions={[]} />);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    click(el.querySelector('.a-image__open'));
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(el.querySelector('a[target]')).toBeNull();
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('moves focus into the viewer on open and back to the thumbnail on close', () => {
    const el = mount(<SanitizedImage image={image} redactions={[]} />);
    const opener = el.querySelector('.a-image__open') as HTMLButtonElement;
    click(opener);
    expect(document.activeElement).toBe(el.querySelector('[role="dialog"] button'));
    click(el.querySelector('[role="dialog"] button'));
    expect(document.activeElement).toBe(opener);
  });
});

describe('ExactBytes (U.16) — the evidence', () => {
  const p = payload({ task: 'log in' });
  const json = JSON.stringify(p, null, 2);

  it('is collapsed by default and shows the size, without rendering the bytes', () => {
    const el = mount(<ExactBytes payload={p} />);
    expect(text(el.querySelector('.a-disclosure__trigger'))).toMatch(/^Exact bytes sent \(\d+(\.\d)? (B|KB)\)$/);
    expect(el.querySelector('pre')).toBeNull();
  });

  it('the size is the UTF-8 byte length of exactly what is shown', () => {
    const el = mount(<ExactBytes payload={p} />);
    const bytes = new TextEncoder().encode(json).length;
    expect(text(el.querySelector('.a-disclosure__trigger'))).toContain(bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);
  });

  it('shows BYTE-IDENTICAL JSON.stringify(payload, null, 2) when expanded', () => {
    const el = mount(<ExactBytes payload={p} />);
    click(el.querySelector('.a-disclosure__trigger'));
    expect(el.querySelector('pre')?.textContent).toBe(json);
  });

  it('placeholders stay plain text in the bytes: no chips, no highlighting', () => {
    const withRef = payload({ task: 'type ⟪AADHAAR#1⟫' });
    const el = mount(<ExactBytes payload={withRef} />);
    click(el.querySelector('.a-disclosure__trigger'));
    expect(el.querySelector('pre')?.textContent).toContain('⟪AADHAAR#1⟫');
    expect(el.querySelector('pre .a-chip')).toBeNull();
    expect(el.querySelector('pre')?.children.length).toBe(0); // one text node, nothing wrapped
  });

  it('Copy puts exactly those bytes on the clipboard and confirms', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const el = mount(<ExactBytes payload={p} />);
    click(el.querySelector('.a-disclosure__trigger'));
    click(el.querySelector('.a-bytes__bar button'));
    await settle();
    expect(writeText).toHaveBeenCalledWith(json);
    expect(text(el.querySelector('.a-bytes__state'))).toBe('Copied');
  });

  it('says so when copying fails, instead of failing silently', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    document.execCommand = vi.fn().mockReturnValue(false);
    const el = mount(<ExactBytes payload={p} />);
    click(el.querySelector('.a-disclosure__trigger'));
    click(el.querySelector('.a-bytes__bar button'));
    await settle();
    expect(text(el.querySelector('.a-bytes__state'))).toBe("Couldn't copy");
  });
});

describe('StepPicker (U.15)', () => {
  const entries = [entry({ stepId: 's-1' }), entry({ stepId: 's-2' }), entry({ stepId: 's-3', status: 'blocked', payload: null })];

  it('reads "Step n of total" and disables the ends', () => {
    const first = mount(<StepPicker entries={entries} currentId="s-1" onSelect={() => {}} />);
    expect(text(first.querySelector('.a-picker__label'))).toBe('Step 1 of 3');
    expect((first.querySelector('[aria-label="Previous step"]') as HTMLButtonElement).disabled).toBe(true);
    const last = mount(<StepPicker entries={entries} currentId="s-3" onSelect={() => {}} />);
    expect((last.querySelector('[aria-label="Next step"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('stepping back picks that step; stepping onto the latest goes back to "follow the latest"', () => {
    const onSelect = vi.fn();
    const mid = mount(<StepPicker entries={entries} currentId="s-2" onSelect={onSelect} />);
    click(mid.querySelector('[aria-label="Previous step"]'));
    expect(onSelect).toHaveBeenLastCalledWith('s-1');
    click(mid.querySelector('[aria-label="Next step"]'));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('every control has an accessible name', () => {
    const el = mount(<StepPicker entries={entries} currentId="s-2" onSelect={() => {}} />);
    expect([...el.querySelectorAll('button')].every((b) => b.getAttribute('aria-label'))).toBe(true);
  });
});

describe('UnredactPanel (U.17) — the one action that increases egress', () => {
  const redactions = [redaction('EMAIL', 'HIGH', [], '⟪EMAIL#2⟫'), redaction('PASSWORD', 'CRITICAL', [])];
  const open = (el: HTMLElement) => click(el.querySelector('.a-disclosure__trigger'));
  const type = (el: HTMLElement, value: string) => {
    const input = el.querySelector('input') as HTMLInputElement;
    act(() => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const unredactButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Un-redact') as HTMLButtonElement;

  it('is collapsed by default', () => {
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={() => {}} />);
    expect(el.querySelector('input')).toBeNull();
    expect(text(el)).toContain('Un-redact a value for this session');
  });

  it('only offers refs that can be un-redacted (a bare presence-only region has none)', () => {
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={() => {}} />);
    open(el);
    expect(el.querySelectorAll('.a-unredact__row')).toHaveLength(1);
    expect(el.querySelector('[data-ref="⟪EMAIL#2⟫"]')).not.toBeNull();
  });

  it('renders nothing at all when there is nothing to un-redact', () => {
    expect(mount(<UnredactPanel redactions={[redaction('PASSWORD', 'CRITICAL', [])]} unredacted={[]} onUnredact={() => {}} />).querySelector('.a-disclosure')).toBeNull();
  });

  it('needs a reason: the button is disabled until one is typed', () => {
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={() => {}} />);
    open(el);
    expect(unredactButton(el).disabled).toBe(true);
    type(el, '   ');
    expect(unredactButton(el).disabled).toBe(true); // whitespace is not a reason
    type(el, 'user confirmed');
    expect(unredactButton(el).disabled).toBe(false);
  });

  it('asks a second time before doing it, and does nothing until confirmed', () => {
    const onUnredact = vi.fn();
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={onUnredact} />);
    open(el);
    type(el, 'user confirmed');
    click(unredactButton(el));
    expect(text(el.querySelector('.a-unredact__confirm'))).toContain('From the next step, the real value will be sent to the server wherever it appears. Continue?');
    expect(onUnredact).not.toHaveBeenCalled();
  });

  it('Cancel backs out without un-redacting', () => {
    const onUnredact = vi.fn();
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={onUnredact} />);
    open(el);
    type(el, 'why');
    click(unredactButton(el));
    click([...el.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!);
    expect(onUnredact).not.toHaveBeenCalled();
    expect(el.querySelector('.a-unredact__confirm')).toBeNull();
  });

  it('confirming calls onUnredact with the ref and the trimmed reason, exactly once', () => {
    const onUnredact = vi.fn();
    const el = mount(<UnredactPanel redactions={redactions} unredacted={[]} onUnredact={onUnredact} />);
    open(el);
    type(el, '  user confirmed  ');
    click(unredactButton(el));
    click([...el.querySelectorAll('button')].find((b) => b.textContent === 'Un-redact and send')!);
    expect(onUnredact).toHaveBeenCalledTimes(1);
    expect(onUnredact).toHaveBeenCalledWith('⟪EMAIL#2⟫', 'user confirmed');
  });

  it('an already un-redacted ref is struck through and says it will be sent in clear where it appears (and offers no second click)', () => {
    const el = mount(<UnredactPanel redactions={redactions} unredacted={['⟪EMAIL#2⟫']} onUnredact={() => {}} />);
    open(el);
    expect(el.querySelector('.a-unredact__label--done')).not.toBeNull();
    expect(text(el.querySelector('.a-unredact__done'))).toBe('Un-redacted: sent in clear wherever it appears from the next step');
    expect(el.querySelector('input')).toBeNull();
    expect(unredactButton(el)).toBeUndefined();
  });
});

describe('ServerSawTab (U.14, U.15)', () => {
  const base = { showRawPayload: true, unredacted: [] as string[], onSelectStep: () => {}, onUnredact: () => {} };

  it('nothing sent yet', () => {
    expect(text(mount(<ServerSawTab {...base} entries={[]} entry={null} />))).toBe('Nothing has been sent yet.');
  });

  it('a sent step shows verdict, redactions, coverage, image state, bytes and un-redact', () => {
    const e = entry();
    const el = mount(<ServerSawTab {...base} entries={[e]} entry={e} />);
    expect(text(el)).toContain('0 raw values sent');
    expect(el.querySelector('.a-summary')).not.toBeNull();
    expect(el.querySelector('.a-coverage')).not.toBeNull();
    expect(text(el)).toContain('Text only this step (L0)');
    expect(text(el)).toContain('Exact bytes sent');
    expect(text(el)).toContain('Un-redact a value for this session');
  });

  it('PRIVACY: a blocked step shows the verdict and rule but NO bytes, NO image, NO summary', () => {
    const e = entry({ status: 'blocked', payload: null, blocked: { rule: 'VAULT_LEAK', entity: 'AADHAAR' } });
    const el = mount(<ServerSawTab {...base} entries={[e]} entry={e} />);
    expect(text(el)).toContain('Blocked. This was NOT sent.');
    expect(text(el)).toContain('Rule VAULT_LEAK · AADHAAR');
    expect(text(el)).toContain('may contain the value that was caught');
    expect(el.querySelector('pre')).toBeNull();
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.a-summary')).toBeNull();
    expect(text(el)).not.toContain('Exact bytes sent');
  });

  it('PRIVACY, defence in depth: a blocked entry shows no bytes even if it somehow carried a payload', () => {
    // The reducer never stores one, but the view must not depend on that: the payload of a blocked
    // step may contain the very value the guard caught.
    const e = entry({ status: 'blocked', payload: payload({ task: 'CAUGHT-VALUE-234567890124' }), blocked: { rule: 'VAULT_LEAK' } });
    const el = mount(<ServerSawTab {...base} entries={[e]} entry={e} />);
    // Collapsed controls hide their content, so "nothing visible" is not enough: there must be no
    // way to reach the bytes at all (no exact-bytes disclosure, no un-redact control, no summary).
    expect(el.querySelector('.a-disclosure')).toBeNull();
    expect(text(el)).not.toContain('Exact bytes sent');
    expect(el.querySelector('.a-summary')).toBeNull();
    expect(el.querySelector('.a-coverage')).toBeNull();
    expect(el.querySelector('pre')).toBeNull();
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).not.toContain('CAUGHT-VALUE-234567890124');
    expect(text(el)).toContain('Blocked. This was NOT sent.');
  });

  it('the "Show raw payload" setting hides the exact-bytes section', () => {
    const e = entry();
    expect(text(mount(<ServerSawTab {...base} showRawPayload={false} entries={[e]} entry={e} />))).not.toContain('Exact bytes sent');
  });

  it('shows the step picker only when there is more than one step', () => {
    const one = entry({ stepId: 's-1' });
    expect(mount(<ServerSawTab {...base} entries={[one]} entry={one} />).querySelector('.a-picker')).toBeNull();
    const two = [one, entry({ stepId: 's-2' })];
    expect(mount(<ServerSawTab {...base} entries={two} entry={two[1]!} />).querySelector('.a-picker')).not.toBeNull();
  });

  it('DR-2: an unsent step still shows its sanitized bytes under the "not sent" label', () => {
    const e = entry({ status: 'unsent' });
    const el = mount(<ServerSawTab {...base} entries={[e]} entry={e} />);
    expect(text(el)).toContain('Prepared, not sent: server unreachable');
    expect(text(el)).toContain('Exact bytes sent');
  });
});

describe('proof tab inside the App (U.15)', () => {
  const session = (event: SessionEvent, ledgerPayload?: SanitizedContext | null): PanelAction => ({ type: 'session', event, ledgerPayload });
  const run = (model: PanelModel, ...actions: PanelAction[]) => actions.reduce(panelReducer, model);
  const step = (n: number): StepRecord => ({ stepIndex: n, stepId: `s-${n}`, stageTimings: { observe: 1, perceive: 1, sanitize: 1, guard: 1, server: 1, validate: 1, act: 1 }, actionsPlanned: 1, outcome: 'acted' });
  const props = (model: PanelModel, over: Partial<AppProps> = {}): AppProps => ({
    model, health: 'ok', backend: null, modelsLoadedMB: null, memory: null, showRawPayload: true,
    onStart: () => {}, onStop: () => {}, onOpenSettings: () => {}, onSelectTab: () => {}, onSelectStep: () => {}, onConfirmDecision: () => {}, onGuardRetry: () => {}, onGuardStop: () => {}, onUnredact: () => {}, ...over,
  });

  it('shows the picked earlier step, not just the latest', () => {
    const base = run(initialModel(), session({ type: 'step', step: step(1) }, payload({ task: 'FIRST-STEP-TASK' }, 's-1')), session({ type: 'step', step: step(2) }, payload({ task: 'SECOND-STEP-TASK' }, 's-2')));
    const latest = mount(<App {...props(base)} />);
    expect(text(latest.querySelector('.a-proof'))).toContain('Step 2 of 2');
    const pinned = mount(<App {...props(run(base, { type: 'step_selected', stepId: 's-1' }))} />);
    expect(text(pinned.querySelector('.a-proof'))).toContain('Step 1 of 2');
  });

  it('the picker asks the host to change the selection', () => {
    const base = run(initialModel(), session({ type: 'step', step: step(1) }, payload({}, 's-1')), session({ type: 'step', step: step(2) }, payload({}, 's-2')));
    const onSelectStep = vi.fn();
    const el = mount(<App {...props(base, { onSelectStep })} />);
    click(el.querySelector('[aria-label="Previous step"]'));
    expect(onSelectStep).toHaveBeenCalledWith('s-1');
  });

  it('the offline path: a failed server call still shows the sanitized payload, labelled', () => {
    const model = run(initialModel(), session({ type: 'sanitized_preview', payload: payload() }), session({ type: 'stopped', reason: 'SERVER_ERROR' }));
    const el = mount(<App {...props(model)} />);
    expect(text(el.querySelector('.a-proof'))).toContain('Prepared, not sent: server unreachable');
    expect(text(el.querySelector('.a-proof'))).toContain('Exact bytes sent');
  });

  it('un-redacting survives switching tabs (it lives in the model, not the panel)', () => {
    const model = run(initialModel(), session({ type: 'step', step: step(1) }, payload()), { type: 'unredacted', ref: '⟪EMAIL#2⟫' });
    const el = mount(<App {...props(model)} />);
    click([...el.querySelectorAll('.a-disclosure__trigger')].find((t) => t.textContent?.includes('Un-redact a value')) ?? null);
    expect(el.querySelector('.a-unredact__label--done')).not.toBeNull();
  });
});
