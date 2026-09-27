// phase_2_spine.md §7 (T-2.28) — backend, memory estimate and per-step latency, updating live as
// `steps` grows. "Backend" is the gateway's serving mode (live model vs. record/replay, T-2.39) —
// the client only ever gets to say what it was told, not what mode is authoritative.
//
// phase_ui_panel.md U1: classes instead of inline styles, `stepTotal` now shared with
// StepTimeline.tsx via `stages.ts`. Merging this with ResourceBar into one Footer, and replacing
// the caller-supplied `backend` with a real `/readyz` read, is U2.

import type { StepRecord } from '../host/session';
import { stepTotal } from './stages';

export interface MetricsBarProps {
  backend: 'live' | 'replay' | 'not connected';
  steps: StepRecord[];
}

function deviceMemoryLabel(): string {
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return deviceMemory !== undefined ? `~${deviceMemory} GB` : 'unreported';
}

export function MetricsBar({ backend, steps }: MetricsBarProps) {
  const lastStep = steps.at(-1);
  return (
    <div class="a-metrics">
      <span>backend: {backend}</span>
      <span>memory: {deviceMemoryLabel()}</span>
      <span>last step: {lastStep ? `${stepTotal(lastStep).toFixed(0)} ms` : '—'}</span>
    </div>
  );
}
