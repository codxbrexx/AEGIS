// UI_DESIGN.md §4.1/§7.6/§7.7 — the one card shell for every status-zone card. `tone` picks the
// border/background from the token system; `role`, `aria-label` etc. pass through unchanged so a
// caller can still render `role="alertdialog"` (ConfirmAction) or `role="alert"` (GuardBlockCard).

import type { ComponentChildren, JSX } from 'preact';

export type CardTone = 'default' | 'warn' | 'danger';

export interface CardProps extends JSX.HTMLAttributes<HTMLDivElement> {
  tone?: CardTone;
  children: ComponentChildren;
}

export function Card({ tone = 'default', class: classProp, className, children, ...rest }: CardProps) {
  const cls = ['a-card', tone !== 'default' ? `a-card--${tone}` : '', classProp, className].filter(Boolean).join(' ');
  return (
    <div class={cls} {...rest}>
      {children}
    </div>
  );
}
