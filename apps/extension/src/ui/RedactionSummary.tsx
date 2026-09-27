// design.md §12.1/§13.1 (T-3.33) — redaction counts by entity and channel, plus the coverage
// triple, for the step whose payload is shown.
//
// phase_ui_panel.md U1: classes instead of inline styles, `formatPercent` instead of a hand-rolled
// Math.round. Sensitivity-ordered chips and the channel breakdown disclosure are U5/§7.9b.

import type { SanitizedContext } from '@aegis/protocol';
import { formatPercent } from './format';

export interface RedactionSummaryProps {
  redactions: SanitizedContext['redactions'];
  coverage: SanitizedContext['coverage'];
}

function countByEntity(redactions: SanitizedContext['redactions']): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of redactions) counts[r.entity] = (counts[r.entity] ?? 0) + 1;
  return counts;
}

export function RedactionSummary({ redactions, coverage }: RedactionSummaryProps) {
  const byEntity = countByEntity(redactions);
  const entries = Object.entries(byEntity);

  return (
    <div class="a-summary">
      <p class="a-summary__line">Redactions: {entries.length === 0 ? '0' : entries.map(([e, n]) => `${e} ${n}`).join(' · ')}</p>
      <p class="a-summary__coverage">
        Coverage — cleared {formatPercent(coverage.cleared)} · redacted {formatPercent(coverage.redacted)} · unanalysed{' '}
        {formatPercent(coverage.unanalysed)}
      </p>
    </div>
  );
}
