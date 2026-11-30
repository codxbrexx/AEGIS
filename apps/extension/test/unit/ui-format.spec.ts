// phase_ui_panel.md U.3 — the placeholder tokenizer and number formatters `format.ts` exports.
// No jsdom needed: these are plain functions.
import { describe, expect, it } from 'vitest';
import { channelOf, formatBytes, formatDuration, formatMB, formatPercent, tokenizePlaceholders, wholePercents } from '../../src/ui/format';

describe('tokenizePlaceholders (UI_DESIGN §4.5)', () => {
  it('returns the whole string as one text token when there is no placeholder', () => {
    expect(tokenizePlaceholders('log in and submit')).toEqual([{ kind: 'text', value: 'log in and submit' }]);
  });

  it('splits text around a referenced placeholder', () => {
    expect(tokenizePlaceholders('type ⟪AADHAAR#2⟫ into "Aadhaar number"')).toEqual([
      { kind: 'text', value: 'type ' },
      { kind: 'chip', entity: 'AADHAAR', index: '2' },
      { kind: 'text', value: ' into "Aadhaar number"' },
    ]);
  });

  it('handles a bare placeholder with no index (presence-only, e.g. FACE)', () => {
    expect(tokenizePlaceholders('a photo, ⟪FACE⟫, appears here')).toEqual([
      { kind: 'text', value: 'a photo, ' },
      { kind: 'chip', entity: 'FACE', index: null },
      { kind: 'text', value: ', appears here' },
    ]);
  });

  it('handles two placeholders in one string with no text between them', () => {
    expect(tokenizePlaceholders('⟪AADHAAR#1⟫⟪EMAIL#2⟫')).toEqual([
      { kind: 'chip', entity: 'AADHAAR', index: '1' },
      { kind: 'chip', entity: 'EMAIL', index: '2' },
    ]);
  });

  it('leaves escaped placeholder syntax (design.md §7.3/§5.3) as plain text — never a chip', () => {
    expect(tokenizePlaceholders('the page literally says ‹‹AADHAAR#2››')).toEqual([
      { kind: 'text', value: 'the page literally says ‹‹AADHAAR#2››' },
    ]);
  });

  it('handles an empty string', () => {
    expect(tokenizePlaceholders('')).toEqual([{ kind: 'text', value: '' }]);
  });
});

describe('formatDuration (UI_DESIGN §11)', () => {
  it('renders under 1000ms in milliseconds', () => {
    expect(formatDuration(842)).toBe('842 ms');
    expect(formatDuration(0)).toBe('0 ms');
  });

  it('renders 1000ms and above in seconds to one decimal', () => {
    expect(formatDuration(7400)).toBe('7.4 s');
    expect(formatDuration(1000)).toBe('1.0 s');
  });
});

describe('formatMB (UI_DESIGN §11)', () => {
  it('always shows one decimal place', () => {
    expect(formatMB(21.4)).toBe('21.4 MB');
    expect(formatMB(0)).toBe('0.0 MB');
  });
});

describe('formatPercent (UI_DESIGN §11)', () => {
  it('rounds a 0..1 fraction to a whole-number percentage', () => {
    expect(formatPercent(0.8)).toBe('80%');
    expect(formatPercent(0.943)).toBe('94%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(1)).toBe('100%');
  });
});

describe('wholePercents (U5 — coverage legend sums to 100)', () => {
  it('splits a clean triple exactly', () => {
    expect(wholePercents({ cleared: 0.61, redacted: 0.39, unanalysed: 0 })).toEqual([61, 39, 0]);
  });

  it('three equal thirds still total 100, not 99', () => {
    const p = wholePercents({ cleared: 1 / 3, redacted: 1 / 3, unanalysed: 1 / 3 })!;
    expect(p.reduce((a, b) => a + b, 0)).toBe(100);
    expect([...p].sort()).toEqual([33, 33, 34]);
  });

  it('independent rounding would give 101; largest-remainder gives 100', () => {
    // 0.505 / 0.495 / 0 → naive Math.round gives 51 + 50 + 0 = 101
    const p = wholePercents({ cleared: 0.505, redacted: 0.495, unanalysed: 0 })!;
    expect(p.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('always sums to 100 over many random triples', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 500; i++) {
      const p = wholePercents({ cleared: rnd(), redacted: rnd(), unanalysed: rnd() });
      expect(p).not.toBeNull();
      expect(p!.reduce((a, b) => a + b, 0)).toBe(100);
      expect(p!.every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    }
  });

  it('normalises inputs that are slightly off 1', () => {
    expect(wholePercents({ cleared: 0.6, redacted: 0.39, unanalysed: 0 })!.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('returns null when there is nothing to show, instead of inventing a split', () => {
    expect(wholePercents({ cleared: 0, redacted: 0, unanalysed: 0 })).toBeNull();
    expect(wholePercents({ cleared: NaN, redacted: -1, unanalysed: 0 })).toBeNull();
  });

  it('keeps a tiny non-zero share non-negative', () => {
    expect(wholePercents({ cleared: 0.999, redacted: 0.001, unanalysed: 0 })!.every((n) => n >= 0)).toBe(true);
  });
});

describe('formatBytes', () => {
  it('uses B, KB and MB with one decimal from KB up', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(12_700)).toBe('12.4 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
});

describe('channelOf', () => {
  it('groups by the prefix the recognizers emit, shown as emitted', () => {
    expect(channelOf('dom:aadhaar')).toBe('dom');
    expect(channelOf('pattern:aadhaar+verhoeff')).toBe('pattern');
    expect(channelOf('ner:person_name')).toBe('ner');
    expect(channelOf('vision:face')).toBe('vision');
  });
  it('a source with no colon is its own channel; empty falls back to itself', () => {
    expect(channelOf('ocr')).toBe('ocr');
    expect(channelOf('')).toBe('');
  });
});
