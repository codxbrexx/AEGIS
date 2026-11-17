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
import type { SessionEvent, StepRecord } from '../host/session';
import type { PanelState } from './PanelStates';

export type TabId = 'server' | 'timeline' | 'report';
export const TAB_IDS: readonly TabId[] = ['server', 'timeline', 'report'];

export interface PanelModel {
  panelState: PanelState;
  steps: StepRecord[];
  /** The most recent payload: either the last completed step's (from the ledger) or a
   * `sanitized_preview` that exists even when the server call then failed (DR-2). */
  lastPayload: SanitizedContext | null;
  report: { title?: string; content: string } | null;
  /** Reason code of the last failure. Only shown while `panelState === 'error'`. `null` = a
   * failure whose cause the session did not name (for example the content port dropped). */
  errorCode: string | null;
  guardBlock: { rule: string; entity?: string } | null;
  confirm: { risk: 'low' | 'medium' | 'high'; description: string } | null;
  askUser: { question: string } | null;
  activeTab: TabId;
  /** The Report tab shows a dot when content arrived while another tab was open. */
  reportUnseen: boolean;
}

export function initialModel(activeTab: TabId = 'server'): PanelModel {
  return {
    panelState: 'idle',
    steps: [],
    lastPayload: null,
    report: null,
    errorCode: null,
    guardBlock: null,
    confirm: null,
    askUser: null,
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
      return { ...model, steps: [...model.steps, event.step], lastPayload: ledgerPayload ?? model.lastPayload };

    case 'sanitized_preview':
      // Fires before the network call, so the preview survives a SERVER_ERROR; a later `step`
      // overwrites it with the same payload shape.
      return { ...model, lastPayload: event.payload };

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

    case 'guard_blocked':
      return { ...model, panelState: 'blocked', guardBlock: { rule: event.rule, entity: event.entity } };

    case 'confirmation_required':
      return { ...model, panelState: 'awaiting-confirmation', confirm: { risk: event.risk, description: event.description } };

    case 'stopped':
      // A card for a task that is over must not outlive it. The guard-block card is the
      // exception: it is the evidence, and stays until the user dismisses it.
      return event.reason === 'CANCELLED'
        ? { ...model, panelState: 'idle', confirm: null, askUser: null }
        : { ...model, panelState: 'error', errorCode: event.reason, confirm: null, askUser: null };

    // Not shown anywhere yet: `state` feeds U4's live step card, `rehydration_rejected` its step
    // outcome line. Returning the same object (no re-render) is the honest behaviour until then.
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
