import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { documentEventsOf, writeOffOfAudit, type DocumentEventFacts } from '../document-events.js';

const at = (h: number) => new Date(Date.UTC(2026, 11, 10, h));

function facts(over: Partial<DocumentEventFacts> = {}): DocumentEventFacts {
  return {
    document: { docType: 'TAX_INVOICE', number: 7, issuedAt: at(1), createdByUserId: 'u1', currency: 'ILS' },
    copies: [],
    allocations: [],
    referring: [],
    creditNotes: [],
    cancellation: null,
    ...over,
  };
}

describe('documentEventsOf (MUT-1641, M5)', () => {
  it('issue → send → bounce → resend → part payment → credit note, in time order with user and channel', () => {
    const events = documentEventsOf(
      facts({
        copies: [
          { copyIndex: 0, channel: 'DOWNLOAD', producedAt: at(2), producedByUserId: 'u1', recipient: null, delivery: null },
          { copyIndex: 1, channel: 'SEND', producedAt: at(3), producedByUserId: 'u1', recipient: 'a@b.co', delivery: { state: 'BOUNCED', updatedAt: at(4) } },
          { copyIndex: 2, channel: 'SEND', producedAt: at(5), producedByUserId: 'u2', recipient: '+972501234567', delivery: { state: 'SENT', updatedAt: at(5) } },
        ],
        allocations: [{ amountMinor: 10_000n, createdAt: at(6), releasedAt: null, paymentCreatedByUserId: 'u1', paymentReversedAt: null }],
        creditNotes: [{ number: 3, grossMinor: 5_000n, issuedAt: at(7), createdByUserId: 'u2' }],
      }),
    );
    expect(events.map((e) => e.kind)).toEqual(['ISSUED', 'DOWNLOADED', 'SENT', 'BOUNCED', 'SENT', 'PAYMENT', 'CREDITED']);
    expect(events[0]).toEqual({ at: at(1), kind: 'ISSUED', actorUserId: 'u1', number: 7 });
    expect(events[1]).toMatchObject({ kind: 'DOWNLOADED', copyIndex: 0 });
    expect(events[2]).toMatchObject({ at: at(3), kind: 'SENT', actorUserId: 'u1', channel: 'EMAIL', to: 'a@b.co', copyIndex: 1 });
    expect(events[3]).toMatchObject({ at: at(4), kind: 'BOUNCED', channel: 'EMAIL', to: 'a@b.co', copyIndex: 1 });
    expect(events[4]).toMatchObject({ kind: 'SENT', actorUserId: 'u2', channel: 'SMS', to: '+972501234567' });
    expect(events[5]).toEqual({ at: at(6), kind: 'PAYMENT', actorUserId: 'u1', amountMinor: 10_000n, currency: 'ILS' });
    expect(events[6]).toEqual({ at: at(7), kind: 'CREDITED', actorUserId: 'u2', number: 3, amountMinor: 5_000n, currency: 'ILS' });
  });

  it('a failed send is SEND_FAILED, never SENT; a share is SHARED', () => {
    const events = documentEventsOf(
      facts({
        copies: [
          { copyIndex: 0, channel: 'SEND', producedAt: at(2), producedByUserId: 'u1', recipient: 'a@b.co', delivery: { state: 'FAILED', updatedAt: at(2) } },
          { copyIndex: 1, channel: 'SHARE', producedAt: at(3), producedByUserId: 'u1', recipient: null, delivery: null },
        ],
      }),
    );
    expect(events.map((e) => e.kind)).toEqual(['ISSUED', 'SEND_FAILED', 'SHARED']);
    expect(events[2]).toMatchObject({ channel: 'SHARE', copyIndex: 1 });
  });

  it('a reversed payment (a bounced cheque) and a released allocation read PAYMENT then PAYMENT_REVERSED', () => {
    const events = documentEventsOf(
      facts({
        allocations: [
          { amountMinor: 1_000n, createdAt: at(2), releasedAt: null, paymentCreatedByUserId: 'u1', paymentReversedAt: at(4) },
          { amountMinor: 500n, createdAt: at(3), releasedAt: at(5), paymentCreatedByUserId: null, paymentReversedAt: null },
        ],
      }),
    );
    expect(events.map((e) => [e.kind, e.amountMinor])).toEqual([
      ['ISSUED', undefined],
      ['PAYMENT', 1_000n],
      ['PAYMENT', 500n],
      ['PAYMENT_REVERSED', 1_000n],
      ['PAYMENT_REVERSED', 500n],
    ]);
  });

  it("a payment request's payments are the 320s and 400s that refer to it; its cancellation comes last", () => {
    const events = documentEventsOf(
      facts({
        document: { docType: 'PAYMENT_REQUEST', number: 2, issuedAt: at(1), createdByUserId: 'u1', currency: 'USD' },
        allocations: [{ amountMinor: 9n, createdAt: at(2), releasedAt: null, paymentCreatedByUserId: 'u1', paymentReversedAt: null }],
        referring: [{ docType: 'TAX_INVOICE_RECEIPT', number: 11, grossMinor: 300n, issuedAt: at(3), createdByUserId: 'u2' }],
        cancellation: { number: 1, cancelledAt: at(4), createdByUserId: 'u1' },
      }),
    );
    expect(events).toEqual([
      { at: at(1), kind: 'ISSUED', actorUserId: 'u1', number: 2 },
      { at: at(3), kind: 'PAYMENT', actorUserId: 'u2', amountMinor: 300n, currency: 'USD', number: 11, docType: 'TAX_INVOICE_RECEIPT' },
      { at: at(4), kind: 'CANCELLED', actorUserId: 'u1', number: 1 },
    ]);
  });

  it('events at the same moment keep the life order (issued before sent before paid)', () => {
    const events = documentEventsOf(
      facts({
        copies: [{ copyIndex: 0, channel: 'SEND', producedAt: at(1), producedByUserId: 'u1', recipient: 'a@b.co', delivery: { state: 'SENT', updatedAt: at(1) } }],
        allocations: [{ amountMinor: 1n, createdAt: at(1), releasedAt: null, paymentCreatedByUserId: 'u1', paymentReversedAt: null }],
      }),
    );
    expect(events.map((e) => e.kind)).toEqual(['ISSUED', 'SENT', 'PAYMENT']);
  });

  it('write-offs and their undo read from the audit rows, after a reversal at the same time and before a credit note (MUT-1598)', () => {
    const events = documentEventsOf(
      facts({
        creditNotes: [{ number: 3, grossMinor: 5_000n, issuedAt: at(5), createdByUserId: 'u2' }],
        writeOffs: [
          { at: at(5), action: 'written_off', actorUserId: 'u1', amountMinor: 7_000n },
          { at: at(6), action: 'undone', actorUserId: 'u2', amountMinor: 7_000n, source: 'payment' },
        ],
      }),
    );
    expect(events.map((e) => e.kind)).toEqual(['ISSUED', 'WRITTEN_OFF', 'CREDITED', 'WRITE_OFF_UNDONE']);
    expect(events[1]).toEqual({ at: at(5), kind: 'WRITTEN_OFF', actorUserId: 'u1', amountMinor: 7_000n, currency: 'ILS' });
    expect(events[3]).toMatchObject({ source: 'payment', actorUserId: 'u2' });
  });

  it('writeOffOfAudit parses the decimal text the audit row carries and skips rows it cannot read', () => {
    const row = (action: string, metadata: unknown) => ({ action, actorId: 'u1', createdAt: at(2), metadata });
    expect(writeOffOfAudit(row('receivable.written_off', { amount: '1180.50' }), 'ILS')).toEqual({ at: at(2), action: 'written_off', actorUserId: 'u1', amountMinor: 118_050n });
    expect(writeOffOfAudit(row('receivable.write_off_undone', { amount: '10.00', source: 'payment' }), 'ILS')).toMatchObject({ action: 'undone', source: 'payment' });
    expect(writeOffOfAudit(row('receivable.write_off_undone', { amount: '10.00' }), 'ILS')).toMatchObject({ source: 'undo' });
    expect(writeOffOfAudit(row('receivable.written_off', { minor: '5' }), 'ILS')).toBeNull();
    expect(writeOffOfAudit(row('receivable.written_off', { amount: 'x' }), 'ILS')).toBeNull();
    expect(writeOffOfAudit(row('receivable.written_off', undefined), 'ILS')).toBeNull();
  });

  it('the retention sweep and the erasure never touch audit rows, so a kept document keeps its write-off entries (MUT-1598, AC6)', () => {
    const source = readFileSync(new URL('../../repositories/prisma.ts', import.meta.url), 'utf8');
    const start = source.indexOf('sweep: (organizationId, dueBefore, at) =>');
    const end = source.indexOf('\n    },\n', source.indexOf('erase', start));
    expect(start).toBeGreaterThan(0);
    const block = source.slice(start, end > start ? end : start + 6000);
    expect(block.length).toBeGreaterThan(500);
    expect(block).not.toMatch(/auditEvent|audit_events/);
  });
});
