import { describe, expect, it } from 'vitest';
import { IL_CHEQUE_RETURN_REASONS } from '../cheque-return-reasons.js';
import { packFor } from '../../registry.js';

describe('MUT-2057: Israel’s cheque return reasons (Bank of Israel appendix 305 section A)', () => {
  const { reasons } = IL_CHEQUE_RETURN_REASONS;

  it('carries its source and version, and is Israel’s pack data', () => {
    expect(IL_CHEQUE_RETURN_REASONS.sourceUrl).toBe('https://boi.org.il/media/142nymbi/305.pdf');
    expect(IL_CHEQUE_RETURN_REASONS.versionDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(packFor('IL').chequeReturnReasons).toBe(IL_CHEQUE_RETURN_REASONS);
  });

  it('has unique numeric codes, the three languages on each, and section B (credit transfers, 1 to 14 except 2 to 13) left out', () => {
    expect(new Set(reasons.map((r) => r.code)).size).toBe(reasons.length);
    for (const r of reasons) {
      expect(r.code).toMatch(/^\d{1,3}$/);
      expect(r.he.length).toBeGreaterThan(0);
      expect(r.en.length).toBeGreaterThan(0);
      expect(r.ar.length).toBeGreaterThan(0);
    }
    expect(reasons.map((r) => r.code)).not.toContain('1');
    expect(reasons.map((r) => r.code)).not.toContain('14');
  });

  it('shows the eight common reasons first and hides the two bank-to-bank technicalities', () => {
    expect(reasons.filter((r) => r.common).map((r) => r.code)).toEqual(['2', '3', '6', '8', '10', '16', '18', '29']);
    expect(reasons.filter((r) => r.hidden).map((r) => r.code)).toEqual(['63', '66']);
  });
});
