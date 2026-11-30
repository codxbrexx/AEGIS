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

/** UI_DESIGN.md §7.9c — the coverage bar's legend in whole percents that SUM TO 100.
 *
 * Rounding each of three fractions independently can give 99 or 101 ("61 + 39 + 1"), which on a
 * proof surface reads as an error. Largest-remainder rounding fixes that: floor each share, then
 * hand the leftover points to the shares with the biggest fractional parts. Shares are normalised
 * by their own sum first, so inputs that are slightly off 1 still total 100. Returns `null` when
 * there is nothing to show (all zero), rather than inventing a split. */
export function wholePercents(coverage: { cleared: number; redacted: number; unanalysed: number }): [number, number, number] | null {
  const parts = [coverage.cleared, coverage.redacted, coverage.unanalysed].map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = parts[0]! + parts[1]! + parts[2]!;
  if (total <= 0) return null;
  const exact = parts.map((p) => (p / total) * 100);
  const floors = exact.map(Math.floor);
  let leftover = 100 - floors.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((e, i) => ({ i, r: e - floors[i]! })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of byRemainder) {
    if (leftover <= 0) break;
    floors[i]! += 1;
    leftover -= 1;
  }
  return [floors[0]!, floors[1]!, floors[2]!];
}

/** UI_DESIGN.md §7.9e — "Exact bytes sent (12.4 KB)". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The detection channel a redaction came from, as the recognizers emit it: `dom:aadhaar`,
 * `pattern:aadhaar+verhoeff`, `ner:person_name`, `vision:face`. Grouped by the part before the
 * colon and shown exactly as emitted, rather than renamed to a vocabulary the code does not use. */
export function channelOf(source: string): string {
  const head = source.split(':')[0];
  return head ? head : source;
}

export const SENSITIVITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type SensitivityClass = (typeof SENSITIVITY_ORDER)[number];
