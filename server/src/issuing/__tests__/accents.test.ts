import { describe, expect, it } from 'vitest';
import { ACCENT_KEYS, ACCENTS, accentOf, DOCUMENT_STYLES, issueAccent, STYLE_DEFAULT_ACCENT } from '../types.js';

/** WCAG 2.x relative luminance of a #RRGGBB colour. */
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

describe('accent presets (MUT-1633, ADR-495)', () => {
  it('are the six approved keys, each a #RRGGBB pair', () => {
    expect(ACCENT_KEYS).toEqual(['blue', 'graphite', 'green', 'violet', 'wine', 'copper']);
    for (const { main, tint } of Object.values(ACCENTS)) {
      expect(main).toMatch(/^#[0-9A-F]{6}$/);
      expect(tint).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(ACCENTS.blue.main).toBe('#1B3A8C');
  });

  it('every accent reaches at least 4.5:1 against white', () => {
    for (const [key, { main }] of Object.entries(ACCENTS)) expect(contrastOnWhite(main), key).toBeGreaterThanOrEqual(4.5);
  });

  it('every tint stays light enough for near-black text on it', () => {
    for (const [key, { tint }] of Object.entries(ACCENTS)) expect(luminance(tint), key).toBeGreaterThan(0.7);
  });

  it('each style has its default: Professional blue, Modern green, Minimal graphite', () => {
    expect(STYLE_DEFAULT_ACCENT).toEqual({ PROFESSIONAL: 'blue', MODERN: 'green', MINIMAL: 'graphite' });
    for (const style of DOCUMENT_STYLES) expect(ACCENT_KEYS).toContain(STYLE_DEFAULT_ACCENT[style]);
  });

  it('a document from before the accent prints in its ink: BLACK → graphite, BLUE → blue', () => {
    expect(accentOf(undefined, 'BLACK', 'MODERN')).toBe('graphite');
    expect(accentOf(undefined, 'BLUE', 'MINIMAL')).toBe('blue');
    expect(accentOf('wine', 'BLUE', 'MODERN')).toBe('wine');
    expect(accentOf('magenta', null, 'MODERN')).toBe('green');
    expect(accentOf(undefined, undefined, 'UNKNOWN')).toBe('graphite');
  });

  it('a new document takes the pick, else blue for BLUE ink, else the style’s default', () => {
    expect(issueAccent('copper', 'BLUE', 'PROFESSIONAL')).toBe('copper');
    expect(issueAccent(null, 'BLUE', 'MODERN')).toBe('blue');
    expect(issueAccent(null, 'BLACK', 'MODERN')).toBe('green');
    expect(issueAccent(null, 'BLACK', 'PROFESSIONAL')).toBe('blue');
    expect(issueAccent('not-a-key', 'BLACK', 'MINIMAL')).toBe('graphite');
  });
});
