// UI_DESIGN §7.5 — "the active tab is remembered in sessionStorage (a per-panel convenience, never
// task data)". Reads and writes are wrapped: storage can be unavailable or throw (private windows,
// blocked site data), and the panel must render correctly without it.

import { TAB_IDS, type TabId } from './store';

const KEY = 'aegis.activeTab';

export function loadStoredTab(storage: Pick<Storage, 'getItem'> | undefined = safeSessionStorage()): TabId | undefined {
  try {
    const value = storage?.getItem(KEY);
    return TAB_IDS.find((id) => id === value);
  } catch {
    return undefined;
  }
}

export function storeTab(tab: TabId, storage: Pick<Storage, 'setItem'> | undefined = safeSessionStorage()): void {
  try {
    storage?.setItem(KEY, tab);
  } catch {
    // Not remembering a tab is fine.
  }
}

function safeSessionStorage(): Storage | undefined {
  try {
    return globalThis.sessionStorage;
  } catch {
    return undefined;
  }
}
