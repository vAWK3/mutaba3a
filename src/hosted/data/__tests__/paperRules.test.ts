import { describe, expect, it } from 'vitest';
import type { BusinessPaperRow } from '../../api/client';
import { DEFAULT_LINK_DAYS, LINK_DAYS, daysUntil, mailShareUrl, paperBadge, paperFileProblem, paperLabel, paperReady, papersOn, whatsappShareUrl } from '../paperRules';

/** MUT-2224: the business papers' pure rules. */

const labels = { he: 'אישור ניהול ספרים', ar: 'شهادة إدارة الدفاتر', en: 'Books management approval' };
const row = (over: Partial<BusinessPaperRow> = {}): BusinessPaperRow => ({
  kind: 'books_approval',
  labels,
  expires: 'typical',
  state: 'missing',
  paper: null,
  ...over,
});
const paper = (expiresOn: string | null, ready = true) => ({ id: 'v1', issuedOn: null, expiresOn, savedAt: '2026-12-01T00:00:00.000Z', endedAt: null, file: { name: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10, ready } });

describe('papers rules', () => {
  it('is on only with the feature', () => {
    expect(papersOn(['business_papers'])).toBe(true);
    expect(papersOn([])).toBe(false);
    expect(papersOn(undefined)).toBe(false);
  });

  it('picks the label in the language, Arabic when unknown', () => {
    expect(paperLabel(row(), 'he')).toBe(labels.he);
    expect(paperLabel(row(), 'en')).toBe(labels.en);
    expect(paperLabel(row(), 'ar')).toBe(labels.ar);
    expect(paperLabel(row(), 'fr')).toBe(labels.ar);
  });

  it('offers 1, 7 and 30 days with 7 the default', () => {
    expect([...LINK_DAYS].sort((a, b) => a - b)).toEqual([1, 7, 30]);
    expect(DEFAULT_LINK_DAYS).toBe(7);
  });

  it('counts days to the expiry', () => {
    expect(daysUntil('2026-12-25', '2026-12-18')).toBe(7);
    expect(daysUntil('2026-12-17', '2026-12-18')).toBe(-1);
  });

  it('shows a badge only for expiring or expired papers', () => {
    expect(paperBadge(row(), '2026-12-18')).toBeNull();
    expect(paperBadge(row({ state: 'ok', paper: paper('2027-06-01') }), '2026-12-18')).toBeNull();
    expect(paperBadge(row({ state: 'ok', paper: paper(null) }), '2026-12-18')).toBeNull();
    expect(paperBadge(row({ state: 'expiring', paper: paper('2026-12-28') }), '2026-12-18')).toEqual({ tone: 'warn', kind: 'expiresIn', days: 10 });
    expect(paperBadge(row({ state: 'expired', paper: paper('2026-12-01') }), '2026-12-18')).toEqual({ tone: 'error', kind: 'expired' });
  });

  it('a paper is ready to open and share once scanned', () => {
    expect(paperReady(row())).toBe(false);
    expect(paperReady(row({ paper: paper(null, false) }))).toBe(false);
    expect(paperReady(row({ paper: paper(null) }))).toBe(true);
  });

  it('checks the file before the upload', () => {
    expect(paperFileProblem({ type: 'application/pdf', size: 1000 })).toBeNull();
    expect(paperFileProblem({ type: 'image/png', size: 1000 })).toBeNull();
    expect(paperFileProblem({ type: 'text/plain', size: 1000 })).toBe('type');
    expect(paperFileProblem({ type: 'application/pdf', size: 0 })).toBe('size');
    expect(paperFileProblem({ type: 'application/pdf', size: 16 * 1024 * 1024 })).toBe('size');
  });

  it('builds the WhatsApp and mail hand-offs from the label and the link', () => {
    expect(whatsappShareUrl('Books', 'https://app.test/bp#x')).toBe(`https://wa.me/?text=${encodeURIComponent('Books\nhttps://app.test/bp#x')}`);
    expect(mailShareUrl('Books', 'https://app.test/bp#x')).toBe(`mailto:?subject=Books&body=${encodeURIComponent('https://app.test/bp#x')}`);
  });
});
