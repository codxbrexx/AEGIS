// design.md §7.6/§7.4 (T-3.34) — shown when the guard blocks a step. Rule, entity and count are
// exactly what the ledger recorded (design.md's "counts, never values").
//
// phase_ui_panel.md U1: reskinned onto Card/Button; content and button order (Retry, then Stop)
// unchanged. The real guard count (replacing a caller-supplied `count`) and the plain-language
// sentence per rule are U6/U.20.

import { Card } from './primitives/Card';
import { Button } from './primitives/Button';

export interface GuardBlockCardProps {
  rule: string;
  entity?: string;
  count: number;
  onRetry: () => void;
  onStop: () => void;
}

export function GuardBlockCard({ rule, entity, count, onRetry, onStop }: GuardBlockCardProps) {
  return (
    <Card tone="danger" role="alert">
      <p class="a-card__title">
        Blocked — {rule}
        {entity ? `, entity ${entity}` : ''}
        {count > 1 ? `, count ${count}` : ''}
      </p>
      <p class="a-card__body a-text-sm a-text-muted">Nothing was sent. The step stopped.</p>
      <div class="a-card__actions">
        <Button variant="secondary" onClick={onRetry}>
          Retry
        </Button>
        <Button variant="danger" onClick={onStop}>
          Stop
        </Button>
      </div>
    </Card>
  );
}
