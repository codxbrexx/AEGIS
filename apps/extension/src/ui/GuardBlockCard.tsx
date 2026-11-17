// UI_DESIGN §7.7 (U6, U.20) — shown when the egress guard blocks a step. Rule, entity and count are
// exactly what the guard reported (design.md's "counts, never values"); the headline is a plain
// sentence per rule.
//
// Deviation from the §7.7 wireframe [A]: its buttons are "Retry step" and "Stop task", but by the
// time this card shows, the session has already stopped with BLOCKED (session.ts emits
// `guard_blocked` then `stopped`). There is no step to retry and no task to stop, so the buttons say
// what they do: run the task again from the start, or dismiss the card.

import { CrossIcon } from './icons';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export interface GuardBlockCardProps {
  rule: string;
  entity?: string;
  count: number;
  onViewBlocked: () => void;
  onRunAgain: () => void;
  onDismiss: () => void;
}

/** The plain-language headline for each guard rule (UI_DESIGN §7.7's table). VAULT_LEAK and PATTERN
 * name the entity when the guard knows it; the vault-leak sweep does not (it matches normalized
 * values, not typed ones), so that sentence has an entity-free form. */
export function guardSentence(rule: string, entity?: string): string {
  switch (rule) {
    case 'SCHEMA':
      return 'The outgoing request had an unexpected shape.';
    case 'ID_SHAPE':
      return 'The outgoing request contained an identifier in an unexpected form.';
    case 'VAULT_LEAK':
      return entity ? `A raw ${entity} value was found in the outgoing request.` : 'A raw value that AEGIS had sealed was found in the outgoing request.';
    case 'PATTERN':
      return entity ? `Something that looks like ${entity} was found in the outgoing request.` : 'Something that looks like a sensitive value was found in the outgoing request.';
    case 'CANARY':
      return 'A test canary value was found in the outgoing request.';
    default:
      return 'The outgoing request failed a privacy check.';
  }
}

export function GuardBlockCard({ rule, entity, count, onViewBlocked, onRunAgain, onDismiss }: GuardBlockCardProps) {
  return (
    <Card tone="danger" role="alert" class="a-guard">
      <p class="a-card__title a-card__title--icon">
        <CrossIcon aria-hidden="true" />
        Blocked before sending
      </p>
      <p class="a-card__body">{guardSentence(rule, entity)}</p>
      <p class="a-reason-code">
        Rule <code>{rule}</code>
        {entity && (
          <>
            {' · '}Entity <code>{entity}</code>
          </>
        )}
        {' · '}Found <code>{count}</code>
      </p>
      <p class="a-card__body a-text-sm">Nothing was sent to the server.</p>
      <div class="a-card__actions a-card__actions--wrap">
        <Button variant="secondary" onClick={onViewBlocked}>
          View blocked payload
        </Button>
        <Button variant="secondary" onClick={onRunAgain}>
          Run again
        </Button>
        <Button variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </Card>
  );
}
