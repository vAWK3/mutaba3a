import { describe, expect, it } from 'vitest';
import { decodeReceiptCursor, encodeReceiptCursor } from '../cursor.js';

/** MUT-1335: the library cursor carries its sort; a cursor from another sort is refused, an old one still reads. */
const createdAt = new Date('2026-10-22T10:00:00.000Z');
const id = '0b6f3a52-1c1e-4a4e-9a52-5d1b8c0e2f11';

describe('receipt library cursor', () => {
  it('round-trips the upload order, and an invoice order with its last invoice date (or none)', () => {
    expect(decodeReceiptCursor(encodeReceiptCursor({ createdAt, id }))).toEqual({ createdAt, id });
    expect(decodeReceiptCursor(encodeReceiptCursor({ createdAt, id, sort: 'invoice_desc', invoiceOn: '2026-09-14' }), 'invoice_desc')).toEqual({ createdAt, id, sort: 'invoice_desc', invoiceOn: '2026-09-14' });
    expect(decodeReceiptCursor(encodeReceiptCursor({ createdAt, id, sort: 'invoice_asc', invoiceOn: null }), 'invoice_asc')).toEqual({ createdAt, id, sort: 'invoice_asc', invoiceOn: null });
  });

  it('refuses a cursor from another sort, naming the field', () => {
    const upload = encodeReceiptCursor({ createdAt, id });
    const desc = encodeReceiptCursor({ createdAt, id, sort: 'invoice_desc', invoiceOn: '2026-09-14' });
    for (const [cursor, sort] of [[upload, 'invoice_desc'], [desc, 'invoice_asc'], [desc, undefined]] as const) {
      expect(() => decodeReceiptCursor(cursor, sort)).toThrow(expect.objectContaining({ details: expect.objectContaining({ field: 'cursor', reason: 'CURSOR_SORT_MISMATCH' }) }));
    }
  });

  it('refuses a forged sort or invoice date', () => {
    const forge = (body: object) => Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    expect(() => decodeReceiptCursor(forge({ t: createdAt.toISOString(), id, s: 'amount_desc', k: null }), 'invoice_desc')).toThrow(expect.objectContaining({ details: expect.objectContaining({ field: 'cursor' }) }));
    expect(() => decodeReceiptCursor(forge({ t: createdAt.toISOString(), id, s: 'invoice_desc', k: "x' OR 1=1" }), 'invoice_desc')).toThrow(expect.objectContaining({ details: expect.objectContaining({ field: 'cursor' }) }));
  });
});
