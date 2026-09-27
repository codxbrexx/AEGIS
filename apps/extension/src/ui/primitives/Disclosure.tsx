// UI_DESIGN.md §7.9e/§9 — the "Raw JSON ▸" / "Per-type redaction policy ▸" expand-collapse
// pattern, used wherever a section should stay collapsed by default. `aria-expanded` on the
// trigger is the whole accessibility contract here — no separate `role="region"` needed for a
// disclosure this simple (WAI-ARIA Disclosure pattern).

import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

export interface DisclosureProps {
  summary: ComponentChildren;
  children: ComponentChildren;
  defaultOpen?: boolean;
}

export function Disclosure({ summary, children, defaultOpen = false }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div class="a-disclosure">
      <button type="button" class="a-disclosure__trigger" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {summary}
      </button>
      {open && <div class="a-disclosure__body">{children}</div>}
    </div>
  );
}
