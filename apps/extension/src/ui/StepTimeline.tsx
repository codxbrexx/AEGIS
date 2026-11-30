// UI_DESIGN §7.11 — StepTimeline: newest step first, proportional stage latency bar,
// expandable stage timings, and one-click jump to "Server saw" for that step.

import { useState } from 'preact/hooks';
import type { StepRecord } from '../host/session';
import { formatDuration } from './format';
import { ChevronIcon } from './icons';
import { Button } from './primitives/Button';
import { STAGE_ORDER, stepTotal } from './stages';

export interface StepTimelineProps {
  steps: StepRecord[];
  onInspectStep?: (stepId: string) => void;
}

const OUTCOME_CLASS: Record<StepRecord['outcome'], string> = {
  acted: 'ok',
  done: 'ok',
  stopped: 'warn',
  blocked: 'danger',
  validation_failed: 'warn',
};

export function StepTimeline({ steps, onInspectStep }: StepTimelineProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  if (steps.length === 0) {
    return <p class="a-empty">No steps yet.</p>;
  }

  const ordered = [...steps].reverse();
  const latestId = ordered[0]?.stepId;

  function isExpanded(stepId: string): boolean {
    if (stepId in expandedIds) return expandedIds[stepId]!;
    return stepId === latestId;
  }

  function toggle(stepId: string): void {
    setExpandedIds((prev) => ({ ...prev, [stepId]: !isExpanded(stepId) }));
  }

  return (
    <ol class="a-timeline">
      {ordered.map((step) => {
        const total = stepTotal(step);
        const open = isExpanded(step.stepId);
        const safeTotal = total > 0 ? total : 1;
        const localMs =
          step.stageTimings.observe +
          step.stageTimings.perceive +
          step.stageTimings.sanitize +
          step.stageTimings.guard +
          step.stageTimings.validate +
          step.stageTimings.act;
        const serverMs = step.stageTimings.server;

        return (
          <li key={step.stepId} class="a-timeline__item">
            <button
              type="button"
              class="a-timeline__head"
              aria-expanded={open}
              onClick={() => toggle(step.stepId)}
            >
              <span class="a-timeline__title">
                Step {step.stepIndex} — <span class={`a-text-${OUTCOME_CLASS[step.outcome]}`}>{step.outcome}</span> ({formatDuration(total)})
              </span>
              <span class="a-timeline__meta">
                {step.actionsPlanned} {step.actionsPlanned === 1 ? 'action' : 'actions'}
                <ChevronIcon size={14} pointing={open ? 'up' : 'down'} />
              </span>
            </button>

            <div class="a-timeline__bar" title={`Local ${formatDuration(localMs)} · Server ${formatDuration(serverMs)}`}>
              {localMs > 0 && <span class="a-timeline__seg a-timeline__seg--local" style={{ flexGrow: localMs / safeTotal }} />}
              {serverMs > 0 && <span class="a-timeline__seg a-timeline__seg--server" style={{ flexGrow: serverMs / safeTotal }} />}
            </div>

            {open && (
              <div class="a-timeline__details">
                <div class="a-timeline__stages">
                  {STAGE_ORDER.map((stage) => `${stage} ${step.stageTimings[stage].toFixed(0)}ms`).join(' · ')}
                </div>
                <div class="a-timeline__actions">
                  <span>{step.actionsPlanned} action(s) planned</span>
                  {onInspectStep && (
                    <Button variant="ghost" class="a-timeline__inspect" onClick={() => onInspectStep(step.stepId)}>
                      View what the server saw →
                    </Button>
                  )}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
