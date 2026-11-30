// UI_DESIGN.md §7.4/§7.11 — the one shared stage order and per-step total, previously duplicated
// in both MetricsBar.tsx and StepTimeline.tsx (byte-identical arrays, two places to keep in sync).
// `phase_ui_panel.md`'s U1 file layout names this the one place both components should import
// from; StepCard (U4) and the footer (U2) will use the same constant once they exist.
import type { StepRecord } from '../host/session';

export const STAGE_ORDER: Array<keyof StepRecord['stageTimings']> = ['observe', 'perceive', 'sanitize', 'guard', 'server', 'validate', 'act'];

export function stepTotal(step: StepRecord): number {
  return STAGE_ORDER.reduce((sum, stage) => sum + step.stageTimings[stage], 0);
}
