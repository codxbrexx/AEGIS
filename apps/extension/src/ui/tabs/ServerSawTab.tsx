// UI_DESIGN §7.9 — "what the server saw". U3 only moves today's three components under the tab;
// the headline, coverage bar, step picker and full-width image are U5.

import type { SanitizedContext } from '@aegis/protocol';
import { PayloadViewer } from '../PayloadViewer';
import { RedactionSummary } from '../RedactionSummary';
import { UnredactPanel } from '../UnredactPanel';

export interface ServerSawTabProps {
  payload: SanitizedContext | null;
  showRawPayload: boolean;
  onUnredact: (ref: string, reason: string) => void;
}

export function ServerSawTab({ payload, showRawPayload, onUnredact }: ServerSawTabProps) {
  if (!payload) return <p class="a-empty">Nothing has been sent yet.</p>;
  return (
    <>
      <RedactionSummary redactions={payload.redactions} coverage={payload.coverage} />
      <UnredactPanel redactions={payload.redactions} onUnredact={onUnredact} />
      {showRawPayload && <PayloadViewer payload={payload} />}
    </>
  );
}
