// UI_DESIGN §3 / phase_ui_panel.md U3 — shows exactly ONE card, chosen by `selectStatusCard`
// (store.ts owns the precedence rule). Cards that need a decision render in the `pinned` slot,
// which sits in the sticky block under the task bar; everything else renders in the `flow` slot
// with the page. Both slots compute the same selection, so there is a single source of truth and
// a card can never appear in both places.
//
// The running / loading / done / error / permission cards are deliberately plain for now: they keep
// today's wording and are replaced by U4's StepCard, U8's LoadingCard and U6's Permission / Error /
// Done cards.

import { ConfirmAction } from './ConfirmAction';
import { GuardBlockCard } from './GuardBlockCard';
import { panelStateLabel } from './PanelStates';
import { Card } from './primitives/Card';
import { PINNED_CARDS, selectStatusCard, type PanelModel } from './store';

export interface StatusZoneProps {
  model: PanelModel;
  slot: 'pinned' | 'flow';
  onConfirmDecision: (allowed: boolean) => void;
  onGuardRetry: () => void;
  onGuardStop: () => void;
}

export function StatusZone({ model, slot, onConfirmDecision, onGuardRetry, onGuardStop }: StatusZoneProps) {
  const kind = selectStatusCard(model);
  if (PINNED_CARDS.has(kind) !== (slot === 'pinned')) return null;

  switch (kind) {
    case 'guard-block':
      // `count` is still the placeholder 1; the guard's real count is U6 (U.20).
      return <GuardBlockCard rule={model.guardBlock!.rule} entity={model.guardBlock!.entity} count={1} onRetry={onGuardRetry} onStop={onGuardStop} />;

    case 'confirmation':
      return <ConfirmAction risk={model.confirm!.risk} description={model.confirm!.description} onDecide={onConfirmDecision} />;

    case 'ask-user':
      // Read-only until U10's AskUserCard adds a reply field. Model text is data: rendered as a
      // text node, never as HTML (NFR-12).
      return (
        <Card tone="warn" role="alertdialog" aria-label="AEGIS needs an answer">
          <p class="a-card__title">AEGIS needs an answer</p>
          <p class="a-card__body">{model.askUser!.question}</p>
        </Card>
      );

    case 'error':
      return (
        <Card tone="danger" role="alert">
          <p class="a-text-danger">{model.errorCode ? `Error: ${model.errorCode}` : 'Error'}</p>
        </Card>
      );

    case 'permission':
      return (
        <Card>
          <p class="a-text-danger">This site needs host permission before AEGIS can run a task here. Try Run again to be prompted.</p>
        </Card>
      );

    case 'loading':
    case 'running':
      return (
        <Card role="status">
          <p class="a-card__title">{panelStateLabel(model.panelState === 'loading' ? 'loading' : 'running')}</p>
        </Card>
      );

    case 'done':
      return (
        <Card role="status">
          <p class="a-card__title">{panelStateLabel('done')}</p>
        </Card>
      );

    case 'idle':
      return <p class="a-empty">Ready. Open the page you want AEGIS to work on, then describe the task.</p>;
  }
}
