// UI_DESIGN.md §9 — the label + control + hint row used throughout Settings. Settings.tsx's own
// grouping/redesign is phase_ui_panel.md's U9; this primitive exists from U1 so its rendering has
// its own test, independent of when Settings.tsx adopts it.

import type { ComponentChildren } from 'preact';

export interface FieldProps {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ComponentChildren;
}

export function Field({ label, htmlFor, hint, children }: FieldProps) {
  return (
    <div class="a-field">
      <label class="a-field__label" htmlFor={htmlFor}>
        {label}
      </label>
      <div class="a-field__control">{children}</div>
      {hint && <div class="a-field__hint">{hint}</div>}
    </div>
  );
}
