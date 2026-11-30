// UI_DESIGN.md §7.1 — the small rounded badge for a fixed vocabulary of states: the vision
// backend (WebGPU / WASM / Not loaded), the gateway mode. Distinct from `Chip`, which is for
// per-entity/per-placeholder tags, not single fixed-vocabulary status words.

import type { ComponentChildren } from 'preact';

export type PillTone = 'ok' | 'warn' | 'danger' | 'muted';

export interface PillProps {
  tone?: PillTone;
  children: ComponentChildren;
}

export function Pill({ tone = 'muted', children }: PillProps) {
  return <span class={`a-pill a-pill--${tone}`}>{children}</span>;
}
