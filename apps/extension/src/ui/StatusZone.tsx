// UI_DESIGN §3 / phase_ui_panel.md U3 — shows exactly ONE card, chosen by `selectStatusCard`
// (store.ts owns the precedence rule). Cards that need a decision render in the `pinned` slot,
// which sits in the sticky block under the task bar; everything else renders in the `flow` slot
// with the page. Both slots compute the same selection, so there is a single source of truth and
// a card can never appear in both places.

import { AskUserCard } from './AskUserCard';
import { ConfirmAction } from './ConfirmAction';
import { DoneCard } from './DoneCard';
import { ErrorCard, type ErrorActionKind } from './ErrorCard';
import { formatDuration } from './format';
import { GuardBlockCard } from './GuardBlockCard';
import { LoadingCard } from './LoadingCard';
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
  onSelectPrompt?: (prompt: string) => void;
  onAnswer?: (answer: string | null) => void;
  onReplyWithTask?: (answer: string) => void;
}

export interface StatusZoneProps {
  model: PanelModel;
  slot: 'pinned' | 'flow';
  actions: StatusActions;
  errorDetail?: string | null;
}

const EXAMPLE_PROMPTS = [
  'Log in and submit the form',
  'Fill my profile details and save',
  'Summarise the main information on this page',
] as const;

/** Plain label card for running before the first stage event, or loading when no manifest list was seeded. */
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

export function StatusZone({ model, slot, actions, errorDetail }: StatusZoneProps) {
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
      return <ConfirmAction risk={model.confirm!.risk} request={model.confirm!.request} description={model.confirm!.description} onDecide={actions.onConfirmDecision} />;

    case 'ask-user':
      return <AskUserCard question={model.askUser!.question} onAnswer={actions.onAnswer} onReplyWithTask={actions.onReplyWithTask} />;

    case 'error': {
      const onAction = (action: ErrorActionKind) => {
        if (action === 'retry') actions.onRunAgain();
        else if (action === 'settings') actions.onOpenSettings();
        else if (action === 'reload') actions.onReloadPanel();
        else actions.onNewTask();
      };
      return <ErrorCard code={model.errorCode} detail={errorDetail} onAction={onAction} />;
    }

    case 'permission':
      return model.permission ? (
        <PermissionCard origin={model.permission.origin} refused={model.permission.refused} onGrant={actions.onGrantAccess} onCancel={actions.onCancelPermission} />
      ) : (
        <ErrorCard code="PERMISSION_DENIED" onAction={() => actions.onRunAgain()} />
      );

    case 'running':
      return model.live ? <StepCard live={model.live} waiting={model.panelState === 'awaiting-confirmation'} /> : <PlainStateCard state="running" />;

    case 'loading':
      return model.models.length > 0 ? <LoadingCard models={model.models} /> : <PlainStateCard state="loading" />;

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
          {actions.onSelectPrompt && (
            <div class="a-idle__prompts" aria-label="Example tasks">
              {EXAMPLE_PROMPTS.map((prompt) => (
                <button key={prompt} type="button" class="a-prompt-chip" onClick={() => actions.onSelectPrompt!(prompt)}>
                  <span>{prompt}</span>
                  <span class="a-prompt-chip__arrow" aria-hidden="true">→</span>
                </button>
              ))}
            </div>
          )}
          {model.lastTask && <p class="a-idle__last a-text-sm a-text-muted">{lastTaskLine(model.lastTask)}</p>}
        </div>
      );
  }
}
