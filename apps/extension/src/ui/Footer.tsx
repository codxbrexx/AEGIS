// UI_DESIGN.md §7.12 — one line, sticky at the bottom: models MB · backend · memory · last step.
// Replaces the old `MetricsBar` + `ResourceBar` pair. Every field shows "—" until it is actually
// known; nothing here is a default or a guess (UX-6). Metric 4/5 screenshots come from this line,
// so the backend is repeated here even though the header shows it too.

import type { StepRecord } from '../host/session';
import { formatDuration, formatMB } from './format';
import type { MemoryReading } from './memory';
import { stepTotal } from './stages';

export interface FooterProps {
  backend: 'webgpu' | 'wasm' | null;
  /** Total bytes of the models the worker reported loaded, in MB. `null` = not loaded yet. */
  modelsLoadedMB: number | null;
  memory: MemoryReading | null;
  steps: StepRecord[];
}

const UNKNOWN = '—';

function memoryLabel(memory: MemoryReading | null): string {
  if (memory === null) return UNKNOWN;
  // A device bucket is the machine's RAM, not AEGIS's use of it — say so, never bare "Mem 8 GB".
  return memory.kind === 'measured' ? formatMB(memory.mb) : `~${memory.gb} GB (device)`;
}

export function Footer({ backend, modelsLoadedMB, memory, steps }: FooterProps) {
  const lastStep = steps.at(-1);
  return (
    <footer class="a-footer" aria-label="Resource usage">
      <span>Models {modelsLoadedMB === null ? UNKNOWN : formatMB(modelsLoadedMB)}</span>
      <span class="a-footer__sep" aria-hidden="true">·</span>
      <span>{backend === null ? UNKNOWN : backend === 'webgpu' ? 'WebGPU' : 'WASM'}</span>
      <span class="a-footer__sep" aria-hidden="true">·</span>
      <span>Mem {memoryLabel(memory)}</span>
      <span class="a-footer__sep" aria-hidden="true">·</span>
      <span>Last step {lastStep ? formatDuration(stepTotal(lastStep)) : UNKNOWN}</span>
    </footer>
  );
}
