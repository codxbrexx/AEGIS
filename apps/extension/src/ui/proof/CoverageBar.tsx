// UI_DESIGN.md §7.9c — cleared / redacted / unanalysed as one bar with a text legend in whole
// percents that sum to 100. "Unanalysed" is the honesty signal: regions the model was told it
// cannot see. Shown even at 0% so its absence is visible as a fact, not as a missing row.

import { wholePercents } from '../format';
import { StackedBar } from '../primitives/StackedBar';

export function CoverageBar({ coverage }: { coverage: { cleared: number; redacted: number; unanalysed: number } }) {
  const pct = wholePercents(coverage);
  if (!pct) return <p class="a-empty">Coverage not available for this step.</p>;
  const [cleared, redacted, unanalysed] = pct;
  return (
    <div class="a-coverage">
      <StackedBar
        label={`Coverage: ${cleared} percent cleared, ${redacted} percent redacted, ${unanalysed} percent unanalysed`}
        segments={[
          { key: 'cleared', value: cleared, tone: 'ok' },
          { key: 'redacted', value: redacted, tone: 'sealed' },
          { key: 'unanalysed', value: unanalysed, tone: 'hatch' },
        ]}
      />
      <ul class="a-legend">
        <li>
          <span class="a-legend__swatch a-legend__swatch--ok" aria-hidden="true" /> Cleared {cleared}%
        </li>
        <li>
          <span class="a-legend__swatch a-legend__swatch--sealed" aria-hidden="true" /> Redacted {redacted}%
        </li>
        <li>
          <span class="a-legend__swatch a-legend__swatch--hatch" aria-hidden="true" /> Unanalysed {unanalysed}%
        </li>
      </ul>
    </div>
  );
}
