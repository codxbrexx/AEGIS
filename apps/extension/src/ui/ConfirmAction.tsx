// design.md §9.4 (T-3.31) — the confirmation card. 60s timeout → deny; no "always allow" in the
// first build. The on-page outline (closed shadow root, injected content-side) is a separate
// concern from this card — this component only renders the panel-side half.
//
// phase_ui_panel.md U1: reskinned onto the Card/Button primitives and design tokens; button order
// (Allow once, then Deny) and every behaviour are unchanged from the original — the Deny-first
// reorder (UI_DESIGN §7.6, UQ-2) is U7's job, together with masked values and the on-page outline.

import { useEffect, useState } from 'preact/hooks';
import { Card } from './primitives/Card';
import { Button } from './primitives/Button';
import { SealedText } from './primitives/SealedText';

const TIMEOUT_MS = 60_000;

export interface ConfirmActionProps {
  description: string;
  risk: 'low' | 'medium' | 'high';
  onDecide: (allowed: boolean) => void;
}

export function ConfirmAction({ description, risk, onDecide }: ConfirmActionProps) {
  const [secondsLeft, setSecondsLeft] = useState(TIMEOUT_MS / 1000);

  useEffect(() => {
    const start = Date.now();
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((TIMEOUT_MS - (Date.now() - start)) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        clearInterval(interval);
        onDecide(false);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [onDecide]);

  return (
    <Card tone="warn" role="alertdialog" aria-label={`Confirmation needed, ${risk} risk`}>
      <p class="a-card__title">Confirmation needed ({risk} risk)</p>
      <p class="a-card__body">
        <SealedText text={description} />
      </p>
      <div class="a-card__actions">
        <Button variant="primary" onClick={() => onDecide(true)}>
          Allow once
        </Button>
        <Button variant="secondary" onClick={() => onDecide(false)}>
          Deny
        </Button>
        <span class="a-card__timer">{secondsLeft}s</span>
      </div>
    </Card>
  );
}
