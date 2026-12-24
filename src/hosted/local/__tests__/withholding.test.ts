import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import type { PaymentRecord } from '../../../../server/src/repositories/ports.js';
import { LOCAL_FORMAT_VERSION } from '../migrations/index.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { decodeRecordsFile, encodeRecordsFile } from '../recordsFile.js';

/** MUT-2307: tax withheld from a payment survives Download and Restore; a file from before it reads as none withheld. */
const AT = new Date('2026-12-24T09:00:00.000Z');

async function deviceWithPayment() {
  const store = new MemoryLedgerStore();
  const { user } = await mintLocalSession(store, () => AT, 'ar');
  const org = (await store.memberships.listByUser(user.id))[0]!.organizationId;
  const customer = await store.customers.create({ organizationId: org, name: 'Haddad Law', email: null, phone: null, notes: null }, AT);
  const { payment } = await store.payments.create(
    { organizationId: org, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 10_000n, withheldMinor: 500n, withholdingRateBp: 500, receivedOn: '2026-12-20', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [] },
    AT,
  );
  return { store, org, paymentId: payment.id };
}

function restoredFrom(store: MemoryLedgerStore, edit: (p: PaymentRecord) => PaymentRecord = (p) => p): MemoryLedgerStore {
  const maps = store.snapshot().maps;
  const pays = new Map([...maps.pays].map(([id, p]) => [id, edit(p)]));
  const file = encodeRecordsFile({ formatVersion: LOCAL_FORMAT_VERSION, stateVersion: 1, savedAt: AT, maps: { ...maps, pays } });
  const restored = new MemoryLedgerStore();
  restored.restore({ ...decodeRecordsFile(file), stateVersion: 1 });
  return restored;
}

describe('withheld tax in the records file (MUT-2307)', () => {
  it('a payment with 500 withheld keeps its amount and its withholding', async () => {
    const { store, org, paymentId } = await deviceWithPayment();
    expect(await restoredFrom(store).payments.getById(org, paymentId)).toMatchObject({ amountMinor: 10_000n, withheldMinor: 500n, withholdingRateBp: 500 });
  });

  it('a file from before it still restores, with nothing withheld', async () => {
    const { store, org, paymentId } = await deviceWithPayment();
    const older = restoredFrom(store, ({ withheldMinor: _minor, withholdingRateBp: _rate, ...rest }) => { void _minor; void _rate; return rest; });
    const payment = (await older.payments.getById(org, paymentId))!;
    expect(payment.amountMinor).toBe(10_000n);
    expect(payment.withheldMinor ?? 0n).toBe(0n);
  });
});
