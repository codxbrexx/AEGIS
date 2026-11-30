// UI_DESIGN.md §7.9a — the one-line verdict for the step being shown. Every wording here is a claim
// about what left the device, so each is tied to what the panel can actually know:
//
//  - "0 raw values sent" is only said for a payload that PASSED the guard (`sending` / `sent`),
//    and not when the user had un-redacted a value: such a payload may deliberately carry it in
//    clear (FR-36), and saying "0 raw values" would be false. The panel never sees vault values, so
//    it cannot tell whether THIS payload actually contains the value (a delta step does not
//    re-send unchanged nodes); it therefore says "may be in clear", never "was sent in clear";
//  - `unsent` is DR-2's "prepared, not sent: server unreachable";
//  - `unconfirmed` admits the panel cannot tell whether an interrupted request arrived;
//  - `blocked` never shows bytes (see `PayloadEntry.payload`).

import type { PayloadEntry } from '../store';
import { ShieldIcon, WarningIcon, CrossIcon, ClockIcon } from '../icons';

export function ProofHeadline({ entry }: { entry: PayloadEntry }) {
  const redacted = entry.payload?.redactions.length ?? 0;

  if (entry.status === 'blocked') {
    return (
      <div class="a-proof-band a-proof-band--danger" data-status="blocked">
        <CrossIcon />
        <span>Blocked. This was NOT sent.</span>
      </div>
    );
  }

  if (entry.status === 'unsent') {
    return (
      <p class="a-proof-headline a-proof-headline--muted" data-status="unsent">
        <ClockIcon /> Prepared, not sent: server unreachable
      </p>
    );
  }

  if (entry.status === 'unconfirmed') {
    return (
      <p class="a-proof-headline a-proof-headline--muted" data-status="unconfirmed">
        <ClockIcon /> {redacted} redacted · not confirmed sent (the task was stopped while sending)
      </p>
    );
  }

  const inClear = entry.unredactedRefs.length;
  const progress = entry.status === 'sending' ? <span class="a-proof-headline__state">Sending…</span> : null;

  if (inClear > 0) {
    return (
      <p class="a-proof-headline a-proof-headline--warn" data-status={entry.status}>
        <WarningIcon /> {redacted} redacted · you un-redacted {inClear} value{inClear === 1 ? '' : 's'}: {inClear === 1 ? 'it' : 'they'} may be in clear in this payload {progress}
      </p>
    );
  }

  return (
    <p class="a-proof-headline a-proof-headline--ok" data-status={entry.status}>
      <ShieldIcon /> {redacted} redacted · 0 raw values sent {progress}
    </p>
  );
}
