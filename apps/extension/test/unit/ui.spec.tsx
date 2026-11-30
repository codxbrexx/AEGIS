// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { panelStateLabel, type PanelState } from '../../src/ui/PanelStates';
import { TaskInput } from '../../src/ui/TaskInput';
import { StepTimeline } from '../../src/ui/StepTimeline';
import { ReportView } from '../../src/ui/ReportView';
import { ConfirmAction } from '../../src/ui/ConfirmAction';
import { GuardBlockCard } from '../../src/ui/GuardBlockCard';
import type { StepRecord } from '../../src/host/session';
import { confirmRequest } from './status-actions';

let container: HTMLDivElement;

afterEach(() => {
  if (container) render(null, container);
});

function mount(vnode: preact.ComponentChild): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  render(vnode, container);
  return container;
}

const ALL_PANEL_STATES: PanelState[] = [
  'no-permission',
  'loading',
  'idle',
  'running',
  'awaiting-confirmation',
  'blocked',
  'error',
  'done',
];

describe('PanelStates (T-2.30 / T-3.31 / T-3.34 AC — eight states, visually distinct)', () => {
  it('every one of design.md §13.2\'s states has a distinct label', () => {
    const labels = ALL_PANEL_STATES.map(panelStateLabel);
    expect(new Set(labels).size).toBe(ALL_PANEL_STATES.length);
  });
});

describe('ConfirmAction (T-3.31 AC)', () => {
  it('renders the action and risk level, and calls onDecide(true) on Allow once', () => {
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="high" request={confirmRequest({ op: 'type', targetName: 'Aadhaar number' })} onDecide={onDecide} />);
    expect(el.textContent).toContain('Type into “Aadhaar number”');
    expect(el.textContent).toContain('High risk');
    const allow = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Allow once')!;
    allow.dispatchEvent(new Event('click', { bubbles: true }));
    expect(onDecide).toHaveBeenCalledWith(true);
  });

  it('calls onDecide(false) on Deny', () => {
    const onDecide = vi.fn();
    const el = mount(<ConfirmAction risk="medium" request={confirmRequest()} onDecide={onDecide} />);
    const deny = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Deny')!;
    deny.dispatchEvent(new Event('click', { bubbles: true }));
    expect(onDecide).toHaveBeenCalledWith(false);
  });
});

describe('GuardBlockCard (T-3.34 AC)', () => {
  it('shows the rule and entity, and wires its three buttons', () => {
    const onViewBlocked = vi.fn();
    const onRunAgain = vi.fn();
    const onDismiss = vi.fn();
    const el = mount(<GuardBlockCard rule="VAULT_LEAK" entity="AADHAAR" count={1} onViewBlocked={onViewBlocked} onRunAgain={onRunAgain} onDismiss={onDismiss} />);
    expect(el.textContent).toContain('VAULT_LEAK');
    expect(el.textContent).toContain('AADHAAR');
    const [view, again, dismiss] = el.querySelectorAll('button');
    view!.dispatchEvent(new Event('click', { bubbles: true }));
    again!.dispatchEvent(new Event('click', { bubbles: true }));
    dismiss!.dispatchEvent(new Event('click', { bubbles: true }));
    expect(onViewBlocked).toHaveBeenCalledOnce();
    expect(onRunAgain).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});

describe('TaskInput (T-2.26 AC)', () => {
  it('shows a Run button when idle and calls onStart with the trimmed task text', async () => {
    const onStart = vi.fn();
    const el = mount(<TaskInput running={false} onStart={onStart} onStop={() => {}} />);
    const input = el.querySelector('input')!;
    input.value = '  log in and submit  ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await Promise.resolve(); // flush Preact's microtask-scheduled re-render before reading the button's closure
    const runButton = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Run')!;
    runButton.click();
    expect(onStart).toHaveBeenCalledWith('log in and submit');
  });

  it('shows a Stop button while running, and disables the input', () => {
    const onStop = vi.fn();
    const el = mount(<TaskInput running={true} onStart={() => {}} onStop={onStop} />);
    const stopButton = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Stop')!;
    stopButton.click();
    expect(onStop).toHaveBeenCalled();
    expect(el.querySelector('input')!.disabled).toBe(true);
  });
});

function step(overrides: Partial<StepRecord> = {}): StepRecord {
  return {
    stepIndex: 1,
    stepId: 's-1',
    stageTimings: { observe: 7, perceive: 0, sanitize: 1, guard: 0, server: 640, validate: 2, act: 9 },
    actionsPlanned: 2,
    outcome: 'acted',
    ...overrides,
  };
}

describe('StepTimeline (T-2.27 AC — per-stage timings sum to the step total)', () => {
  it('shows a placeholder with no steps', () => {
    const el = mount(<StepTimeline steps={[]} />);
    expect(el.textContent).toContain('No steps yet');
  });

  it('renders every stage and a total for each step', () => {
    const el = mount(<StepTimeline steps={[step()]} />);
    expect(el.textContent).toContain('Step 1');
    expect(el.textContent).toContain('acted');
    expect(el.textContent).toContain('659 ms'); // 7+0+1+0+640+2+9
    for (const stage of ['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate', 'act']) {
      expect(el.textContent).toContain(stage);
    }
  });
});

describe('ReportView (T-2.29 AC — FR-5)', () => {
  it('renders a report action\'s content and optional title', () => {
    const el = mount(<ReportView title="Summary" content="Logged in as Ramesh Kumar" />);
    expect(el.textContent).toContain('Summary');
    expect(el.textContent).toContain('Logged in as Ramesh Kumar');
  });

  it('renders content with no title', () => {
    const el = mount(<ReportView content="Done" />);
    expect(el.textContent).toContain('Done');
  });
});
