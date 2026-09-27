// UI_DESIGN.md §4.1/§7.1 — the header's "● Server ok" indicator, and any other place a
// tone-plus-label status needs to show. Colour is never the only signal (UI_DESIGN §13): the label
// is always rendered as text alongside the dot, never omitted by a caller.

import type { ComponentChildren } from 'preact';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'muted';

export interface StatusDotProps {
  tone: StatusTone;
  children?: ComponentChildren;
}

export function StatusDot({ tone, children }: StatusDotProps) {
  return (
    <span class="a-status">
      <span class={`a-status__dot a-status__dot--${tone}`} aria-hidden="true" />
      {children !== undefined && <span class="a-status__label">{children}</span>}
    </span>
  );
}
