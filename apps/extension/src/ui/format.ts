// UI_DESIGN.md §4.5, §11 — pure formatting and parsing helpers shared by every panel component.
// Kept dependency-free and DOM-free on purpose: these are plain functions, unit-testable without
// jsdom (`test/unit/ui-format.spec.ts`), unlike the components in `primitives/` that render them.

/**
 * UI_DESIGN.md §4.5 — splits a string that may contain sealed placeholders (`⟪ENTITY#n⟫`, or a
 * bare `⟪ENTITY⟫` with no ref) into plain-text and chip segments, so any component showing
 * model- or step-derived text (a confirmation description, a planned action, a report) can render
 * placeholders as the recognisable sealed-chip UI without re-implementing the parse.
 *
 * Escaped placeholder text — design.md §7.3/§5.3's `‹‹AADHAAR#2››`, produced when a page renders
 * the literal placeholder syntax itself — uses different bracket characters (‹‹ ›› vs ⟪ ⟫) and
 * never matches this pattern, which is correct: it is not a real placeholder and must stay plain
 * text, exactly as the page rendered it.
 */
export type PlaceholderToken = { kind: 'text'; value: string } | { kind: 'chip'; entity: string; index: string | null };

const PLACEHOLDER_RE = /⟪([A-Z_]+)(?:#(\d+))?⟫/g;

export function tokenizePlaceholders(text: string): PlaceholderToken[] {
  const tokens: PlaceholderToken[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(PLACEHOLDER_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) tokens.push({ kind: 'text', value: text.slice(lastIndex, start) });
    tokens.push({ kind: 'chip', entity: match[1] ?? '', index: match[2] ?? null });
    lastIndex = start + match[0].length;
  }
  if (lastIndex < text.length) tokens.push({ kind: 'text', value: text.slice(lastIndex) });
  if (tokens.length === 0) tokens.push({ kind: 'text', value: text });
  return tokens;
}

/** UI_DESIGN.md §11 — "842 ms" under 1 s, "7.4 s" at or above. Tabular-nums in CSS keeps this from
 * jittering as it updates live (the step card's server timer, §7.4). */
export function formatDuration(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms.toFixed(0)} ms`;
}

/** UI_DESIGN.md §11 — "21.4 MB". One decimal place, always, so the footer's model-size figure
 * doesn't jump between "21 MB" and "21.4 MB" as more models load. */
export function formatMB(mb: number): string {
  return `${mb.toFixed(1)} MB`;
}

/** UI_DESIGN.md §11 — whole-number percentages ("94%"), matching the coverage triple's own
 * precision (design.md's coverage numbers are not meant to be read to the decimal). */
export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}
