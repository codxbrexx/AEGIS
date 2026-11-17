// design.md §7.6 steps 3-4 — the two independent sweeps that give the guard its value. Step 3
// catches a substitution bug (a value the vault knows about but a *different* occurrence of it
// slipped through unsubstituted). Step 4 catches a detection bug (a value no channel ever found,
// so it never reached the vault at all). "Independent" means: different inputs (final serialized
// bytes, not DOM/candidates) at a different time (after substitution) — see design.md §7.2.

import { ALL_RECOGNIZERS, normalizeForMatching, type EntityType } from '@aegis/recognizers';
import type { Policy, Sensitivity } from '@aegis/policy';
import { entityClass } from '@aegis/policy';
import type { Vault } from '../vault';
import { normalizedContains } from './normalize-contains';

export interface GuardBlock {
  rule: 'VAULT_LEAK' | 'PATTERN' | 'SCHEMA' | 'ID_SHAPE';
  entity?: EntityType;
  /** How many offending values the sweep found (phase_ui_panel.md §5.3). A count, never a value. */
  count: number;
}

const CLASS_ORDER: Sensitivity[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** Step 3: every value the vault knows about, searched for in the outgoing bytes. The sweep checks
 * every value rather than stopping at the first so the block can say how many leaked. */
export function vaultLeakSweep(vault: Vault, bytes: string): GuardBlock | null {
  let count = 0;
  for (const normalized of vault.normalizedValues()) {
    if (normalizedContains(bytes, normalized)) count += 1;
  }
  return count > 0 ? { rule: 'VAULT_LEAK', count } : null;
}

/** Step 4: recognizers where class ≥ HIGH run again, over the final payload's strings —
 * independently of whatever detected (or failed to detect) them the first time. */
/** `entity` is the first recognizer that matched (recognizer order); `count` is every valid match
 * across all of them. */
export function patternResweep(policy: Policy, bytes: string): GuardBlock | null {
  const highOrAbove = new Set(['HIGH', 'CRITICAL']);
  const normalized = normalizeForMatching(bytes);
  let first: EntityType | undefined;
  let count = 0;
  for (const recognizer of ALL_RECOGNIZERS) {
    if (!highOrAbove.has(entityClass(policy, recognizer.entity))) continue;
    for (const match of recognizer.find(normalized)) {
      if (!match.valid) continue;
      first ??= recognizer.entity;
      count += 1;
    }
  }
  return first ? { rule: 'PATTERN', entity: first, count } : null;
}

export function classAtLeast(a: Sensitivity, b: Sensitivity): boolean {
  return CLASS_ORDER.indexOf(a) >= CLASS_ORDER.indexOf(b);
}
