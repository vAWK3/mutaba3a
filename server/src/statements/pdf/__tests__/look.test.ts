import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../../../issuing/pdf/__tests__/pdf-inspection.js';
import { statementViewModel } from '../model.js';
import { renderStatementPdf } from '../render.js';
import { input } from './fixtures.js';

const norm = (s: string) => s.replace(/[\s\u064B-\u065F]+/g, '').normalize('NFC');
const base = input();
const customer = { ...base.customer, contactName: 'Sami Khoury', email: 'office@example.com', phone: '050-0000000', country: 'CY' };

// MUT-1972: the account card on the invoice look (DOCUMENT_LOOK_V2).
describe('statement on the invoice look', () => {
  it('carries the client details only while the look is on, each only when set', () => {
    expect(statementViewModel({ ...base, customer }).look).toBeNull();
    const look = statementViewModel({ ...base, customer, language: 'en', lookV2: true }).look!;
    expect(look.client).toEqual({ attn: 'Attn: Sami Khoury', country: 'Cyprus', contact: ['office@example.com', '050-0000000'] });
    expect(look.accent).toMatch(/^#/);
    const bare = statementViewModel({ ...base, customer: { ...base.customer, contactName: null, email: null, phone: null, country: null }, lookV2: true }).look!;
    expect(bare.client).toEqual({ attn: null, country: null, contact: [] });
  });

  it.each(['ar', 'he', 'en'] as const)('%s: both layouts print the details with no missing glyphs', async (language) => {
    for (const layout of ['CLIENT', 'ACCOUNTANT'] as const) {
      const pdf = await inspectPdf(await renderStatementPdf(input({ language, layout, customer, lookV2: true })));
      expect(pdf.notdefGlyphs).toEqual([]);
      const text = norm(pdf.pages.map(pageText).join(''));
      for (const word of ['office@example.com', '050-0000000', '4,500.00']) expect(text).toContain(norm(word));
    }
  });
});
