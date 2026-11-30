// UI_DESIGN.md §7.9c — the coverage bar and any other 0..1 progress indicator (model loading,
// confirmation countdown). `width` is a computed value, the one inline-style exception
// UI_DESIGN.md §17/phase_ui_panel.md U.4 carves out ("zero inline style except computed widths").

export interface ProgressBarProps {
  /** 0..1. Clamped, so a caller passing a raw fraction never overflows the bar. */
  value: number;
  tone?: 'accent' | 'ok' | 'warn' | 'danger';
  label?: string;
}

export function ProgressBar({ value, tone = 'accent', label }: ProgressBarProps) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div class="a-progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div class={`a-progress__fill a-progress__fill--${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
