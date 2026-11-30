// UI_DESIGN.md §4.1 — the generic chip. `tone` maps to a redaction entry's `class` field
// (CRITICAL/HIGH/MEDIUM/LOW, see docs/design.md's sensitivity enum) so a caller can colour a chip
// by sensitivity without re-deriving the mapping; `neutral` is the plain, colour-free default.

import type { ComponentChildren } from 'preact';

export type ChipTone = 'neutral' | 'critical' | 'high' | 'medium' | 'low';

export interface ChipProps {
  tone?: ChipTone;
  children: ComponentChildren;
}

export function Chip({ tone = 'neutral', children }: ChipProps) {
  return <span class={`a-chip a-chip--${tone}`}>{children}</span>;
}
