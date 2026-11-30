// design.md §7.1 step 9 / FR-36 — the one UI surface for the user's own un-redact action, and the
// only user action that INCREASES what leaves the device. So it is collapsed by default, needs a
// reason (the ledger records it, so the audit trail says something a reviewer can use), and asks
// once more before doing it (UI_DESIGN §7.9f).
//
// What it records is held in the panel model (`unredacted`), not here, so switching tabs does not
// make an already un-redacted value look un-redacted-able again.

import { useState } from 'preact/hooks';
import type { SanitizedContext } from '@aegis/protocol';
import { Button } from './primitives/Button';
import { Disclosure } from './primitives/Disclosure';
import { SealedText } from './primitives/SealedText';

export interface UnredactPanelProps {
  redactions: SanitizedContext['redactions'];
  /** Refs already un-redacted this session. */
  unredacted?: readonly string[];
  onUnredact(ref: string, reason: string): void;
}

const REF_RE = /^⟪[A-Z_]+#\d+⟫$/;

function distinctResolvableRefs(redactions: SanitizedContext['redactions']): string[] {
  const seen = new Set<string>();
  for (const r of redactions) if (r.ref && REF_RE.test(r.ref)) seen.add(r.ref);
  return [...seen];
}

export function UnredactPanel({ redactions, unredacted = [], onUnredact }: UnredactPanelProps) {
  const refs = distinctResolvableRefs(redactions);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);

  if (refs.length === 0) return null;

  return (
    <Disclosure summary="Un-redact a value for this session">
      <ul class="a-unredact">
        {refs.map((ref) => {
          const done = unredacted.includes(ref);
          const reason = (reasons[ref] ?? '').trim();
          return (
            <li key={ref} class="a-unredact__row" data-ref={ref}>
              <span class={`a-unredact__label${done ? ' a-unredact__label--done' : ''}`}>
                <SealedText text={ref} />
              </span>
              {done ? (
                <span class="a-unredact__done">Un-redacted: sent in clear wherever it appears from the next step</span>
              ) : confirming === ref ? (
                <div class="a-unredact__confirm" role="group" aria-label="Confirm un-redact">
                  <p class="a-unredact__warn">From the next step, the real value will be sent to the server wherever it appears. Continue?</p>
                  <div class="a-card__actions">
                    <Button variant="secondary" onClick={() => setConfirming(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        onUnredact(ref, reason);
                        setConfirming(null);
                      }}
                    >
                      Un-redact and send
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    class="a-input"
                    placeholder="reason"
                    aria-label={`Reason for un-redacting ${ref}`}
                    value={reasons[ref] ?? ''}
                    onInput={(e) => setReasons((prev) => ({ ...prev, [ref]: (e.target as HTMLInputElement).value }))}
                  />
                  <Button variant="secondary" disabled={!reason} onClick={() => setConfirming(ref)}>
                    Un-redact
                  </Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
