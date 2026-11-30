// Shown while a step is paused because Chrome refused the screenshot for lack of the activeTab
// grant (host/capture/grant-gate.ts). Redesigned: clean, compact security alert card.

import type { GrantExplanation } from '../shared/invocation';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export interface GrantRequestProps {
  explanation: GrantExplanation;
  onAllowAllSites: () => void;
  onStop: () => void;
}

function why(explanation: GrantExplanation): string {
  switch (explanation.kind) {
    case 'lost-on-navigation':
      return `AEGIS was invoked on ${explanation.grantedOrigin}, but this tab has since moved to ${explanation.currentOrigin}. Chrome withdraws screenshot access whenever a tab moves to a different site.`;
    case 'invoked':
      return `AEGIS was invoked on this tab, but Chrome still refused the screenshot (for example after the extension was reloaded).`;
    case 'never-invoked':
      return 'AEGIS has not been invoked on this tab, and Chrome only allows screenshots of a tab after you click the AEGIS toolbar icon on it.';
  }
}

export function GrantRequest({ explanation, onAllowAllSites, onStop }: GrantRequestProps) {
  return (
    <Card tone="warn" role="alertdialog" data-testid="grant-request" aria-label="Screenshot access needed">
      <p class="a-card__title">Screenshot access needed</p>
      <p class="a-card__body a-text-sm">{why(explanation)}</p>
      <p class="a-card__body a-text-xs a-text-muted">
        With the task’s tab in front, click the <strong>AEGIS icon in Chrome’s toolbar</strong>, or allow AEGIS on all sites below. The task continues automatically. Nothing has been sent for this step yet.
      </p>
      <div class="a-card__actions a-card__actions--wrap">
        <Button variant="primary" onClick={onAllowAllSites}>
          Allow AEGIS on all sites
        </Button>
        <Button variant="secondary" onClick={onStop}>
          Stop
        </Button>
      </div>
    </Card>
  );
}
