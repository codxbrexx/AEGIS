// UI_DESIGN.md §7.9 — "‹ Step 3 of 6 ›": lets a judge inspect any earlier step's payload, not just
// the latest. Stepping onto the last entry goes back to "follow the latest", so new steps keep
// appearing without the user having to chase them.

import { ChevronIcon } from '../icons';
import { IconButton } from '../primitives/IconButton';
import type { PayloadEntry } from '../store';

export interface StepPickerProps {
  entries: PayloadEntry[];
  /** The entry currently shown. */
  currentId: string;
  /** `null` = follow the latest. */
  onSelect: (stepId: string | null) => void;
}

/** `s-3` → 3. Falls back to the list position when an id is not in that shape. */
function stepNumber(stepId: string, fallback: number): number {
  const n = Number(/^s-(\d+)$/.exec(stepId)?.[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function StepPicker({ entries, currentId, onSelect }: StepPickerProps) {
  const index = Math.max(0, entries.findIndex((e) => e.stepId === currentId));
  const last = entries.length - 1;
  const total = Math.max(...entries.map((e, i) => stepNumber(e.stepId, i + 1)));
  const go = (to: number) => onSelect(to >= last ? null : entries[to]!.stepId);

  return (
    <div class="a-picker" role="group" aria-label="Choose which step to inspect">
      <IconButton class="a-picker__prev" label="Previous step" icon={<ChevronIcon pointing="left" />} disabled={index <= 0} onClick={() => go(index - 1)} />
      <span class="a-picker__label" aria-live="polite">
        Step {stepNumber(entries[index]!.stepId, index + 1)} of {total}
      </span>
      <IconButton class="a-picker__next" label="Next step" icon={<ChevronIcon pointing="right" />} disabled={index >= last} onClick={() => go(index + 1)} />
    </div>
  );
}
