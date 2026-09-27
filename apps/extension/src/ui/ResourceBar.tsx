// phase_4_vision.md T-4.22/T-4.23 — "the resource bar shows backend, models loaded and total MB."
// Distinct from `MetricsBar` (the gateway's live/replay serving mode, phase_2_spine.md §7) —
// this is the ON-DEVICE perception backend, metric 4's headline number.
//
// phase_ui_panel.md U1: classes instead of inline styles. Merging with MetricsBar into one Footer
// is U2.

export interface ResourceBarProps {
  backend: 'webgpu' | 'wasm' | null;
  modelsLoadedMB: number;
}

export function ResourceBar({ backend, modelsLoadedMB }: ResourceBarProps) {
  return (
    <div class="a-metrics">
      <span>vision: {backend ?? 'not loaded'}</span>
      <span>models: {modelsLoadedMB.toFixed(1)} MB</span>
    </div>
  );
}
