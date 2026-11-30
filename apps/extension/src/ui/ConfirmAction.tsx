// UI_DESIGN §7.6 (U7, U.23) — the confirmation card. design.md §9.4: Allow once / Deny, no "always
// allow", 60 s timeout → deny.
//
//  - **Deny comes first and has focus when the card opens**, so a stray Enter never approves a risky
//    action. Esc = Deny, Alt+A = Allow once [A]. The keys work while focus is inside the card (it
//    starts there); they are not global, so Esc in another part of the panel cannot decide this.
//  - Everything shown arrives masked from the host (`host/actions/confirmation.ts`): the target's
//    sanitized name, the ref as a sealed chip, and a local masked preview. Nothing here touches a
//    real value.
//  - The countdown is hidden from screen readers (a number changing every second is noise); one
//    static sentence says what happens at the end.
//  - It decides exactly once: a timeout landing in the same tick as a click cannot answer twice.

import { useEffect, useRef, useState } from 'preact/hooks';
import { tokenizePlaceholders } from './format';
import { WarningIcon } from './icons';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';
import { SealedChip } from './primitives/SealedChip';
import { SealedText } from './primitives/SealedText';

export type ConfirmationReason =
  | 'submit_on_auth_or_payment_form'
  | 'banking_page'
  | 'rehydrate_critical'
  | 'rehydrate_confirm'
  | 'high_risk_verb'
  | 'navigate_other_origin'
  | 'download'
  | 'click_point'
  | 'model_hint';

export interface ConfirmationRequest {
  op: 'click' | 'type' | 'select' | 'scroll' | 'click_point';
  targetName?: string;
  reasons: ConfirmationReason[];
  values: { ref: string; entity: string; masked: string }[];
  outlined?: boolean;
}

export const CONFIRM_TIMEOUT_MS = 60_000;

export interface ConfirmActionProps {
  risk: 'low' | 'medium' | 'high';
  request?: ConfirmationRequest;
  description?: string;
  onDecide: (allowed: boolean) => void;
}

const REASON_TEXT: Record<ConfirmationReason, string> = {
  submit_on_auth_or_payment_form: 'Submits a login or payment form',
  banking_page: 'On a banking page',
  rehydrate_critical: 'Fills in a CRITICAL value',
  rehydrate_confirm: 'Fills in a value your policy protects',
  high_risk_verb: 'The target says send, delete, pay or similar',
  navigate_other_origin: 'May open another site',
  download: 'Starts a download',
  click_point: 'Clicks a point on the page, not a named element',
  model_hint: 'The model marked it as risky',
};

const RISK_TEXT = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' } as const;

/** "Click "Sign in"", "Type into "Aadhaar number"", "Click a point on the page". */
export function actionLine(request: Pick<ConfirmationRequest, 'op' | 'targetName'>): { verb: string; target: string | null } {
  const name = request.targetName?.trim() || null;
  switch (request.op) {
    case 'click':
      return { verb: name ? 'Click' : 'Click an element on the page', target: name };
    case 'type':
      return { verb: name ? 'Type into' : 'Type into a field on the page', target: name };
    case 'select':
      return { verb: name ? 'Choose an option in' : 'Choose an option on the page', target: name };
    case 'scroll':
      return { verb: name ? 'Scroll' : 'Scroll the page', target: name };
    case 'click_point':
      return { verb: 'Click a point on the page', target: null };
  }
}

function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function ValueChip({ placeholder }: { placeholder: string }) {
  const token = tokenizePlaceholders(placeholder)[0];
  return token?.kind === 'chip' ? <SealedChip entity={token.entity} index={token.index} /> : <code>{placeholder}</code>;
}

export function ConfirmAction({ risk, request, description, onDecide }: ConfirmActionProps) {
  const [msLeft, setMsLeft] = useState(CONFIRM_TIMEOUT_MS);
  // On the actions row: `Card` is a function component and does not pass a ref through.
  const actionsRef = useRef<HTMLDivElement>(null);
  const decided = useRef(false);
  const decide = (allowed: boolean) => {
    if (decided.current) return;
    decided.current = true;
    onDecide(allowed);
  };
  const decideRef = useRef(decide);
  decideRef.current = decide;

  useEffect(() => {
    actionsRef.current?.querySelector<HTMLButtonElement>('[data-deny]')?.focus();
  }, []);

  useEffect(() => {
    const start = Date.now();
    const interval = setInterval(() => {
      const remaining = Math.max(0, CONFIRM_TIMEOUT_MS - (Date.now() - start));
      setMsLeft(remaining);
      if (remaining === 0) {
        clearInterval(interval);
        decideRef.current(false);
      }
    }, 250);
    return () => clearInterval(interval);
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      decide(false);
    } else if (e.altKey && e.code === 'KeyA') {
      e.preventDefault();
      decide(true);
    }
  };

  const parsed = request ? actionLine(request) : null;
  const seconds = Math.ceil(msLeft / 1000);
  const reasons = request ? request.reasons.map((r) => REASON_TEXT[r]) : [];

  return (
    <Card tone="warn" role="alertdialog" aria-labelledby="a-confirm-title" aria-describedby="a-confirm-action" class="a-confirm" onKeyDown={onKeyDown}>
      <p class="a-card__title a-card__title--icon" id="a-confirm-title">
        <WarningIcon aria-hidden="true" />
        Confirm before AEGIS continues
      </p>
      <p class="a-confirm__risk">{[RISK_TEXT[risk], ...reasons].join(' · ')}</p>

      <p class="a-confirm__action" id="a-confirm-action">
        {parsed ? (
          <>
            {parsed.verb}
            {parsed.target && (
              <>
                {' '}“<SealedText text={parsed.target} />”
              </>
            )}
          </>
        ) : (
          <SealedText text={description ?? 'Confirm this action before continuing.'} />
        )}
      </p>

      {request && request.values.length > 0 && (
        <ul class="a-confirm__values" aria-label="Values it uses">
          {request.values.map((v) => (
            <li key={v.ref} class="a-confirm__value">
              <ValueChip placeholder={v.ref} />
              <span class="a-confirm__masked" aria-label={`${v.entity}, masked`}>
                {v.masked}
              </span>
            </li>
          ))}
        </ul>
      )}

      {request?.outlined && <p class="a-card__body a-text-sm">It is outlined on the page.</p>}

      <div class="a-card__actions" ref={actionsRef}>
        <Button variant="secondary" data-deny onClick={() => decide(false)}>
          Deny
        </Button>
        <Button variant="primary" onClick={() => decide(true)}>
          Allow once
        </Button>
        <span class="a-confirm__clock" aria-hidden="true">
          {formatClock(seconds)}
        </span>
      </div>
      <div class="a-confirm__timer" aria-hidden="true">
        <div class="a-confirm__timer-fill" style={{ width: `${(msLeft / CONFIRM_TIMEOUT_MS) * 100}%` }} />
      </div>
      <p class="a-sr-only">Denied automatically after 60 seconds. Escape denies; Alt+A allows once.</p>
      <p class="a-confirm__keys a-text-xs a-text-muted" aria-hidden="true">
        Esc denies · Alt+A allows once
      </p>
    </Card>
  );
}
