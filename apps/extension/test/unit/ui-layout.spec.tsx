// @vitest-environment jsdom
// phase_ui_panel.md U.10 / U.11 — layout, StatusZone precedence and pinning, tabs wiring, and the
// tab-storage convenience. Reducer logic itself is in ui-store.spec.ts.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, type AppProps } from '../../src/ui/App';
import { StatusZone } from '../../src/ui/StatusZone';
import { initialModel, panelReducer, type PanelAction, type PanelModel } from '../../src/ui/store';
import { loadStoredTab, storeTab } from '../../src/ui/tab-storage';
import type { SessionEvent } from '../../src/host/session';
import { noopStatusActions } from './status-actions';

// Every mounted container is removed after each test: several tests mount more than once, and
// duplicate ids (tab-report, …) left in the document make jsdom resolve `#id …` selectors against
// a stale container.
const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
});
function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  render(vnode, el);
  return el;
}

const run = (model: PanelModel, ...actions: PanelAction[]) => actions.reduce(panelReducer, model);
const session = (event: SessionEvent): PanelAction => ({ type: 'session', event });

function props(model: PanelModel, overrides: Partial<AppProps> = {}): AppProps {
  return {
    model,
    health: 'ok',
    backend: null,
    modelsLoadedMB: null,
    memory: null,
    showRawPayload: true,
    onStart: () => {},
    onStop: () => {},
    onSelectTab: () => {},
    onSelectStep: () => {},
    onUnredact: () => {},
    ...noopStatusActions(),
    ...overrides,
  };
}

describe('layout structure', () => {
  it('has header, task bar, a tab list and footer, in that order', () => {
    const el = mount(<App {...props(initialModel())} />);
    const panel = el.querySelector('.a-panel')!;
    const order = [...panel.children].map((c) => c.className.split(' ')[0] || c.tagName.toLowerCase());
    expect(order).toEqual(['a-header', 'a-sticky-top', 'a-panel__body', 'a-footer']);
    expect(el.querySelector('.a-sticky-top input[aria-label="Task"]')).not.toBeNull();
    expect(el.querySelector('[role="tablist"]')).not.toBeNull();
  });

  it('shows the idle hint when nothing is going on', () => {
    const el = mount(<App {...props(initialModel())} />);
    expect(el.textContent).toContain('Ready. Open the page you want AEGIS to work on');
  });
});

describe('StatusZone — one card, pinned or flowing (U.10)', () => {
  const confirming = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'Type your AADHAAR (•••••••#12) into "Aadhaar"?' }));
  const handlers = { actions: noopStatusActions() };

  it('a confirmation renders in the pinned slot and NOT in the flow slot', () => {
    const pinned = mount(<StatusZone model={confirming} slot="pinned" {...handlers} />);
    expect(pinned.querySelector('[role="alertdialog"]')).not.toBeNull();
    const flow = mount(<StatusZone model={confirming} slot="flow" {...handlers} />);
    expect(flow.textContent).toBe('');
  });

  it('a guard block pins; a running card flows', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'VAULT_LEAK', entity: 'AADHAAR', count: 1 }));
    expect(mount(<StatusZone model={blocked} slot="pinned" {...handlers} />).querySelector('[role="alert"]')).not.toBeNull();
    expect(mount(<StatusZone model={blocked} slot="flow" {...handlers} />).textContent).toBe('');
    const running = run(initialModel(), { type: 'state_set', state: 'running' });
    expect(mount(<StatusZone model={running} slot="pinned" {...handlers} />).textContent).toBe('');
    expect(mount(<StatusZone model={running} slot="flow" {...handlers} />).textContent).toContain('Running');
  });

  it('a confirmation arriving over an existing error: only the confirmation shows anywhere', () => {
    const errored = run(initialModel(), { type: 'failed', code: 'GATEWAY_UNREACHABLE' });
    const model = run(errored, session({ type: 'confirmation_required', risk: 'high', description: 'Click Sign in?' }));
    const el = mount(<App {...props(model)} />);
    expect(el.textContent).toContain('Confirmation needed');
    expect(el.textContent).not.toContain('GATEWAY_UNREACHABLE');
    expect(el.querySelectorAll('[role="alertdialog"], [role="alert"]')).toHaveLength(1);
  });

  it('the confirmation card sits inside the sticky block, so it cannot scroll away', () => {
    const el = mount(<App {...props(confirming)} />);
    expect(el.querySelector('.a-sticky-top [role="alertdialog"]')).not.toBeNull();
    expect(el.querySelector('.a-panel__body [role="alertdialog"]')).toBeNull();
  });

  it('forwards the decision from the card', () => {
    const onConfirmDecision = vi.fn();
    const el = mount(<App {...props(confirming, { onConfirmDecision })} />);
    const buttons = [...el.querySelectorAll('[role="alertdialog"] button')] as HTMLButtonElement[];
    buttons.find((b) => b.textContent === 'Allow once')!.click();
    expect(onConfirmDecision).toHaveBeenCalledWith(true);
  });

  it('ask_user is visible (it used to be dropped) and rendered as text, never HTML', () => {
    const model = run(initialModel(), session({ type: 'ask_user', question: '<img src=x onerror=alert(1)> home or office?' }));
    const el = mount(<App {...props(model)} />);
    expect(el.textContent).toContain('home or office?');
    expect(el.querySelector('.a-sticky-top img')).toBeNull();
  });

  it('an error shows its sentence and code; an unnamed error still shows a card', () => {
    const named = mount(<StatusZone model={run(initialModel(), { type: 'failed', code: 'NO_ACTIVE_TAB' })} slot="flow" {...handlers} />).textContent;
    expect(named).toContain('Open a web page first');
    expect(named).toContain('NO_ACTIVE_TAB');
    expect(mount(<StatusZone model={run(initialModel(), { type: 'failed', code: null })} slot="flow" {...handlers} />).textContent).toContain('lost its connection to the page');
  });
});

describe('task bar', () => {
  it('offers Stop (not Run) while a confirmation is open — Stop is always reachable', () => {
    const confirming = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'x' }));
    const el = mount(<App {...props(confirming)} />);
    expect(el.querySelector('.a-sticky-top [aria-label="Stop task"]')).not.toBeNull();
    expect(el.querySelector('[aria-label="Run task"]')).toBeNull();
  });

  it('offers Run when idle', () => {
    const el = mount(<App {...props(initialModel())} />);
    expect(el.querySelector('[aria-label="Run task"]')).not.toBeNull();
  });
});

describe('tabs (U.11)', () => {
  it('uses the ARIA tabs pattern and links the panel to the active tab', () => {
    const el = mount(<App {...props(initialModel('timeline'))} />);
    const tabs = [...el.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(['Server saw', 'Timeline', 'Report']);
    expect(tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.textContent).toBe('Timeline');
    const panel = el.querySelector('[role="tabpanel"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe('tab-timeline');
    expect(panel.id).toBe('tabpanel-timeline');
  });

  it('the Timeline is visible with no setting involved (it used to need Debug overlay)', () => {
    const el = mount(<App {...props(initialModel('timeline'))} />);
    expect(el.querySelector('[role="tabpanel"]')?.textContent).toContain('No steps yet');
  });

  it('shows the matching empty state per tab', () => {
    expect(mount(<App {...props(initialModel('server'))} />).querySelector('[role="tabpanel"]')?.textContent).toContain('Nothing has been sent yet');
    expect(mount(<App {...props(initialModel('report'))} />).querySelector('[role="tabpanel"]')?.textContent).toContain('No report yet');
  });

  it('arrow keys on the active tab ask for the next tab', () => {
    const onSelectTab = vi.fn();
    const el = mount(<App {...props(initialModel('server'), { onSelectTab })} />);
    const active = el.querySelector('[role="tab"][aria-selected="true"]') as HTMLButtonElement;
    active.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(onSelectTab).toHaveBeenCalledWith('timeline');
  });

  it('the Report tab carries a "new" dot only when content arrived unseen', () => {
    const unseen = run(initialModel('server'), session({ type: 'report', content: 'r' }));
    const withDot = mount(<App {...props(unseen)} />);
    expect(withDot.querySelector('#tab-report [aria-label="new"]')).not.toBeNull();
    expect(withDot.querySelector('#tab-server [aria-label="new"]')).toBeNull();
    const without = mount(<App {...props(initialModel('server'))} />);
    expect(without.querySelector('[aria-label="new"]')).toBeNull();
  });

  it('shows the report and lands on it when a task finishes with one', () => {
    const model = run(initialModel('server'), session({ type: 'report', title: 'Summary', content: 'Logged in' }), session({ type: 'done' }));
    const el = mount(<App {...props(model)} />);
    expect(el.querySelector('[role="tabpanel"]')?.textContent).toContain('Logged in');
  });
});

describe('tab-storage', () => {
  it('round-trips a tab through the given storage', () => {
    const data: Record<string, string> = {};
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    storeTab('timeline', storage);
    expect(loadStoredTab(storage)).toBe('timeline');
  });

  it('ignores a stored value that is not a known tab', () => {
    expect(loadStoredTab({ getItem: () => 'settings' })).toBeUndefined();
    expect(loadStoredTab({ getItem: () => null })).toBeUndefined();
  });

  it('never throws when storage throws or is missing', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadStoredTab(broken)).toBeUndefined();
    expect(() => storeTab('report', broken)).not.toThrow();
    expect(() => storeTab('report', undefined)).not.toThrow();
  });
});

describe('focus not obscured: scroll padding follows the real sticky heights', () => {
  // Effects only flush inside act(); these tests are about an effect.
  function mountAct(vnode: preact.ComponentChild): HTMLDivElement {
    const el = document.createElement('div');
    document.body.appendChild(el);
    mounted.push(el);
    act(() => render(vnode, el));
    return el;
  }

  const original = { ro: globalThis.ResizeObserver, h: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight') };
  afterEach(() => {
    globalThis.ResizeObserver = original.ro as typeof ResizeObserver;
    if (original.h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original.h);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight;
    document.documentElement.style.removeProperty('--a-sticky-h');
  });

  function stubLayout(stickyHeight: () => number) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('a-header') ? 48 : this.classList.contains('a-sticky-top') ? stickyHeight() : 0;
      },
    });
    const instances: { cb: () => void; disconnected: boolean }[] = [];
    globalThis.ResizeObserver = class {
      private readonly inst: { cb: () => void; disconnected: boolean };
      constructor(cb: () => void) {
        this.inst = { cb, disconnected: false };
        instances.push(this.inst);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        this.inst.disconnected = true;
      }
    } as unknown as typeof ResizeObserver;
    return instances;
  }

  it('publishes header + sticky block height as --a-sticky-h, and updates it when the block resizes', () => {
    let sticky = 100;
    const observers = stubLayout(() => sticky);
    mountAct(<App {...props(initialModel())} />);
    expect(document.documentElement.style.getPropertyValue('--a-sticky-h')).toBe('148px');
    sticky = 260; // a tall confirmation card pinned
    act(() => observers[0]!.cb());
    expect(document.documentElement.style.getPropertyValue('--a-sticky-h')).toBe('308px');
  });

  it('stops observing and clears the variable when the panel unmounts', () => {
    const observers = stubLayout(() => 100);
    const el = mountAct(<App {...props(initialModel())} />);
    act(() => render(null, el));
    expect(observers[0]!.disconnected).toBe(true);
    expect(document.documentElement.style.getPropertyValue('--a-sticky-h')).toBe('');
  });

  it('without ResizeObserver it simply does not publish (the CSS fallback applies) and does not throw', () => {
    // @ts-expect-error simulating an engine without ResizeObserver
    delete globalThis.ResizeObserver;
    expect(() => mountAct(<App {...props(initialModel())} />)).not.toThrow();
    expect(document.documentElement.style.getPropertyValue('--a-sticky-h')).toBe('');
  });
});
