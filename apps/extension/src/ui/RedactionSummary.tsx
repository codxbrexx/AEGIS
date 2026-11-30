// UI_DESIGN.md §7.9b — what was redacted in the step being shown: counts per entity, grouped by
// sensitivity class (CRITICAL first), plus an expandable breakdown by detection channel.
//
// Colour is never the only signal: each group carries its class NAME next to a filled dot
// (CRITICAL, HIGH) or a ring (MEDIUM, LOW), UI_DESIGN §7.3.

import type { SanitizedContext } from '@aegis/protocol';
import type { ProtectedField } from '../host/session';
import { channelOf, SENSITIVITY_ORDER } from './format';
import { Chip, type ChipTone } from './primitives/Chip';
import { Disclosure } from './primitives/Disclosure';

export const SENT_AS: Record<ProtectedField['sent'], string> = {
  empty: 'empty, masked in image',
  placeholder: 'sent as placeholder',
  presence: 'value never read',
  text: 'SENT AS TEXT, masked in image',
};

export interface RedactionSummaryProps {
  redactions: SanitizedContext['redactions'];
  coverage?: SanitizedContext['coverage'];
  protectedFields?: readonly ProtectedField[];
}

const TONE: Record<string, ChipTone> = { CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };
const FILLED = new Set(['CRITICAL', 'HIGH']);

function groupByClass(redactions: SanitizedContext['redactions']): { cls: string; entities: [string, number][] }[] {
  const byClass = new Map<string, Map<string, number>>();
  for (const r of redactions) {
    const entities = byClass.get(r.class) ?? new Map<string, number>();
    entities.set(r.entity, (entities.get(r.entity) ?? 0) + 1);
    byClass.set(r.class, entities);
  }
  const rank = (cls: string) => {
    const i = (SENSITIVITY_ORDER as readonly string[]).indexOf(cls);
    return i < 0 ? SENSITIVITY_ORDER.length : i;
  };
  return [...byClass.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([cls, entities]) => ({ cls, entities: [...entities.entries()].sort(([a], [b]) => a.localeCompare(b)) }));
}

function channelCounts(redactions: SanitizedContext['redactions']): [string, number][] {
  const counts = new Map<string, number>();
  for (const r of redactions) for (const source of r.sources) counts.set(channelOf(source), (counts.get(channelOf(source)) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function RedactionSummary({ redactions }: RedactionSummaryProps) {
  if (redactions.length === 0) return <p class="a-summary__none">Nothing was redacted in this step.</p>;
  const channels = channelCounts(redactions);

  return (
    <div class="a-summary">
      {groupByClass(redactions).map(({ cls, entities }) => (
        <div key={cls} class="a-summary__group">
          <span class={`a-summary__class a-summary__class--${(TONE[cls] ?? 'low')}`}>
            <span class={`a-marker ${FILLED.has(cls) ? 'a-marker--filled' : 'a-marker--ring'}`} aria-hidden="true" />
            {cls}
          </span>
          <span class="a-summary__chips">
            {entities.map(([entity, n]) => (
              <Chip key={entity} tone={TONE[cls] ?? 'low'}>
                {entity} <strong>{n}</strong>
              </Chip>
            ))}
          </span>
        </div>
      ))}
      {channels.length > 0 && (
        <Disclosure summary="Detection channels">
          <p class="a-text-muted a-text-xs">A region found by more than one channel is counted in each.</p>
          <ul class="a-summary__channels">
            {channels.map(([channel, n]) => (
              <li key={channel}>
                <span class="mono">{channel}</span> {n}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}
