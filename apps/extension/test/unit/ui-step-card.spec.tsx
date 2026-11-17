// @vitest-environment jsdom
// phase_ui_panel.md U.13 — StepCard: stage row, live timer, planned action lines, outcome.
import { act } from 'preact/test-utils';
import { render } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, type AppProps } from '../../src/ui/App';
import { StepCard } from '../../src/ui/StepCard';
import { initialModel, panelReducer, type LiveStep, type PanelAction, type PanelModel } from '../../src/ui/store';
import type { SessionEvent } from '../../src/host/session';

const mounted: HTMLDivElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) {
    render(null, el);
    el.remove();
  }
  vi.useRealTimers();
});
function mount(vnode: preact.ComponentChild): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mounted.push(el);
  act(() => render(vnode, el));
  return el;
}

function live(patch: Partial<LiveStep> = {}): LiveStep {
  return {
    stepIndex: 3,
    maxSteps: 30,
    stage: 'server',
    stages: {
      observe: { startedAt: 1000, durationMs: 6 },
      perceive: { startedAt: 1006, durationMs: 14 },
      sanitize: { startedAt: 1020, durationMs: 3 },
      guard: { startedAt: 1023, durationMs: 2 },
      server: { startedAt: 1025 },
    },
    actions: [],
    outcome: null,
    totalMs: null,
    ...patch,
  };
}

// Reads a stage row the way a screen reader does: the aria-hidden glyph is excluded.
const stageText = (el: HTMLElement, name: string) => {
  const row = [...el.querySelectorAll('.a-stage')].find((s) => s.textContent!.includes(name))!.cloneNode(true) as HTMLElement;
  row.querySelectorAll('.a-stage__glyph').forEach((g) => g.remove());
  return row.textContent!.replace(/\s+/g, ' ').trim();
};

describe('StepCard — title and stages', () => {
  it('titles the step against its budget', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 2000} />);
    expect(el.querySelector('.a-card__title')?.textContent).toBe('Step 3 of ≤30');
  });

  it('shows finished stages with their durations, the current one running, the rest not yet', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 1925} />);
    expect(stageText(el, 'observe')).toContain('done: observe 6 ms');
    expect(stageText(el, 'perceive')).toContain('14 ms');
    expect(stageText(el, 'server')).toBe('running: server 900 ms'); // 1925 - 1025
    expect(stageText(el, 'validate')).toContain('not yet');
    expect(stageText(el, 'act')).toContain('not yet');
  });

  it('lists every stage in pipeline order', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 1100} />);
    const order = [...el.querySelectorAll('.a-stage')].map((s) => ['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate', 'act'].find((n) => s.textContent!.includes(n)));
    expect(order).toEqual(['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate', 'act']);
  });

  it('formats a long server stage in seconds', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 1025 + 7400} />);
    expect(stageText(el, 'server')).toContain('7.4 s');
  });

  it('shows the elapsed time of the step so far', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 1842} />);
    expect(el.querySelector('.a-step__elapsed')?.textContent).toContain('842 ms');
  });
});

describe('StepCard — the live timer', () => {
  beforeEach(() => vi.useFakeTimers());

  it('counts up while a stage is running', async () => {
    let clock = 1925;
    const el = mount(<StepCard live={live()} waiting={false} now={() => clock} />);
    expect(stageText(el, 'server')).toContain('900 ms');
    clock = 2225;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(stageText(el, 'server')).toContain('1.2 s');
  });

  it('does not tick while waiting for the user, and hides the total rather than blaming the agent', async () => {
    let clock = 1925;
    const el = mount(<StepCard live={live({ stage: 'act', stages: { ...live().stages, server: { startedAt: 1025, durationMs: 690 }, validate: { startedAt: 1715, durationMs: 4 }, act: { startedAt: 1719 } } })} waiting={true} now={() => clock} />);
    expect(stageText(el, 'act')).toBe('waiting for you: act waiting for you');
    expect(el.querySelector('.a-step__elapsed')).toBeNull();
    clock = 90_000;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(stageText(el, 'act')).toBe('waiting for you: act waiting for you');
  });

  it('stops ticking once the step is complete (no stale timer left running)', async () => {
    const done = live({ stage: null, totalMs: 500, outcome: 'acted', stages: { observe: { startedAt: 0, durationMs: 500 } } });
    const spy = vi.spyOn(globalThis, 'setInterval');
    mount(<StepCard live={done} waiting={false} now={() => 9999} />);
    expect(spy).not.toHaveBeenCalled();
  });

  it('clears its interval when it unmounts', async () => {
    const clear = vi.spyOn(globalThis, 'clearInterval');
    const el = mount(<StepCard live={live()} waiting={false} now={() => 2000} />);
    act(() => render(null, el));
    expect(clear).toHaveBeenCalled();
  });
});

describe('StepCard — planned actions', () => {
  it('a click reads: click "Sign in"', () => {
    const el = mount(<StepCard live={live({ actions: [{ op: 'click', targetName: 'Sign in', refs: [] }] })} waiting={false} now={() => 2000} />);
    expect(el.querySelector('.a-step__action')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('→ click "Sign in"');
  });

  it('a type with a ref reads: type [chip] into "Aadhaar number", with the ref rendered as a sealed chip', () => {
    const el = mount(<StepCard live={live({ actions: [{ op: 'type', targetName: 'Aadhaar number', refs: ['⟪AADHAAR#2⟫'] }] })} waiting={false} now={() => 2000} />);
    const line = el.querySelector('.a-step__action')!;
    expect(line.querySelector('.a-chip')?.textContent).toContain('AADHAAR');
    expect(line.textContent?.replace(/\s+/g, ' ').trim()).toMatch(/^→ type .*AADHAAR.*2.* into "Aadhaar number"$/);
  });

  it('a placeholder inside a target name is also a chip', () => {
    const el = mount(<StepCard live={live({ actions: [{ op: 'click', targetName: 'Send to ⟪EMAIL#3⟫', refs: [] }] })} waiting={false} now={() => 2000} />);
    expect(el.querySelector('.a-step__action .a-chip')?.textContent).toContain('EMAIL');
  });

  it('target names are text, never HTML', () => {
    const el = mount(<StepCard live={live({ actions: [{ op: 'click', targetName: '<img src=x onerror=alert(1)>', refs: [] }] })} waiting={false} now={() => 2000} />);
    expect(el.querySelector('.a-step__actions img')).toBeNull();
    expect(el.querySelector('.a-step__action')?.textContent).toContain('<img src=x');
  });

  it('actions without a node still read sensibly, and unknown ops fall back to the op', () => {
    const el = mount(<StepCard live={live({ actions: [{ op: 'wait', refs: [] }, { op: 'teleport', refs: [] }] })} waiting={false} now={() => 2000} />);
    const lines = [...el.querySelectorAll('.a-step__action')].map((l) => l.textContent!.replace(/\s+/g, ' ').trim());
    expect(lines).toEqual(['→ wait', '→ teleport']);
  });

  it('shows no actions list before a plan arrives', () => {
    expect(mount(<StepCard live={live()} waiting={false} now={() => 2000} />).querySelector('.a-step__actions')).toBeNull();
  });
});

describe('StepCard — outcome and accessibility', () => {
  it.each([
    ['acted', 'Actions run'],
    ['done', 'Task finished'],
    ['stopped', 'Stopped'],
    ['blocked', 'Blocked before sending'],
    ['validation_failed', 'Plan rejected, looking again'],
  ] as const)('outcome %s reads "%s"', (outcome, text) => {
    const el = mount(<StepCard live={live({ stage: null, outcome, totalMs: 100 })} waiting={false} now={() => 2000} />);
    expect(el.querySelector('.a-step__outcome')?.textContent).toContain(text);
  });

  it('no outcome line while the step is still running', () => {
    expect(mount(<StepCard live={live()} waiting={false} now={() => 2000} />).querySelector('.a-step__outcome')).toBeNull();
  });

  it('is not a live region: stage ticks must not be announced', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 2000} />);
    expect(el.querySelector('[role="status"], [aria-live]')).toBeNull();
  });

  it('every glyph is hidden from assistive tech and every state has a word', () => {
    const el = mount(<StepCard live={live()} waiting={false} now={() => 2000} />);
    expect([...el.querySelectorAll('.a-stage__glyph')].every((g) => g.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect([...el.querySelectorAll('.a-stage .a-sr-only')].map((w) => w.textContent)).toContain('running: ');
  });
});

describe('StepCard inside the App (U4 wiring)', () => {
  const session = (event: SessionEvent): PanelAction => ({ type: 'session', event });
  const run = (model: PanelModel, ...actions: PanelAction[]) => actions.reduce(panelReducer, model);
  const props = (model: PanelModel): AppProps => ({
    model, health: 'ok', backend: null, modelsLoadedMB: null, memory: null, showRawPayload: true,
    onStart: () => {}, onStop: () => {}, onOpenSettings: () => {}, onSelectTab: () => {}, onSelectStep: () => {}, onConfirmDecision: () => {}, onGuardRetry: () => {}, onGuardStop: () => {}, onUnredact: () => {},
  });

  it('a running task shows the step card in the flow area', () => {
    const model = run(initialModel(), { type: 'state_set', state: 'running' }, session({ type: 'stage', stage: 'perceive', stepIndex: 2, maxSteps: 30, at: Date.now() }));
    const el = mount(<App {...props(model)} />);
    expect(el.querySelector('.a-panel__body .a-step')).not.toBeNull();
    expect(el.querySelector('.a-step .a-card__title')?.textContent).toBe('Step 2 of ≤30');
  });

  it('a confirmation pins above while the step card stays below, reading "waiting for you"', () => {
    const model = run(
      initialModel(),
      { type: 'state_set', state: 'running' },
      session({ type: 'stage', stage: 'act', stepIndex: 1, maxSteps: 30, at: Date.now() }),
      session({ type: 'confirmation_required', risk: 'high', description: 'Click Sign in?' }),
    );
    const el = mount(<App {...props(model)} />);
    expect(el.querySelector('.a-sticky-top [role="alertdialog"]')).not.toBeNull();
    expect(el.querySelector('.a-panel__body .a-step')).not.toBeNull();
    expect(el.querySelector('.a-panel__body .a-step')?.textContent).toContain('waiting for you');
  });

  it('with no stage event yet, falls back to the plain running card', () => {
    const el = mount(<App {...props(run(initialModel(), { type: 'state_set', state: 'running' }))} />);
    expect(el.querySelector('.a-step')).toBeNull();
    expect(el.querySelector('.a-panel__body')?.textContent).toContain('Running');
  });
});
