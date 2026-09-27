// phase_2_spine.md §7 (T-2.27) — one card per step, per-stage timings summing to the step total
// (design.md's milestone demo script: "Step 1 — observe 7 ms · sanitize 1 ms · guard 0 ms ·
// server 640 ms · validate 2 ms · act 9 ms").
//
// phase_ui_panel.md U1: classes instead of inline styles, and `STAGE_ORDER`/`stepTotal` now come
// from `stages.ts` (previously duplicated verbatim in this file and MetricsBar.tsx). Always
// showing this in the Timeline tab regardless of the Debug overlay setting is U3.

import type { StepRecord } from '../host/session';
import { STAGE_ORDER, stepTotal } from './stages';

export interface StepTimelineProps {
  steps: StepRecord[];
}

export function StepTimeline({ steps }: StepTimelineProps) {
  if (steps.length === 0) {
    return <p class="a-text-muted">No steps yet.</p>;
  }
  return (
    <ol class="a-timeline">
      {steps.map((step) => (
        <li key={step.stepId} class="a-timeline__item">
          <div class="a-timeline__title">
            Step {step.stepIndex} — {step.outcome} ({stepTotal(step).toFixed(0)} ms)
          </div>
          <div class="a-timeline__stages">{STAGE_ORDER.map((stage) => `${stage} ${step.stageTimings[stage].toFixed(0)}ms`).join(' · ')}</div>
          <div class="a-timeline__actions">{step.actionsPlanned} action(s) planned</div>
        </li>
      ))}
    </ol>
  );
}
