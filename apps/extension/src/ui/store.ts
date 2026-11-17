// phase_ui_panel.md §4.2 / U.9 — the panel's whole view state as one pure reducer.
//
// `main.tsx` used to hold a dozen separate `useState`s that `handleSessionEvent` updated piecemeal,
// which made the status-zone precedence rule (UI_DESIGN §3) impossible to state in one place.
// Everything the panel *shows* lives here; everything it *does* (Session, worker, capture, the
// confirmation promise's `resolve`) stays in `main.tsx`.
//
// Pure and DOM-free on purpose: unit-tested without jsdom (`test/unit/ui-store.spec.ts`).
// The model holds no vault values. `SanitizedContext` is what the server already saw, and the
// confirmation description arrives from the host already masked (design.md §9.4).

import type { SanitizedContext } from '@aegis/protocol';
import type { PlannedActionView } from '../host/actions/plan-view';
import type { SessionEvent, StageName, StepRecord } from '../host/session';
import type { PanelState } from './PanelStates';
import { stepTotal } from './stages';

export type TabId = 'server' | 'timeline' | 'report';
export const TAB_IDS: readonly TabId[] = ['server', 'timeline', 'report'];

/** The step the agent is on right now (or just finished), built only from `stage`, `plan` and `step`
 * events. Durations of finished stages come from consecutive `stage` timestamps while the step runs
 * and are replaced by the step's own authoritative timings when it completes. */
export interface LiveStep {
  stepIndex: number;
  maxSteps: number;
  /** The stage currently running; `null` once the step has completed. */
  stage: StageName | null;
  stages: Partial<Record<StageName, { startedAt: number; durationMs?: number }>>;
  actions: PlannedActionView[];
  outcome: StepRecord['outcome'] | null;
  /** Sum of the step's stage timings; `null` until it completes. */
  totalMs: number | null;
}

/** What the panel can honestly say about one step's payload.
 *  - `sending`     guard passed, the request is in flight
 *  - `sent`        the server answered
 *  - `blocked`     the guard stopped it; nothing left the device
 *  - `unsent`      guard passed but the server could not be reached (DR-2: prepared, not sent)
 *  - `unconfirmed` the task was stopped while the request was in flight: the panel cannot know
 *                  whether it arrived, and says so rather than guessing */
export type PayloadStatus = 'sending' | 'sent' | 'blocked' | 'unsent' | 'unconfirmed';

export interface PayloadEntry {
  stepId: string;
  status: PayloadStatus;
  /** `null` for a blocked step ON PURPOSE: that payload may contain the very value the guard
   * caught, and the panel must never render a raw sensitive value (UI_DESIGN §15 rule 1). */
  payload: SanitizedContext | null;
  /** Refs the user had un-redacted when this payload was built; it deliberately carries those
   * values in clear, so the headline must not claim "0 raw values sent" for it. */
  unredactedRefs: string[];
  blocked?: { rule: string; entity?: string };
}

export interface PanelModel {
  panelState: PanelState;
  steps: StepRecord[];
  /** One entry per step payload, in step order. Replaces the old single `lastPayload` so any
   * earlier step can be inspected (UI_DESIGN §7.9, the step picker). */
  payloads: PayloadEntry[];
  /** The step the proof tab shows. `null` follows the latest. */
  selectedStep: string | null;
  /** Refs the user un-redacted this session (FR-36). Survives switching tabs. */
  unredacted: string[];
  report: { title?: string; content: string } | null;
  /** Reason code of the last failure. Only shown while `panelState === 'error'`. `null` = a
   * failure whose cause the session did not name (for example the content port dropped). */
  errorCode: string | null;
  guardBlock: { rule: string; entity?: string } | null;
  confirm: { risk: 'low' | 'medium' | 'high'; description: string } | null;
  askUser: { question: string } | null;
  /** `null` until the first `stage` event of a task. Kept after the step ends (it shows the
   * outcome) until the next step's first stage replaces it, and cleared when a task starts. */
  live: LiveStep | null;
  activeTab: TabId;
  /** The Report tab shows a dot when content arrived while another tab was open. */
  reportUnseen: boolean;
}

export function initialModel(activeTab: TabId = 'server'): PanelModel {
  return {
    panelState: 'idle',
    steps: [],
    payloads: [],
    selectedStep: null,
    unredacted: [],
    report: null,
    errorCode: null,
    guardBlock: null,
    confirm: null,
    askUser: null,
    live: null,
    activeTab,
    reportUnseen: false,
  };
}

export type PanelAction =
  /** A new task begins: clears everything from the previous one. */
  | { type: 'task_started' }
  /** Direct transitions `main.tsx` makes outside the session's own event stream. */
  | { type: 'state_set'; state: 'no-permission' | 'running' | 'idle' }
  | { type: 'failed'; code: string | null }
  /** `ledgerPayload` is the ledger's latest payload, read by the caller when a `step` event fires
   * (the event itself does not carry it). */
  | { type: 'session'; event: SessionEvent; ledgerPayload?: SanitizedContext | null }
  | { type: 'confirm_decided' }
  | { type: 'step_selected'; stepId: string | null }
  | { type: 'unredacted'; ref: string }
  | { type: 'guard_dismissed' }
  | { type: 'tab_selected'; tab: TabId };

export function panelReducer(model: PanelModel, action: PanelAction): PanelModel {
  switch (action.type) {
    case 'task_started':
      return {
        ...initialModel('server'), // UI_DESIGN §3: Server saw while a task is running
        panelState: 'loading',
      };

    case 'state_set':
      return { ...model, panelState: action.state };

    case 'failed':
      return { ...model, panelState: 'error', errorCode: action.code };

    case 'confirm_decided':
      // Only resume if we are still waiting. After Stop the card's own timeout can fire later;
      // it must not flip an idle or errored panel back to "running".
      return {
        ...model,
        confirm: null,
        panelState: model.panelState === 'awaiting-confirmation' ? 'running' : model.panelState,
      };

    case 'step_selected':
      return { ...model, selectedStep: action.stepId };

    case 'unredacted':
      return model.unredacted.includes(action.ref) ? model : { ...model, unredacted: [...model.unredacted, action.ref] };

    case 'guard_dismissed':
      return { ...model, guardBlock: null };

    case 'tab_selected':
      return { ...model, activeTab: action.tab, reportUnseen: action.tab === 'report' ? false : model.reportUnseen };

    case 'session':
      return reduceSessionEvent(model, action.event, action.ledgerPayload);
  }
}

function reduceSessionEvent(model: PanelModel, event: SessionEvent, ledgerPayload: SanitizedContext | null | undefined): PanelModel {
  switch (event.type) {
    case 'step':
      return {
        ...model,
        steps: [...model.steps, event.step],
        // The server answered, so the payload for this step was sent. The ledger payload only
        // matters when no preview preceded it (the preview already carries the same payload).
        payloads: upsertPayload(model.payloads, event.step.stepId, (existing) => {
          const payload = ledgerPayload ?? existing?.payload ?? null;
          return payload ? { stepId: event.step.stepId, status: 'sent', payload, unredactedRefs: existing?.unredactedRefs ?? model.unredacted } : null;
        }),
        live: completeLiveStep(model.live, event.step),
      };

    case 'stage':
      return {
        ...model,
        live: advanceLiveStep(model.live, event),
        // The validate stage only begins once the server has replied, so that is when this step's
        // request is known to have been sent. Waiting for the `step` event instead would keep
        // saying "Sending…" through a confirmation the user is answering about a plan the server
        // already returned (the step does not finish until the action has been acted on).
        payloads: event.stage === 'validate' ? markSent(model.payloads, `s-${event.stepIndex}`) : model.payloads,
      };

    case 'plan':
      // A plan for a step we are not tracking (no stage event preceded it) has nowhere to show.
      return model.live && model.live.stepIndex === event.stepIndex ? { ...model, live: { ...model.live, actions: event.actions } } : model;

    case 'sanitized_preview':
      // Fires after the guard passes and before the network call, so the payload survives a
      // SERVER_ERROR. Status is `sending` until the step completes or the task ends.
      return {
        ...model,
        payloads: upsertPayload(model.payloads, event.payload.step_id, () => ({ stepId: event.payload.step_id, status: 'sending', payload: event.payload, unredactedRefs: model.unredacted })),
      };

    case 'report':
      return { ...model, report: { title: event.title, content: event.content }, reportUnseen: model.activeTab !== 'report' };

    case 'ask_user':
      return { ...model, askUser: { question: event.question } };

    case 'done': {
      const report = event.summary ? { content: event.summary } : model.report;
      return {
        ...model,
        panelState: 'done',
        report,
        confirm: null,
        askUser: null,
        // UI_DESIGN §3: land on Report when the task finished with report content.
        activeTab: report ? 'report' : model.activeTab,
        reportUnseen: report ? false : model.reportUnseen,
      };
    }

    case 'guard_blocked': {
      // The event carries no step id; the live step is the one that was being built.
      const stepId = `s-${model.live?.stepIndex ?? model.steps.length + 1}`;
      return {
        ...model,
        panelState: 'blocked',
        guardBlock: { rule: event.rule, entity: event.entity },
        payloads: upsertPayload(model.payloads, stepId, () => ({ stepId, status: 'blocked', payload: null, unredactedRefs: [], blocked: { rule: event.rule, entity: event.entity } })),
      };
    }

    case 'confirmation_required':
      return { ...model, panelState: 'awaiting-confirmation', confirm: { risk: event.risk, description: event.description } };

    case 'stopped':
      // A card for a task that is over must not outlive it. The guard-block card is the
      // exception: it is the evidence, and stays until the user dismisses it.
      return event.reason === 'CANCELLED'
        ? { ...model, panelState: 'idle', confirm: null, askUser: null, payloads: settleSending(model.payloads, event.reason) }
        : { ...model, panelState: 'error', errorCode: event.reason, confirm: null, askUser: null, payloads: settleSending(model.payloads, event.reason) };

    // `state` is not used for the step card on purpose: the controller moves state *before* the
    // work (see the `stage` event's comment), so it cannot say which stage is running. And
    // `rehydration_rejected` has no UI yet (it belongs in the step outcome line, U10). Returning the
    // same object means no re-render.
    case 'state':
    case 'rehydration_rejected':
      return model;
  }
}

/** A task is live from the moment Run is pressed until it ends. Stop must be offered for all of it
 * (UI_DESIGN §1 UX-3, "Stop is always reachable"): a confirmation or guard block is a *pause inside*
 * a live task, not the end of it. The task bar used to offer Stop only for `running`/`loading`,
 * so with a confirmation card open the only way out was Deny. */
export function isTaskLive(panelState: PanelState): boolean {
  return panelState === 'loading' || panelState === 'running' || panelState === 'awaiting-confirmation' || panelState === 'blocked';
}

/** Replaces the entry for `stepId` (or appends one), keeping step order. `build` may return `null`
 * to leave the list unchanged. */
function upsertPayload(payloads: PayloadEntry[], stepId: string, build: (existing: PayloadEntry | undefined) => PayloadEntry | null): PayloadEntry[] {
  const index = payloads.findIndex((p) => p.stepId === stepId);
  const next = build(index >= 0 ? payloads[index] : undefined);
  if (!next) return payloads;
  if (index < 0) return [...payloads, next];
  return payloads.map((p, i) => (i === index ? next : p));
}

function markSent(payloads: PayloadEntry[], stepId: string): PayloadEntry[] {
  return payloads.some((p) => p.stepId === stepId && p.status === 'sending') ? payloads.map((p) => (p.stepId === stepId && p.status === 'sending' ? { ...p, status: 'sent' } : p)) : payloads;
}

/** A task that ends while a request is in flight cannot know whether it arrived. A refused or
 * unreachable server is the one case it does know (the request never completed). */
function settleSending(payloads: PayloadEntry[], reason: string): PayloadEntry[] {
  const status: PayloadStatus = reason === 'SERVER_ERROR' ? 'unsent' : 'unconfirmed';
  return payloads.some((p) => p.status === 'sending') ? payloads.map((p) => (p.status === 'sending' ? { ...p, status } : p)) : payloads;
}

/** The entry the proof tab is showing: the picked step, else the latest. */
export function selectedEntry(model: Pick<PanelModel, 'payloads' | 'selectedStep'>): PayloadEntry | null {
  return model.payloads.find((p) => p.stepId === model.selectedStep) ?? model.payloads.at(-1) ?? null;
}

function advanceLiveStep(live: LiveStep | null, event: Extract<SessionEvent, { type: 'stage' }>): LiveStep {
  const base: LiveStep =
    live && live.stepIndex === event.stepIndex
      ? live
      : { stepIndex: event.stepIndex, maxSteps: event.maxSteps, stage: null, stages: {}, actions: [], outcome: null, totalMs: null };
  const stages = { ...base.stages };
  // The previous stage ends the moment the next one begins.
  const running = base.stage ? stages[base.stage] : undefined;
  if (base.stage && running && running.durationMs === undefined) stages[base.stage] = { ...running, durationMs: event.at - running.startedAt };
  stages[event.stage] = { startedAt: event.at };
  return { ...base, maxSteps: event.maxSteps, stage: event.stage, stages };
}

function completeLiveStep(live: LiveStep | null, step: StepRecord): LiveStep | null {
  if (!live || live.stepIndex !== step.stepIndex) return live;
  const stages = { ...live.stages };
  // Authoritative timings replace the timestamp-derived ones. A stage that never started (the step
  // ended early, for example on a rejected plan) stays absent, i.e. shown as not run.
  for (const name of Object.keys(stages) as StageName[]) stages[name] = { startedAt: stages[name]!.startedAt, durationMs: step.stageTimings[name] };
  return { ...live, stage: null, stages, outcome: step.outcome, totalMs: stepTotal(step) };
}

// ---------------------------------------------------------------------------------------------
// Status zone: exactly one card at a time (UI_DESIGN §3).
// ---------------------------------------------------------------------------------------------

export type StatusCardKind = 'guard-block' | 'confirmation' | 'ask-user' | 'error' | 'permission' | 'loading' | 'running' | 'done' | 'idle';

/** Things that need the user's decision pin under the task bar so they cannot scroll out of sight.
 * Everything else flows with the page. */
export const PINNED_CARDS: ReadonlySet<StatusCardKind> = new Set<StatusCardKind>(['guard-block', 'confirmation', 'ask-user']);

/** Precedence: what needs a decision beats what only informs. A confirmation that arrives over an
 * older error replaces it. Each predicate reads its own field, not `panelState`, so the rule
 * holds even when two conditions are true at once. */
export function selectStatusCard(model: PanelModel): StatusCardKind {
  if (model.guardBlock) return 'guard-block';
  if (model.confirm) return 'confirmation';
  if (model.askUser) return 'ask-user';
  if (model.panelState === 'error') return 'error';
  if (model.panelState === 'no-permission') return 'permission';
  if (model.panelState === 'loading') return 'loading';
  if (model.panelState === 'running' || model.panelState === 'awaiting-confirmation' || model.panelState === 'blocked') return 'running';
  if (model.panelState === 'done') return 'done';
  return 'idle';
}

/** What the flow slot shows. A pinned decision card does not hide the step it is pausing: with a
 * confirmation open, the step card stays underneath, reading "waiting for you" (UI_DESIGN §6.5). */
export function selectFlowCard(model: PanelModel): StatusCardKind | null {
  const kind = selectStatusCard(model);
  if (!PINNED_CARDS.has(kind)) return kind;
  return model.live && (model.panelState === 'awaiting-confirmation' || model.panelState === 'running') ? 'running' : null;
}
