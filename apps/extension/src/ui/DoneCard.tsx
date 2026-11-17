// UI_DESIGN §6.8 — the zero-egress message in one card: how many steps, how long, and every value
// that stayed on this device, as sealed chips. The refs come from the ledger (placeholders only);
// the vault is already cleared and this card never offers to show a real value.
//
// Honesty rule (same as U5's proof headline): a ref the user un-redacted did not necessarily stay on
// the device. It is listed apart, as plain text rather than a sealed chip, whose tooltip says the
// server never saw the value.

import { CheckIcon, DownloadIcon } from './icons';
import { formatDuration, tokenizePlaceholders } from './format';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';
import { SealedChip } from './primitives/SealedChip';

export interface DoneCardProps {
  steps: number;
  durationMs: number | null;
  kept: readonly string[];
  unredacted: readonly string[];
  onExportLedger: () => void;
  onNewTask: () => void;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function RefChip({ placeholder }: { placeholder: string }) {
  const token = tokenizePlaceholders(placeholder)[0];
  return token?.kind === 'chip' ? <SealedChip entity={token.entity} index={token.index} /> : <code>{placeholder}</code>;
}

export function DoneCard({ steps, durationMs, kept, unredacted, onExportLedger, onNewTask }: DoneCardProps) {
  const headline = ['Task done', plural(steps, 'step', 'steps'), durationMs !== null ? formatDuration(durationMs) : null].filter(Boolean).join(' · ');
  return (
    <Card role="status" class="a-done">
      <p class="a-card__title a-card__title--icon a-text-ok">
        <CheckIcon aria-hidden="true" />
        {headline}
      </p>

      {kept.length > 0 ? (
        <>
          <p class="a-card__body">{plural(kept.length, 'value stayed on this device:', 'values stayed on this device:')}</p>
          <ul class="a-done__refs" aria-label="Values that stayed on this device">
            {kept.map((ref) => (
              <li key={ref}>
                <RefChip placeholder={ref} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        unredacted.length === 0 && <p class="a-card__body a-text-muted">No values were sealed during this task.</p>
      )}

      {unredacted.length > 0 && (
        <p class="a-card__body a-text-sm a-text-warn">
          You un-redacted {unredacted.map((ref, i) => (
            <span key={ref}>
              {i > 0 ? ', ' : ''}
              <code>{ref}</code>
            </span>
          ))}
          : {unredacted.length === 1 ? 'it' : 'they'} may have been sent in clear, and the ledger holds {unredacted.length === 1 ? 'it' : 'them'} as sent.
        </p>
      )}

      <div class="a-card__actions">
        <Button variant="secondary" onClick={onExportLedger}>
          <DownloadIcon aria-hidden="true" />
          Export ledger
        </Button>
        <Button variant="primary" onClick={onNewTask}>
          New task
        </Button>
      </div>
    </Card>
  );
}
