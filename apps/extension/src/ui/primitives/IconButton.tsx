// UI_DESIGN.md §4.4 — "every icon-only button has an aria-label." Making `label` a required prop
// (not optional) is the enforcement: there is no way to render an IconButton that forgets it.

import type { ComponentChildren, JSX } from 'preact';

export interface IconButtonProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'size' | 'icon'> {
  icon: ComponentChildren;
  label: string;
}

export function IconButton({ icon, label, class: classProp, className, ...rest }: IconButtonProps) {
  const cls = ['a-icon-btn', classProp, className].filter(Boolean).join(' ');
  return (
    <button type="button" class={cls} aria-label={label} title={label} {...rest}>
      {icon}
    </button>
  );
}
