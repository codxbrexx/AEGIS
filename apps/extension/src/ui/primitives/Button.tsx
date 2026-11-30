// UI_DESIGN.md §7.13 — the one button element every card and bar uses, so a style change happens
// in one file (style.css's `.a-btn*` classes) instead of N inline style objects. A thin wrapper
// around a real `<button>`: every prop (onClick, disabled, aria-label, type…) passes straight
// through, so it is a drop-in replacement wherever a plain `<button>` used to sit — existing tests
// that do `el.querySelectorAll('button')` keep working unchanged (UI_DESIGN §17 / phase_ui_panel.md
// U.4's "zero inline style, all existing ui.spec.tsx tests pass unchanged").

import type { ComponentChildren, JSX } from 'preact';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface ButtonProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'size'> {
  variant?: ButtonVariant;
  children: ComponentChildren;
}

export function Button({ variant = 'secondary', class: classProp, className, children, ...rest }: ButtonProps) {
  const cls = ['a-btn', `a-btn--${variant}`, classProp, className].filter(Boolean).join(' ');
  return (
    <button type="button" class={cls} {...rest}>
      {children}
    </button>
  );
}
