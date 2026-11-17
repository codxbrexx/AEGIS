// phase_ui_panel.md U.9 / U.10 / U.11 — the panel reducer, one test per SessionEvent type, every
// precedence case, and the default-tab rule. Pure functions: no jsdom needed.
import { describe, expect, it } from 'vitest';
import type { SanitizedContext } from '@aegis/protocol';
import type { SessionEvent, StepRecord } from '../../src/host/session';
import { initialModel, isTaskLive, panelReducer, PINNED_CARDS, selectStatusCard, type PanelAction, type PanelModel } from '../../src/ui/store';

function payload(stepId = 's-1'): SanitizedContext {
  return {
    schema: 'AEGIS/1',
    step_id: stepId,
    task: 'log in',
    reason: 'initial',
    viewport: { w: 800, h: 600, dpr: 1, scroll_y: 0, doc_h: 600 },
    page: { category: 'unknown', title: 'Test' },
    nodes: [],
    text: [],
    redactions: [],
    unexplained: [],
    coverage: { cleared: 1, redacted: 0, unanalysed: 0 },
    history: [],
    client_timing: {},
  };
}

function step(stepIndex = 1): StepRecord {
  return { stepIndex, stepId: `s-${stepIndex}`, stageTimings: { observe: 1, perceive: 0, sanitize: 1, guard: 0, server: 10, validate: 1, act: 1 }, actionsPlanned: 1, outcome: 'acted' };
}

function run(model: PanelModel, ...actions: PanelAction[]): PanelModel {
  return actions.reduce(panelReducer, model);
}
const session = (event: SessionEvent, ledgerPayload?: SanitizedContext | null): PanelAction => ({ type: 'session', event, ledgerPayload });

describe('panelReducer — one case per SessionEvent type', () => {
  it('step: appends the step and takes the ledger payload', () => {
    const next = run(initialModel(), session({ type: 'step', step: step(1) }, payload('s-1')), session({ type: 'step', step: step(2) }, payload('s-2')));
    expect(next.steps.map((s) => s.stepIndex)).toEqual([1, 2]);
    expect(next.lastPayload?.step_id).toBe('s-2');
  });

  it('step: with no ledger payload keeps the previous one rather than blanking it', () => {
    const withPreview = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-1') }));
    const next = run(withPreview, session({ type: 'step', step: step(1) }, null));
    expect(next.lastPayload?.step_id).toBe('s-1');
  });

  it('sanitized_preview: stored, so the proof survives a failed server call (DR-2)', () => {
    const next = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-9') }));
    expect(next.lastPayload?.step_id).toBe('s-9');
  });

  it('report: stored, and the Report tab gets a dot while another tab is open', () => {
    const next = run(initialModel('server'), session({ type: 'report', title: 'Summary', content: 'Logged in' }));
    expect(next.report).toEqual({ title: 'Summary', content: 'Logged in' });
    expect(next.reportUnseen).toBe(true);
  });

  it('report: no dot when the Report tab is already showing', () => {
    const next = run(initialModel('report'), session({ type: 'report', content: 'x' }));
    expect(next.reportUnseen).toBe(false);
  });

  it('ask_user: the question is kept (it used to be silently dropped)', () => {
    const next = run(initialModel(), session({ type: 'ask_user', question: 'Which address?' }));
    expect(next.askUser).toEqual({ question: 'Which address?' });
  });

  it('done: panel is done and open confirmation/question cards are closed', () => {
    const open = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'x' }), session({ type: 'ask_user', question: 'q' }));
    const next = run(open, session({ type: 'done' }));
    expect(next.panelState).toBe('done');
    expect(next.confirm).toBeNull();
    expect(next.askUser).toBeNull();
  });

  it('done with a summary: becomes the report', () => {
    const next = run(initialModel(), session({ type: 'done', summary: 'All set' }));
    expect(next.report).toEqual({ content: 'All set' });
  });

  it('guard_blocked: panel is blocked and the rule/entity are kept', () => {
    const next = run(initialModel(), session({ type: 'guard_blocked', rule: 'VAULT_LEAK', entity: 'AADHAAR' }));
    expect(next.panelState).toBe('blocked');
    expect(next.guardBlock).toEqual({ rule: 'VAULT_LEAK', entity: 'AADHAAR' });
  });

  it('confirmation_required: panel awaits, card data kept', () => {
    const next = run(initialModel(), session({ type: 'confirmation_required', risk: 'medium', description: 'click on n7' }));
    expect(next.panelState).toBe('awaiting-confirmation');
    expect(next.confirm).toEqual({ risk: 'medium', description: 'click on n7' });
  });

  it('stopped CANCELLED: back to idle quietly, no error', () => {
    const running = run(initialModel(), { type: 'state_set', state: 'running' });
    const next = run(running, session({ type: 'stopped', reason: 'CANCELLED' }));
    expect(next.panelState).toBe('idle');
    expect(next.errorCode).toBeNull();
  });

  it('stopped with any other reason: error with that code', () => {
    const next = run(initialModel(), session({ type: 'stopped', reason: 'SERVER_ERROR' }));
    expect(next.panelState).toBe('error');
    expect(next.errorCode).toBe('SERVER_ERROR');
  });

  it('stopped: closes a confirmation card that belongs to the dead task', () => {
    const open = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'x' }));
    expect(run(open, session({ type: 'stopped', reason: 'CANCELLED' })).confirm).toBeNull();
  });

  it('stopped BLOCKED: the guard-block card stays (it is the evidence)', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'PATTERN' }), session({ type: 'stopped', reason: 'BLOCKED' }));
    expect(blocked.guardBlock).not.toBeNull();
    expect(blocked.errorCode).toBe('BLOCKED');
  });

  it('state: no visible change yet (U4 will use it), and no needless re-render', () => {
    const before = initialModel();
    expect(run(before, session({ type: 'state', state: 'OBSERVING' as never }))).toBe(before);
  });

  it('rehydration_rejected: no visible change yet (U4 step outcome), same object', () => {
    const before = initialModel();
    expect(run(before, session({ type: 'rehydration_rejected', code: 'TYPE_MISMATCH' }))).toBe(before);
  });
});

describe('panelReducer — direct actions', () => {
  it('task_started resets everything from the previous task and enters loading', () => {
    const dirty = run(
      initialModel('timeline'),
      session({ type: 'step', step: step() }, payload()),
      session({ type: 'report', content: 'old' }),
      session({ type: 'guard_blocked', rule: 'SCHEMA' }),
      { type: 'failed', code: 'X' },
    );
    const next = run(dirty, { type: 'task_started' });
    expect(next).toEqual({ ...initialModel('server'), panelState: 'loading' });
  });

  it('failed sets error with the code, or null when the cause is unnamed', () => {
    expect(run(initialModel(), { type: 'failed', code: 'NO_ACTIVE_TAB' })).toMatchObject({ panelState: 'error', errorCode: 'NO_ACTIVE_TAB' });
    expect(run(initialModel(), { type: 'failed', code: null })).toMatchObject({ panelState: 'error', errorCode: null });
  });

  it('confirm_decided closes the card and resumes running', () => {
    const waiting = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'x' }));
    expect(run(waiting, { type: 'confirm_decided' })).toMatchObject({ confirm: null, panelState: 'running' });
  });

  it('confirm_decided after Stop does NOT flip an idle panel back to running', () => {
    // Real bug in the old code: the card's 60 s timeout fired after Stop and set "running".
    const waiting = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', description: 'x' }));
    const stopped = run(waiting, session({ type: 'stopped', reason: 'CANCELLED' }));
    expect(run(stopped, { type: 'confirm_decided' }).panelState).toBe('idle');
  });

  it('guard_dismissed clears the card', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'SCHEMA' }));
    expect(run(blocked, { type: 'guard_dismissed' }).guardBlock).toBeNull();
  });
});

describe('default-tab rule (UI_DESIGN §3, U.11)', () => {
  it('a new task selects Server saw, whatever tab was open', () => {
    expect(run(initialModel('report'), { type: 'task_started' }).activeTab).toBe('server');
  });

  it('finishing with report content selects Report', () => {
    const next = run(initialModel('server'), session({ type: 'report', content: 'r' }), session({ type: 'done' }));
    expect(next.activeTab).toBe('report');
    expect(next.reportUnseen).toBe(false);
  });

  it('finishing with NO report leaves the tab the user is on', () => {
    expect(run(initialModel('timeline'), session({ type: 'done' })).activeTab).toBe('timeline');
  });

  it("a user's pick is not yanked back by later events", () => {
    const next = run(initialModel('server'), { type: 'tab_selected', tab: 'timeline' }, session({ type: 'step', step: step() }, payload()), session({ type: 'sanitized_preview', payload: payload() }));
    expect(next.activeTab).toBe('timeline');
  });

  it('opening Report clears its dot', () => {
    const next = run(initialModel('server'), session({ type: 'report', content: 'r' }), { type: 'tab_selected', tab: 'report' });
    expect(next.reportUnseen).toBe(false);
  });
});

describe('selectStatusCard — precedence (U.10)', () => {
  const base = initialModel();
  const withAll = (patch: Partial<PanelModel>): PanelModel => ({ ...base, ...patch });

  it('maps each plain panel state to its card', () => {
    expect(selectStatusCard(base)).toBe('idle');
    expect(selectStatusCard(withAll({ panelState: 'no-permission' }))).toBe('permission');
    expect(selectStatusCard(withAll({ panelState: 'loading' }))).toBe('loading');
    expect(selectStatusCard(withAll({ panelState: 'running' }))).toBe('running');
    expect(selectStatusCard(withAll({ panelState: 'done' }))).toBe('done');
    expect(selectStatusCard(withAll({ panelState: 'error', errorCode: 'X' }))).toBe('error');
  });

  it('a confirmation that arrives over an existing error replaces it', () => {
    const errored = run(initialModel(), { type: 'failed', code: 'GATEWAY_UNREACHABLE' });
    expect(selectStatusCard(errored)).toBe('error');
    const confirming = run(errored, session({ type: 'confirmation_required', risk: 'high', description: 'x' }));
    expect(selectStatusCard(confirming)).toBe('confirmation');
  });

  it('holds even when the conditions are true at once (the rule reads fields, not panelState)', () => {
    const both = withAll({ panelState: 'error', errorCode: 'X', confirm: { risk: 'low', description: 'x' } });
    expect(selectStatusCard(both)).toBe('confirmation');
  });

  it('full order: guard block > confirmation > ask user > error > permission > loading > running > done > idle', () => {
    const all = withAll({ guardBlock: { rule: 'R' }, confirm: { risk: 'low', description: 'd' }, askUser: { question: 'q' }, panelState: 'error' });
    const order: string[] = [];
    let m: PanelModel = all;
    order.push(selectStatusCard(m));
    m = { ...m, guardBlock: null };
    order.push(selectStatusCard(m));
    m = { ...m, confirm: null };
    order.push(selectStatusCard(m));
    m = { ...m, askUser: null };
    order.push(selectStatusCard(m));
    expect(order).toEqual(['guard-block', 'confirmation', 'ask-user', 'error']);
  });

  it('guard block outranks everything, including a pending confirmation', () => {
    expect(selectStatusCard(withAll({ guardBlock: { rule: 'R' }, confirm: { risk: 'high', description: 'd' } }))).toBe('guard-block');
  });

  it('only the decision cards pin under the task bar', () => {
    expect([...PINNED_CARDS].sort()).toEqual(['ask-user', 'confirmation', 'guard-block']);
  });
});

describe('isTaskLive — Stop must be offered for the whole task', () => {
  it('is live while loading, running, waiting on a confirmation, or blocked', () => {
    for (const state of ['loading', 'running', 'awaiting-confirmation', 'blocked'] as const) expect(isTaskLive(state)).toBe(true);
  });
  it('is not live when idle, done, errored or lacking permission', () => {
    for (const state of ['idle', 'done', 'error', 'no-permission'] as const) expect(isTaskLive(state)).toBe(false);
  });
});
