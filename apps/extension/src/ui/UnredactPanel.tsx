// design.md §7.1 step 9 / FR-36 (T-6.12) — the one UI surface for the session's own
// user-un-redact action. Lists every distinct resolvable ref from the current step's own
// `redactions[]` (a bare, non-resolvable `⟪ENTITY⟫` has no ref to un-redact at all) with a reason
// field, since `Session.unredact` records that reason to the ledger — a reason is asked for here,
// not defaulted, so the audit trail says something a reviewer can actually use.
//
// phase_ui_panel.md U1: classes instead of inline styles. The collapsed-by-default section and
// the inline confirm step before sending (UI_DESIGN §7.9f, "the one user action that increases
// egress") are U5.

import { useState } from 'preact/hooks';
import type { SanitizedContext } from '@aegis/protocol';
import { Button } from './primitives/Button';

export interface UnredactPanelProps {
  redactions: SanitizedContext['redactions'];
  onUnredact(ref: string, reason: string): void;
}

const REF_RE = /^⟪[A-Z_]+#\d+⟫$/;

function distinctResolvableRefs(redactions: SanitizedContext['redactions']): { ref: string; entity: string }[] {
  const seen = new Map<string, string>();
  for (const r of redactions) {
    if (r.ref && REF_RE.test(r.ref) && !seen.has(r.ref)) seen.set(r.ref, r.entity);
  }
  return [...seen.entries()].map(([ref, entity]) => ({ ref, entity }));
}

export function UnredactPanel({ redactions, onUnredact }: UnredactPanelProps) {
  const refs = distinctResolvableRefs(redactions);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Set<string>>(new Set());

  if (refs.length === 0) return null;

  return (
    <div class="a-unredact">
      <div class="a-unredact__title">Un-redact a region for this session</div>
      {refs.map(({ ref, entity }) => (
        <div key={ref} class="a-unredact__row">
          <span class="a-unredact__label">
            {entity} {ref}
          </span>
          {done.has(ref) ? (
            <span class="a-unredact__done">un-redacted</span>
          ) : (
            <>
              <input
                type="text"
                placeholder="reason"
                value={reasons[ref] ?? ''}
                onInput={(e) => setReasons((prev) => ({ ...prev, [ref]: (e.target as HTMLInputElement).value }))}
                class="a-input"
              />
              <Button
                variant="secondary"
                disabled={!(reasons[ref] ?? '').trim()}
                onClick={() => {
                  onUnredact(ref, (reasons[ref] ?? '').trim());
                  setDone((prev) => new Set(prev).add(ref));
                }}
              >
                Un-redact
              </Button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
