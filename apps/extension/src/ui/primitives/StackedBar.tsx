// UI_DESIGN.md §7.9c — one horizontal bar split into proportional segments with a 2 px gap between
// them (the coverage bar). The bar is a picture; the meaning lives in `label` (read by assistive
// tech) and in the text legend the caller renders next to it, so colour is never the only signal.

export type StackedTone = 'ok' | 'sealed' | 'hatch';

export interface StackedSegment {
  key: string;
  /** Relative size. Segments of size 0 are not drawn. */
  value: number;
  tone: StackedTone;
}

export interface StackedBarProps {
  segments: StackedSegment[];
  /** Full text alternative, e.g. "Coverage: 61 percent cleared, 39 percent redacted". */
  label: string;
}

export function StackedBar({ segments, label }: StackedBarProps) {
  const drawn = segments.filter((s) => s.value > 0);
  const total = drawn.reduce((sum, s) => sum + s.value, 0);
  return (
    <div class="a-stackedbar" role="img" aria-label={label}>
      {drawn.map((s) => (
        <span key={s.key} class={`a-stackedbar__seg a-stackedbar__seg--${s.tone}`} style={{ flexGrow: s.value / total }} />
      ))}
    </div>
  );
}
