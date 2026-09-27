// phase_ui_panel.md U.3 — the placeholder tokenizer and number formatters `format.ts` exports.
// No jsdom needed: these are plain functions.
import { describe, expect, it } from 'vitest';
import { formatDuration, formatMB, formatPercent, tokenizePlaceholders } from '../../src/ui/format';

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
