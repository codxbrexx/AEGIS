// UI_DESIGN §6.2 — the site needs host permission. The button's handler must call the browser's
// permission request synchronously (Firefox only shows the prompt from inside a user-input
// handler), so `onGrant` is called directly from the click and the caller requests first, before
// any `await` (see `requestHostPermission` in host/platform/capabilities.ts).
//
// Shows the host only: no scheme, no path, no query (URLs can carry sensitive query strings).

import { LockIcon } from './icons';
import { Button } from './primitives/Button';
import { Card } from './primitives/Card';

export interface PermissionCardProps {
  origin: string;
  refused: boolean;
  onGrant: () => void;
  onCancel: () => void;
}

/** `https://example.gov.in:8443` → `example.gov.in:8443`. Anything unparsable is shown with only
 * its scheme removed; it never gains a path, because an origin has none. */
export function hostOf(origin: string): string {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  }
}

export function PermissionCard({ origin, refused, onGrant, onCancel }: PermissionCardProps) {
  return (
    <Card role="region" aria-labelledby="a-permission-title" class="a-permission">
      <p class="a-card__title a-card__title--icon" id="a-permission-title">
        <LockIcon aria-hidden="true" />
        AEGIS needs access to this site
      </p>
      <p class="a-permission__host">{hostOf(origin)}</p>
      <p class="a-card__body a-text-sm">AEGIS reads this page only on your device. Access is asked once per site.</p>
      {refused && (
        <p class="a-text-sm a-text-danger" role="alert">
          Access not granted. AEGIS can't run on this site.
        </p>
      )}
      <div class="a-card__actions">
        <Button variant="primary" onClick={onGrant}>
          Grant access to this site
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
