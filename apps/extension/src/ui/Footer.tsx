// UI_DESIGN.md §7.12 — one line, sticky at the bottom: models MB · backend · memory · last step.
// Clickable once steps exist to inspect p50 / p95 step latency and local vs server breakdown.
// Every field shows "—" until it is actually known; nothing here is a default or a guess (UX-6).

import { useState } from 'preact/hooks';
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
  return memory.kind === 'measured' ? formatMB(memory.mb) : `~${memory.gb} GB (device)`;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx]!;
}

export function Footer({ backend, modelsLoadedMB, memory, steps }: FooterProps) {
  const [open, setOpen] = useState(false);
  const lastStep = steps.at(-1);
  const canExpand = steps.length > 0;

  const totals = steps.map(stepTotal).sort((a, b) => a - b);
  const p50 = percentile(totals, 0.5);
  const p95 = percentile(totals, 0.95);
  const avgServer = steps.length > 0 ? steps.reduce((s, st) => s + st.stageTimings.server, 0) / steps.length : 0;
  const avgLocal = steps.length > 0 ? steps.reduce((s, st) => s + (stepTotal(st) - st.stageTimings.server), 0) / steps.length : 0;

  return (
    <footer
      class={`a-footer${canExpand ? ' a-footer--interactive' : ''}`}
      aria-label="Resource usage"
      role={canExpand ? 'button' : undefined}
      tabIndex={canExpand ? 0 : undefined}
      aria-expanded={canExpand ? open : undefined}
      onClick={canExpand ? () => setOpen((v) => !v) : undefined}
      onKeyDown={
        canExpand
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setOpen((v) => !v);
              }
            }
          : undefined
      }
    >
      {open && canExpand && (
        <div class="a-footer-drawer" role="region" aria-label="Step latency summary" onClick={(e) => e.stopPropagation()}>
          <div class="a-footer-drawer__grid">
            <div>
              <span class="a-text-xs a-text-muted">Steps</span>
              <strong>{steps.length}</strong>
            </div>
            <div>
              <span class="a-text-xs a-text-muted">p50 step</span>
              <strong>{formatDuration(p50)}</strong>
            </div>
            <div>
              <span class="a-text-xs a-text-muted">p95 step</span>
              <strong>{formatDuration(p95)}</strong>
            </div>
            <div>
              <span class="a-text-xs a-text-muted">Avg local / server</span>
              <strong>
                {formatDuration(avgLocal)} / {formatDuration(avgServer)}
              </strong>
            </div>
          </div>
        </div>
      )}
      <div class="a-footer__bar">
        <span>Models {modelsLoadedMB === null ? UNKNOWN : formatMB(modelsLoadedMB)}</span>
        <span class="a-footer__sep" aria-hidden="true">·</span>
        <span>{backend === null ? UNKNOWN : backend === 'webgpu' ? 'WebGPU' : 'WASM'}</span>
        <span class="a-footer__sep" aria-hidden="true">·</span>
        <span>Mem {memoryLabel(memory)}</span>
        <span class="a-footer__sep" aria-hidden="true">·</span>
        <span>Last step {lastStep ? formatDuration(stepTotal(lastStep)) : UNKNOWN}</span>
      </div>
    </footer>
  );
}
