// UI_DESIGN §3 / phase_ui_panel.md U3 — shows exactly ONE card, chosen by `selectStatusCard`
// (store.ts owns the precedence rule). Cards that need a decision render in the `pinned` slot,
// which sits in the sticky block under the task bar; everything else renders in the `flow` slot
// with the page. Both slots compute the same selection, so there is a single source of truth and
// a card can never appear in both places.
//
// The loading card is still plain; it becomes U8's LoadingCard. The running card is U4's StepCard.
// Permission, error, done, guard and idle are U6.

import { ConfirmAction } from './ConfirmAction';
import { DoneCard } from './DoneCard';
import { ErrorCard, type ErrorActionKind } from './ErrorCard';
import { formatDuration } from './format';
import { GuardBlockCard } from './GuardBlockCard';
import { panelStateLabel } from './PanelStates';
import { PermissionCard } from './PermissionCard';
import { Card } from './primitives/Card';
import { StepCard } from './StepCard';
import { keptRefs, PINNED_CARDS, selectFlowCard, selectStatusCard, type LastTask, type PanelModel } from './store';

/** Everything a status card can ask `main.tsx` to do. */
export interface StatusActions {
  onConfirmDecision: (allowed: boolean) => void;
  onViewBlocked: () => void;
  /** Runs the last task again from the start, with the same text. */
  onRunAgain: () => void;
  onDismissGuard: () => void;
  /** Must request the permission synchronously: it is called straight from the click. */
  onGrantAccess: () => void;
  onCancelPermission: () => void;
  onOpenSettings: () => void;
  onReloadPanel: () => void;
  onExportLedger: () => void;
  onNewTask: () => void;
}

export interface StatusZoneProps {
  model: PanelModel;
  slot: 'pinned' | 'flow';
  actions: StatusActions;
}

/** Plain label card for states whose real card does not exist yet (loading: U8) or has no data yet
 * (running before the first stage event). */
function PlainStateCard({ state }: { state: 'loading' | 'running' }) {
  return (
    <Card role="status">
      <p class="a-card__title">{panelStateLabel(state)}</p>
    </Card>
  );
}

/** UI_DESIGN §6.1: the previous run, collapsed to one line, until a new task starts [A]. */
export function lastTaskLine(last: LastTask): string {
  const parts = [`done in ${last.steps} ${last.steps === 1 ? 'step' : 'steps'}`];
  if (last.durationMs !== null) parts.push(formatDuration(last.durationMs));
  parts.push(`${last.kept} ${last.kept === 1 ? 'value' : 'values'} stayed on this device`);
  return `Last task: ${parts.join(' · ')}`;
}

export function StatusZone({ model, slot, actions }: StatusZoneProps) {
  // Pinned slot: the decision card itself. Flow slot: everything else, plus the step card kept
  // underneath a decision card that is pausing it (see `selectFlowCard`).
  const kind = slot === 'pinned' ? selectStatusCard(model) : selectFlowCard(model);
  if (kind === null || PINNED_CARDS.has(kind) !== (slot === 'pinned')) return null;

  switch (kind) {
    case 'guard-block':
      return (
        <GuardBlockCard
          rule={model.guardBlock!.rule}
          entity={model.guardBlock!.entity}
          count={model.guardBlock!.count}
          onViewBlocked={actions.onViewBlocked}
          onRunAgain={actions.onRunAgain}
          onDismiss={actions.onDismissGuard}
        />
      );

    case 'confirmation':
      return <ConfirmAction risk={model.confirm!.risk} description={model.confirm!.description} onDecide={actions.onConfirmDecision} />;

    case 'ask-user':
      // Read-only until U10's AskUserCard adds a reply field. Model text is data: rendered as a
      // text node, never as HTML (NFR-12).
      return (
        <Card tone="warn" role="alertdialog" aria-label="AEGIS needs an answer">
          <p class="a-card__title">AEGIS needs an answer</p>
          <p class="a-card__body">{model.askUser!.question}</p>
        </Card>
      );

    case 'error': {
      const onAction = (action: ErrorActionKind) => {
        if (action === 'retry') actions.onRunAgain();
        else if (action === 'settings') actions.onOpenSettings();
        else if (action === 'reload') actions.onReloadPanel();
        else actions.onNewTask();
      };
      return <ErrorCard code={model.errorCode} onAction={onAction} />;
    }

    case 'permission':
      // `permission` is always set with the no-permission state; the fallback only keeps a stray
      // state from rendering nothing.
      return model.permission ? (
        <PermissionCard origin={model.permission.origin} refused={model.permission.refused} onGrant={actions.onGrantAccess} onCancel={actions.onCancelPermission} />
      ) : (
        <ErrorCard code="PERMISSION_DENIED" onAction={() => actions.onRunAgain()} />
      );

    case 'running':
      return model.live ? <StepCard live={model.live} waiting={model.panelState === 'awaiting-confirmation'} /> : <PlainStateCard state="running" />;

    case 'loading':
      return <PlainStateCard state="loading" />;

    case 'done': {
      const kept = keptRefs(model);
      return (
        <DoneCard
          steps={model.steps.length}
          durationMs={model.startedAt !== null && model.endedAt !== null ? model.endedAt - model.startedAt : null}
          kept={kept}
          unredacted={model.doneRefs.filter((ref) => !kept.includes(ref))}
          onExportLedger={actions.onExportLedger}
          onNewTask={actions.onNewTask}
        />
      );
    }

    case 'idle':
      return (
        <div class="a-idle">
          <p class="a-empty">Ready. Open the page you want AEGIS to work on, then describe the task.</p>
          {model.lastTask && <p class="a-idle__last a-text-sm a-text-muted">{lastTaskLine(model.lastTask)}</p>}
        </div>
      );
  }
}
