// phase_ui_panel.md U.9 / U.10 / U.11 — the panel reducer, one test per SessionEvent type, every
// precedence case, and the default-tab rule. Pure functions: no jsdom needed.
import { describe, expect, it } from 'vitest';
import type { SanitizedContext } from '@aegis/protocol';
import type { StepRecord } from '../../src/host/session';
import { distinctRefs, initialModel, isTaskLive, keptRefs, panelReducer, PINNED_CARDS, selectedEntry, selectFlowCard, selectStatusCard, type LegacyOrSessionEvent, type PanelAction, type PanelModel } from '../../src/ui/store';
import { confirmRequest } from './status-actions';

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
const session = (event: LegacyOrSessionEvent, ledgerPayload?: SanitizedContext | null): PanelAction => ({ type: 'session', event, ledgerPayload });

describe('panelReducer — one case per SessionEvent type', () => {
  it('step: appends the step and records its payload as sent, one entry per step in order', () => {
    const next = run(initialModel(), session({ type: 'step', step: step(1) }, payload('s-1')), session({ type: 'step', step: step(2) }, payload('s-2')));
    expect(next.steps.map((s) => s.stepIndex)).toEqual([1, 2]);
    expect(next.payloads.map((p) => [p.stepId, p.status])).toEqual([['s-1', 'sent'], ['s-2', 'sent']]);
  });

  it('step: with no ledger payload keeps the one the preview already stored, now marked sent', () => {
    const withPreview = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-1') }));
    const next = run(withPreview, session({ type: 'step', step: step(1) }, null));
    expect(next.payloads).toHaveLength(1);
    expect(next.payloads[0]).toMatchObject({ stepId: 's-1', status: 'sent' });
    expect(next.payloads[0]?.payload?.step_id).toBe('s-1');
  });

  it('step: with no payload at all adds no empty entry', () => {
    expect(run(initialModel(), session({ type: 'step', step: step(1) }, null)).payloads).toEqual([]);
  });

  it('sanitized_preview: stored as "sending", so the proof survives a failed server call (DR-2)', () => {
    const next = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-9') }));
    expect(next.payloads).toHaveLength(1);
    expect(next.payloads[0]).toMatchObject({ stepId: 's-9', status: 'sending' });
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
    const open = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }), session({ type: 'ask_user', question: 'q' }));
    const next = run(open, session({ type: 'done' }));
    expect(next.panelState).toBe('done');
    expect(next.confirm).toBeNull();
    expect(next.askUser).toBeNull();
  });

  it('done with a summary: becomes the report', () => {
    const next = run(initialModel(), session({ type: 'done', summary: 'All set' }));
    expect(next.report).toEqual({ content: 'All set' });
  });

  it('guard_blocked: panel is blocked and the rule/entity/count are kept', () => {
    const next = run(initialModel(), session({ type: 'guard_blocked', rule: 'VAULT_LEAK', entity: 'AADHAAR', count: 3 }));
    expect(next.panelState).toBe('blocked');
    expect(next.guardBlock).toEqual({ rule: 'VAULT_LEAK', entity: 'AADHAAR', count: 3 });
  });

  it('confirmation_required: panel awaits, card data kept', () => {
    const next = run(initialModel(), session({ type: 'confirmation_required', risk: 'medium', request: confirmRequest() }));
    expect(next.panelState).toBe('awaiting-confirmation');
    expect(next.confirm).toEqual({ risk: 'medium', request: confirmRequest() });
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
    const open = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }));
    expect(run(open, session({ type: 'stopped', reason: 'CANCELLED' })).confirm).toBeNull();
  });

  it('stopped BLOCKED: the guard-block card stays (it is the evidence)', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'PATTERN', count: 1 }), session({ type: 'stopped', reason: 'BLOCKED' }));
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
      session({ type: 'guard_blocked', rule: 'SCHEMA', count: 1 }),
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
    const waiting = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }));
    expect(run(waiting, { type: 'confirm_decided' })).toMatchObject({ confirm: null, panelState: 'running' });
  });

  it('confirm_decided after Stop does NOT flip an idle panel back to running', () => {
    // Real bug in the old code: the card's 60 s timeout fired after Stop and set "running".
    const waiting = run(initialModel(), session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }));
    const stopped = run(waiting, session({ type: 'stopped', reason: 'CANCELLED' }));
    expect(run(stopped, { type: 'confirm_decided' }).panelState).toBe('idle');
  });

  it('guard_dismissed clears the card', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'SCHEMA', count: 1 }));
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
    const confirming = run(errored, session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }));
    expect(selectStatusCard(confirming)).toBe('confirmation');
  });

  it('holds even when the conditions are true at once (the rule reads fields, not panelState)', () => {
    const both = withAll({ panelState: 'error', errorCode: 'X', confirm: { risk: 'low', request: confirmRequest() } });
    expect(selectStatusCard(both)).toBe('confirmation');
  });

  it('full order: guard block > confirmation > ask user > error > permission > loading > running > done > idle', () => {
    const all = withAll({ guardBlock: { rule: 'R', count: 1 }, confirm: { risk: 'low', request: confirmRequest() }, askUser: { question: 'q' }, panelState: 'error' });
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
    expect(selectStatusCard(withAll({ guardBlock: { rule: 'R', count: 1 }, confirm: { risk: 'high', request: confirmRequest() } }))).toBe('guard-block');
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

describe('live step (U4)', () => {
  const stage = (stageName: string, stepIndex: number, at: number): PanelAction => session({ type: 'stage', stage: stageName as never, stepIndex, maxSteps: 30, at });
  const stepRecord = (stepIndex: number, outcome: StepRecord['outcome'] = 'acted'): StepRecord => ({
    stepIndex,
    stepId: `s-${stepIndex}`,
    stageTimings: { observe: 6, perceive: 14, sanitize: 3, guard: 2, server: 690, validate: 4, act: 9 },
    actionsPlanned: 1,
    outcome,
  });

  it('the first stage event starts a live step with the budget and that stage current', () => {
    const next = run(initialModel(), stage('observe', 1, 1000));
    expect(next.live).toMatchObject({ stepIndex: 1, maxSteps: 30, stage: 'observe', outcome: null, totalMs: null, actions: [] });
    expect(next.live?.stages.observe).toEqual({ startedAt: 1000 });
  });

  it('the next stage closes the previous one, using the timestamp difference', () => {
    const next = run(initialModel(), stage('observe', 1, 1000), stage('perceive', 1, 1006), stage('sanitize', 1, 1020));
    expect(next.live?.stages.observe?.durationMs).toBe(6);
    expect(next.live?.stages.perceive?.durationMs).toBe(14);
    expect(next.live?.stages.sanitize).toEqual({ startedAt: 1020 }); // still running: no duration yet
    expect(next.live?.stage).toBe('sanitize');
  });

  it('a plan attaches to the matching step', () => {
    const actions = [{ op: 'click', targetName: 'Sign in', refs: [] }];
    const next = run(initialModel(), stage('observe', 1, 0), session({ type: 'plan', stepIndex: 1, actions }));
    expect(next.live?.actions).toEqual(actions);
  });

  it('a plan for a step that is not being tracked is ignored (same object, no re-render)', () => {
    const before = initialModel();
    expect(run(before, session({ type: 'plan', stepIndex: 1, actions: [] }))).toBe(before);
    const tracking = run(initialModel(), stage('observe', 2, 0));
    expect(run(tracking, session({ type: 'plan', stepIndex: 1, actions: [] }))).toBe(tracking);
  });

  it("a step's own timings replace the timestamp-derived ones and set the outcome and total", () => {
    const next = run(
      initialModel(),
      stage('observe', 1, 0), stage('perceive', 1, 99), stage('sanitize', 1, 100), stage('guard', 1, 101), stage('server', 1, 102), stage('validate', 1, 103), stage('act', 1, 104),
      session({ type: 'step', step: stepRecord(1) }),
    );
    expect(next.live?.stage).toBeNull();
    expect(next.live?.stages.observe?.durationMs).toBe(6); // authoritative, not 99
    expect(next.live?.stages.server?.durationMs).toBe(690);
    expect(next.live?.totalMs).toBe(6 + 14 + 3 + 2 + 690 + 4 + 9);
    expect(next.live?.outcome).toBe('acted');
  });

  it('a step that ended early leaves its later stages absent (shown as not run), not zeroed', () => {
    const next = run(initialModel(), stage('observe', 1, 0), stage('perceive', 1, 5), stage('sanitize', 1, 6), stage('guard', 1, 7), stage('server', 1, 8), stage('validate', 1, 9), session({ type: 'step', step: stepRecord(1, 'validation_failed') }));
    expect(next.live?.stages.act).toBeUndefined();
    expect(next.live?.outcome).toBe('validation_failed');
  });

  it('the next step replaces the finished one', () => {
    const next = run(initialModel(), stage('observe', 1, 0), session({ type: 'step', step: stepRecord(1) }), stage('observe', 2, 5000));
    expect(next.live).toMatchObject({ stepIndex: 2, stage: 'observe', outcome: null, actions: [] });
  });

  it('a step record for an untracked step leaves live alone (no stage events were seen)', () => {
    expect(run(initialModel(), session({ type: 'step', step: stepRecord(1) })).live).toBeNull();
  });

  it('a new task clears the live step', () => {
    expect(run(initialModel(), stage('observe', 1, 0), { type: 'task_started' }).live).toBeNull();
  });
});

describe('selectFlowCard — a decision card does not hide the step it pauses (U4)', () => {
  const live = run(initialModel(), session({ type: 'stage', stage: 'act', stepIndex: 1, maxSteps: 30, at: 0 }), { type: 'state_set', state: 'running' });

  it('with a confirmation open and a live step, the flow slot keeps the step card', () => {
    const confirming = run(live, session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() }));
    expect(selectStatusCard(confirming)).toBe('confirmation');
    expect(selectFlowCard(confirming)).toBe('running');
  });

  it('with a question open and a live step, the step card stays', () => {
    expect(selectFlowCard(run(live, session({ type: 'ask_user', question: 'q' })))).toBe('running');
  });

  it('with a confirmation but no live step, the flow slot is empty', () => {
    expect(selectFlowCard(run(initialModel(), session({ type: 'confirmation_required', risk: 'high', request: confirmRequest() })))).toBeNull();
  });

  it('a guard block never keeps a step card (the task has stopped)', () => {
    expect(selectFlowCard(run(live, session({ type: 'guard_blocked', rule: 'R', count: 1 }), session({ type: 'stopped', reason: 'BLOCKED' })))).toBeNull();
  });

  it('non-pinned cards flow exactly as before', () => {
    expect(selectFlowCard(live)).toBe('running');
    expect(selectFlowCard(initialModel())).toBe('idle');
  });
});

describe('payload entries and their honest status (U5)', () => {
  const preview = (id: string): PanelAction => session({ type: 'sanitized_preview', payload: payload(id) });

  it('a preview then a step: sending → sent', () => {
    const sending = run(initialModel(), preview('s-1'));
    expect(sending.payloads[0]?.status).toBe('sending');
    expect(run(sending, session({ type: 'step', step: step(1) }, payload('s-1'))).payloads[0]?.status).toBe('sent');
  });

  it('a server failure marks the in-flight payload "unsent" (DR-2: prepared, not sent)', () => {
    const next = run(initialModel(), preview('s-1'), session({ type: 'stopped', reason: 'SERVER_ERROR' }));
    expect(next.payloads[0]?.status).toBe('unsent');
    expect(next.payloads[0]?.payload).not.toBeNull(); // the sanitized bytes stay inspectable
  });

  it('a task stopped while a request was in flight is "unconfirmed", never claimed sent or unsent', () => {
    expect(run(initialModel(), preview('s-1'), session({ type: 'stopped', reason: 'CANCELLED' })).payloads[0]?.status).toBe('unconfirmed');
    expect(run(initialModel(), preview('s-1'), session({ type: 'stopped', reason: 'STEPS_EXCEEDED' as never })).payloads[0]?.status).toBe('unconfirmed');
  });

  it('stopping does not change payloads that were already sent', () => {
    const sent = run(initialModel(), preview('s-1'), session({ type: 'step', step: step(1) }, payload('s-1')), preview('s-2'));
    const next = run(sent, session({ type: 'stopped', reason: 'SERVER_ERROR' }));
    expect(next.payloads.map((p) => p.status)).toEqual(['sent', 'unsent']);
  });

  it('PRIVACY: a guard block records the step as blocked with NO payload (it may hold the caught value)', () => {
    const next = run(initialModel(), { type: 'session', event: { type: 'stage', stage: 'guard', stepIndex: 3, maxSteps: 30, at: 0 } }, session({ type: 'guard_blocked', rule: 'VAULT_LEAK', entity: 'AADHAAR', count: 1 }));
    expect(next.payloads).toHaveLength(1);
    expect(next.payloads[0]).toMatchObject({ stepId: 's-3', status: 'blocked', payload: null, blocked: { rule: 'VAULT_LEAK', entity: 'AADHAAR' } });
  });

  it('a blocked step with no live step falls back to the next step number', () => {
    const next = run(initialModel(), session({ type: 'step', step: step(1) }, payload('s-1')), session({ type: 'guard_blocked', rule: 'SCHEMA', count: 1 }));
    expect(next.payloads.map((p) => p.stepId)).toEqual(['s-1', 's-2']);
  });

  it('the same step id is replaced, not duplicated', () => {
    const next = run(initialModel(), preview('s-1'), preview('s-1'));
    expect(next.payloads).toHaveLength(1);
  });

  it('a new task clears the payloads, the selection and the un-redactions', () => {
    const dirty = run(initialModel(), preview('s-1'), { type: 'step_selected', stepId: 's-1' }, { type: 'unredacted', ref: '⟪EMAIL#1⟫' });
    expect(run(dirty, { type: 'task_started' })).toMatchObject({ payloads: [], selectedStep: null, unredacted: [] });
  });
});

describe('step selection (U5)', () => {
  const two = run(initialModel(), session({ type: 'step', step: step(1) }, payload('s-1')), session({ type: 'step', step: step(2) }, payload('s-2')));

  it('follows the latest by default', () => {
    expect(selectedEntry(two)?.stepId).toBe('s-2');
  });

  it('shows a picked earlier step', () => {
    expect(selectedEntry(run(two, { type: 'step_selected', stepId: 's-1' }))?.stepId).toBe('s-1');
  });

  it('a pinned step stays pinned when a newer step arrives', () => {
    const pinned = run(two, { type: 'step_selected', stepId: 's-1' }, session({ type: 'step', step: step(3) }, payload('s-3')));
    expect(selectedEntry(pinned)?.stepId).toBe('s-1');
  });

  it('null goes back to following the latest', () => {
    expect(selectedEntry(run(two, { type: 'step_selected', stepId: 's-1' }, { type: 'step_selected', stepId: null }))?.stepId).toBe('s-2');
  });

  it('a selection that no longer exists falls back to the latest rather than showing nothing', () => {
    expect(selectedEntry(run(two, { type: 'step_selected', stepId: 's-99' }))?.stepId).toBe('s-2');
  });

  it('there is no entry before anything was sent', () => {
    expect(selectedEntry(initialModel())).toBeNull();
  });
});

describe('un-redaction record (U5, FR-36)', () => {
  it('records a ref once', () => {
    const next = run(initialModel(), { type: 'unredacted', ref: '⟪EMAIL#1⟫' }, { type: 'unredacted', ref: '⟪EMAIL#1⟫' });
    expect(next.unredacted).toEqual(['⟪EMAIL#1⟫']);
  });

  it('a payload built after an un-redaction remembers it, so its headline cannot claim "0 raw values"', () => {
    const before = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-1') }));
    const after = run(before, { type: 'unredacted', ref: '⟪EMAIL#1⟫' }, session({ type: 'sanitized_preview', payload: payload('s-2') }));
    expect(after.payloads[0]?.unredactedRefs).toEqual([]); // already sent before the click
    expect(after.payloads[1]?.unredactedRefs).toEqual(['⟪EMAIL#1⟫']);
  });
});

describe('a payload is "sent" as soon as the server has answered, not when the step ends', () => {
  const preview = (id: string): PanelAction => session({ type: 'sanitized_preview', payload: payload(id) });
  const stage = (name: string, stepIndex = 1): PanelAction => session({ type: 'stage', stage: name as never, stepIndex, maxSteps: 30, at: 0 });

  it('the validate stage begins only after the server replied, so it marks the step sent', () => {
    // Real bug found in the browser: the headline said "Sending…" while the user was confirming an
    // action the server had already planned, because `sent` waited for the whole step to finish.
    const next = run(initialModel(), preview('s-1'), stage('server'), stage('validate'));
    expect(next.payloads[0]?.status).toBe('sent');
  });

  it('it is still "sending" while the request is in flight (the server stage)', () => {
    expect(run(initialModel(), preview('s-1'), stage('guard'), stage('server')).payloads[0]?.status).toBe('sending');
  });

  it('only the step whose validation began is marked', () => {
    const next = run(initialModel(), preview('s-1'), preview('s-2'), stage('validate', 2));
    expect(next.payloads.map((p) => p.status)).toEqual(['sending', 'sent']);
  });

  it('a failed server call never reaches validate, so it still ends "unsent"', () => {
    const next = run(initialModel(), preview('s-1'), stage('server'), session({ type: 'stopped', reason: 'SERVER_ERROR' }));
    expect(next.payloads[0]?.status).toBe('unsent');
  });

  it('does not touch a blocked or already-sent entry', () => {
    const blocked = run(initialModel(), stage('guard'), session({ type: 'guard_blocked', rule: 'R', count: 1 }), stage('validate'));
    expect(blocked.payloads[0]?.status).toBe('blocked');
  });
});

// ---------------------------------------------------------------------------------------------
// U6: permission, error, done and guard cards.
// ---------------------------------------------------------------------------------------------

describe('U6 — permission', () => {
  it('permission_needed shows the permission card with the origin; refused keeps the card', () => {
    const needed = run(initialModel(), { type: 'task_started' }, { type: 'permission_needed', origin: 'https://example.gov.in' });
    expect(selectStatusCard(needed)).toBe('permission');
    expect(needed.permission).toEqual({ origin: 'https://example.gov.in', refused: false });
    const refused = run(needed, { type: 'permission_refused' });
    expect(selectStatusCard(refused)).toBe('permission');
    expect(refused.permission?.refused).toBe(true);
  });

  it('cancel returns to idle; a stray cancel outside the permission state changes nothing', () => {
    const needed = run(initialModel(), { type: 'permission_needed', origin: 'https://a.test' });
    expect(run(needed, { type: 'permission_cancelled' }).panelState).toBe('idle');
    const running = run(initialModel(), { type: 'state_set', state: 'running' });
    expect(run(running, { type: 'permission_cancelled' })).toBe(running);
  });

  it('a new task clears an old permission prompt', () => {
    const needed = run(initialModel(), { type: 'permission_needed', origin: 'https://a.test' }, { type: 'permission_refused' });
    expect(run(needed, { type: 'task_started' }).permission).toBeNull();
  });
});

describe('U6 — guard card', () => {
  it('dismissing after the BLOCKED stop goes quietly to idle, not to a second card about the same thing', () => {
    const blocked = run(initialModel(), session({ type: 'guard_blocked', rule: 'PATTERN', entity: 'PAN', count: 2 }), session({ type: 'stopped', reason: 'BLOCKED' }));
    expect(selectStatusCard(blocked)).toBe('guard-block');
    const dismissed = run(blocked, { type: 'guard_dismissed' });
    expect(dismissed.panelState).toBe('idle');
    expect(selectStatusCard(dismissed)).toBe('idle');
  });

  it('view_blocked opens Server saw on the blocked step, even after picking another step', () => {
    let m = run(initialModel(), session({ type: 'sanitized_preview', payload: payload('s-1') }), session({ type: 'step', step: step(1) }), session({ type: 'stage', stage: 'observe', stepIndex: 2, maxSteps: 30, at: 0 }));
    m = run(m, session({ type: 'guard_blocked', rule: 'VAULT_LEAK', count: 1 }), { type: 'step_selected', stepId: 's-1' }, { type: 'tab_selected', tab: 'timeline' });
    const viewed = run(m, { type: 'view_blocked' });
    expect(viewed.activeTab).toBe('server');
    expect(viewed.selectedStep).toBe('s-2');
    expect(selectedEntry(viewed)?.status).toBe('blocked');
  });

  it('view_blocked with no blocked step changes nothing', () => {
    const m = initialModel();
    expect(run(m, { type: 'view_blocked' })).toBe(m);
  });
});

describe('U6 — done card and last task', () => {
  const p1 = { redactions: [{ ref: '⟪AADHAAR#1⟫' }, { ref: null }, { ref: '⟪EMAIL#2⟫' }] };
  const p2 = { redactions: [{ ref: '⟪EMAIL#2⟫' }, { ref: '⟪FACE#3⟫' }] };

  it('distinctRefs: first-seen order, no duplicates, no null refs', () => {
    expect(distinctRefs([p1, p2] as never)).toEqual(['⟪AADHAAR#1⟫', '⟪EMAIL#2⟫', '⟪FACE#3⟫']);
    expect(distinctRefs([])).toEqual([]);
  });

  it('done records the ledger refs and the end time; total = end - start', () => {
    const m = run(initialModel(), { type: 'task_started', at: 1000 }, { type: 'session', event: { type: 'done' }, ledgerRefs: ['⟪AADHAAR#1⟫'], at: 8400 });
    expect(m.doneRefs).toEqual(['⟪AADHAAR#1⟫']);
    expect(m.endedAt! - m.startedAt!).toBe(7400);
  });

  it('an un-redacted ref is not counted as kept on the device', () => {
    expect(keptRefs({ doneRefs: ['⟪A#1⟫', '⟪B#2⟫'], unredacted: ['⟪B#2⟫'] })).toEqual(['⟪A#1⟫']);
  });

  it('new_task: idle, clean slate, one-line summary of the run, and a fresh task bar', () => {
    let m = run(initialModel(), { type: 'task_started', at: 0 }, session({ type: 'sanitized_preview', payload: payload('s-1') }), session({ type: 'step', step: step(1) }));
    m = run(m, { type: 'unredacted', ref: '⟪B#2⟫' }, { type: 'session', event: { type: 'done', summary: 'ok' }, ledgerRefs: ['⟪A#1⟫', '⟪B#2⟫'], at: 5000 });
    const next = run(m, { type: 'new_task' });
    expect(next.panelState).toBe('idle');
    expect(next.payloads).toEqual([]);
    expect(next.report).toBeNull();
    expect(next.lastTask).toEqual({ steps: 1, durationMs: 5000, kept: 1 });
    expect(next.inputEpoch).toBe(m.inputEpoch + 1);
    expect(next.activeTab).toBe('server'); // done had moved to Report; a new task starts on Server saw
  });

  it('new_task only acts on a finished task', () => {
    const running = run(initialModel(), { type: 'state_set', state: 'running' });
    expect(run(running, { type: 'new_task' })).toBe(running);
  });

  it('starting a task clears the last-task line but keeps the task bar epoch', () => {
    const idle = { ...initialModel(), lastTask: { steps: 2, durationMs: 10, kept: 0 }, inputEpoch: 3 };
    const started = run(idle, { type: 'task_started', at: 1 });
    expect(started.lastTask).toBeNull();
    expect(started.inputEpoch).toBe(3);
  });

  it('a stop records the end time too', () => {
    const m = run(initialModel(), { type: 'task_started', at: 10 }, { type: 'session', event: { type: 'stopped', reason: 'SERVER_ERROR' }, at: 40 });
    expect(m.endedAt).toBe(40);
  });
});
