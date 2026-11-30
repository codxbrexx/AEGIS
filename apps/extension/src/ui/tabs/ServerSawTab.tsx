// UI_DESIGN.md §7.9 — the proof: what the server received for any step, next to the live page.
// Top to bottom: step picker, one-line verdict, redactions by class, coverage, the sanitized image,
// the exact bytes, and the (collapsed) un-redact control.
//
// A blocked step shows its verdict and rule but NO bytes and NO image: that payload may contain the
// very value the guard caught, and the panel never renders a raw sensitive value (UI_DESIGN §15).

import type { PayloadEntry } from '../store';
import { ExactBytes } from '../proof/ExactBytes';
import { CoverageBar } from '../proof/CoverageBar';
import { ProofHeadline } from '../proof/ProofHeadline';
import { SanitizedImage } from '../proof/SanitizedImage';
import { StepPicker } from '../proof/StepPicker';
import { RedactionSummary } from '../RedactionSummary';
import { UnredactPanel } from '../UnredactPanel';

export interface ServerSawTabProps {
  entries: PayloadEntry[];
  /** The entry to show (already resolved from the selection). `null` = nothing sent yet. */
  entry: PayloadEntry | null;
  showRawPayload: boolean;
  unredacted: readonly string[];
  onSelectStep: (stepId: string | null) => void;
  onUnredact: (ref: string, reason: string) => void;
}

export function ServerSawTab({ entries, entry, showRawPayload, unredacted, onSelectStep, onUnredact }: ServerSawTabProps) {
  if (!entry) return <p class="a-empty">Nothing has been sent yet.</p>;
  const payload = entry.payload;

  return (
    <div class="a-proof">
      {entries.length > 1 && <StepPicker entries={entries} currentId={entry.stepId} onSelect={onSelectStep} />}
      <ProofHeadline entry={entry} />

      {entry.status === 'blocked' || !payload ? (
        <p class="a-empty">
          Rule {entry.blocked?.rule ?? 'unknown'}
          {entry.blocked?.entity ? ` · ${entry.blocked.entity}` : ''}. The exact bytes are not shown: this payload may contain the value that was caught.
        </p>
      ) : (
        <>
          <RedactionSummary redactions={payload.redactions} />
          <CoverageBar coverage={payload.coverage} />
          <SanitizedImage image={payload.image ?? null} redactions={payload.redactions} />
          {showRawPayload && <ExactBytes payload={payload} />}
          <UnredactPanel redactions={payload.redactions} unredacted={unredacted} onUnredact={onUnredact} />
        </>
      )}
    </div>
  );
}
