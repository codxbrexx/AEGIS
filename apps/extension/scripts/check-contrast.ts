/**
 * docs/UI_DESIGN.md §4.1 / §19 acceptance checklist — "every colour pair passes WCAG AA" — checked
 * mechanically rather than by eyeballing a swatch. WCAG 2.2 AA requires 4.5:1 for normal text and
 * 3:1 for large text/UI boundaries; every pair below is checked against 4.5:1, the stricter of the
 * two, since none of these tokens is reserved for large-text-only use.
 *
 * Token values are hand-duplicated from entrypoints/sidepanel/style.css's `:root` blocks rather
 * than parsed out of the CSS file — the same disclosed hand-duplication this project already uses
 * for `models.manifest.json` vs. `main.tsx`'s `*_MODEL_SPEC` constants (see that file's own doc
 * comment): a real CSS parser is more machinery than a ~15-line token table needs, and a
 * duplicated value that drifts fails loudly here rather than silently passing. Run manually or in
 * CI (`pnpm --filter @aegis/extension check:contrast`, wired into the root `lint` script the same
 * way `check:no-network` is) — never at extension runtime.
 */

interface Theme {
  bg: string;
  surface: string;
  surfaceRaised: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentFill: string;
  accentContrast: string;
  ok: string;
  warn: string;
  warnBg: string;
  danger: string;
  dangerBg: string;
  sealed: string;
  sealedBg: string;
  codeBg: string;
  codeText: string;
}

// Mirrors style.css's `:root` (light) block.
const LIGHT: Theme = {
  bg: '#FFFFFF',
  surface: '#FAFAFB',
  surfaceRaised: '#FFFFFF',
  border: '#E2E8F0',
  text: '#0F172A',
  textMuted: '#5B6779',
  accent: '#2563EB',
  accentFill: '#2563EB',
  accentContrast: '#FFFFFF',
  ok: '#15803D',
  warn: '#B45309',
  warnBg: '#FFFBEB',
  danger: '#D31F1F',
  dangerBg: '#FEF2F2',
  sealed: '#475569',
  sealedBg: '#F1F5F9',
  codeBg: '#0F172A',
  codeText: '#E2E8F0',
};

// Mirrors style.css's `prefers-color-scheme: dark` / `[data-theme="dark"]` block.
const DARK: Theme = {
  bg: '#16181D',
  surface: '#111215',
  surfaceRaised: '#16181D',
  border: '#27272A',
  text: '#F4F4F5',
  textMuted: '#A1A1AA',
  accent: '#60A5FA',
  accentFill: '#2563EB',
  accentContrast: '#FFFFFF',
  ok: '#4ADE80',
  warn: '#FBBF24',
  warnBg: '#2A2110',
  danger: '#F87171',
  dangerBg: '#2A1517',
  sealed: '#CBD5E1',
  sealedBg: '#1E293B',
  codeBg: '#09090B',
  codeText: '#E2E8F0',
};

const AA_NORMAL_TEXT = 4.5;

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG 2.2 §1.4.3 contrast-ratio formula: (L1 + 0.05) / (L2 + 0.05), lighter over darker. */
export function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

interface Pair {
  label: string;
  fg: keyof Theme;
  bg: keyof Theme;
}

// UI_DESIGN.md §4.1's text/background pairs actually used by a component in style.css.
const PAIRS: Pair[] = [
  { label: 'body text on page background', fg: 'text', bg: 'bg' },
  { label: 'body text on a raised card', fg: 'text', bg: 'surfaceRaised' },
  { label: 'muted text on page background', fg: 'textMuted', bg: 'bg' },
  { label: 'muted text on a raised card', fg: 'textMuted', bg: 'surfaceRaised' },
  { label: 'primary button label on accent fill', fg: 'accentContrast', bg: 'accentFill' },
  { label: 'accent text (e.g. active tab) on page background', fg: 'accent', bg: 'bg' },
  { label: 'ok status text on page background', fg: 'ok', bg: 'bg' },
  { label: 'warn card title on warn card background', fg: 'warn', bg: 'warnBg' },
  { label: 'danger card title on danger card background', fg: 'danger', bg: 'dangerBg' },
  { label: 'danger text on page background', fg: 'danger', bg: 'bg' },
  { label: 'sealed-chip text on sealed-chip background', fg: 'sealed', bg: 'sealedBg' },
  { label: 'raw-JSON text on the code block background', fg: 'codeText', bg: 'codeBg' },
  // U5 (proof tab): sensitivity-class chips sit on --surface; the blocked band is a danger fill with
  // page-background-coloured text; the "sent in clear" headline is warn text on the page.
  { label: 'blocked-band label on danger fill', fg: 'bg', bg: 'danger' },
  { label: 'warn text on page background', fg: 'warn', bg: 'bg' },
  { label: 'CRITICAL chip text on chip background', fg: 'danger', bg: 'surface' },
  { label: 'HIGH chip text on chip background', fg: 'warn', bg: 'surface' },
  { label: 'MEDIUM chip text on chip background', fg: 'accent', bg: 'surface' },
  { label: 'LOW chip text on chip background', fg: 'textMuted', bg: 'surface' },
  // U6 state cards.
  { label: 'done-card title (ok) on a raised card', fg: 'ok', bg: 'surfaceRaised' },
  { label: 'un-redacted note (warn) on a raised card', fg: 'warn', bg: 'surfaceRaised' },
  { label: 'permission-refused text (danger) on a raised card', fg: 'danger', bg: 'surfaceRaised' },
  { label: 'body text on a danger card (guard block, error)', fg: 'text', bg: 'dangerBg' },
  { label: 'reason-code line (muted) on a danger card', fg: 'textMuted', bg: 'dangerBg' },
  { label: 'reason-code line (muted) on a raised card', fg: 'textMuted', bg: 'surfaceRaised' },
  // U7 confirmation card (warn background).
  { label: 'confirmation action and masked value on the warn card', fg: 'text', bg: 'warnBg' },
  { label: 'confirmation countdown and key hint (muted) on the warn card', fg: 'textMuted', bg: 'warnBg' },
];

function checkTheme(theme: Theme, name: string): string[] {
  const failures: string[] = [];
  for (const { label, fg, bg } of PAIRS) {
    const ratio = contrastRatio(theme[fg], theme[bg]);
    if (ratio < AA_NORMAL_TEXT) {
      failures.push(`[${name}] ${label}: ${ratio.toFixed(2)}:1, needs ${AA_NORMAL_TEXT}:1 (${theme[fg]} on ${theme[bg]})`);
    }
  }
  return failures;
}

const failures = [...checkTheme(LIGHT, 'light'), ...checkTheme(DARK, 'dark')];

if (failures.length > 0) {
  console.error('[aegis] Contrast check failed (docs/UI_DESIGN.md §4.1, WCAG 2.2 AA):');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`[aegis] contrast check passed (${PAIRS.length} pairs × 2 themes, all ≥ ${AA_NORMAL_TEXT}:1)`);
