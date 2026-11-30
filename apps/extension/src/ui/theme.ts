// UI_DESIGN §9 / §14 (U9, U.28) — applies Theme and Projector mode to <html> so CSS tokens
// switch immediately without a reload. Pure DOM helper; settings persistence lives in
// `host/settings/store.ts`.

import type { ThemePref } from '../host/settings/store';

export function applyDisplaySettings(theme: ThemePref, projectorMode: boolean, root: HTMLElement | undefined = typeof document !== 'undefined' ? document.documentElement : undefined): void {
  if (!root) return;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);

  if (projectorMode) root.setAttribute('data-projector', '');
  else root.removeAttribute('data-projector');
}

