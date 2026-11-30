// UI_DESIGN.md §4.5/§9 — a plain tooltip. No floating-UI dependency (project convention: no new
// runtime dependency without cause, phase_ui_panel.md §3 C-9) — the native `title` attribute is
// enough for the short, non-interactive hint text this project needs (a chip's explanation, a
// setting's hint), and it comes with its own keyboard/touch behaviour for free.

import type { ComponentChildren } from 'preact';

export interface TooltipProps {
  text: string;
  children: ComponentChildren;
}

export function Tooltip({ text, children }: TooltipProps) {
  return (
    <span class="a-tooltip" title={text}>
      {children}
    </span>
  );
}
