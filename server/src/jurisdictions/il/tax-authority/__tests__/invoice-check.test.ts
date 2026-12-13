import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../repositories/memory.js';
import { checkAllocation, compareAllocation, normalizeLookupNumber } from '../invoice-check.js';
import { connectionFrom } from '../service.js';
import { TokenBox } from '../token-box.js';
import type { ReportedInvoice } from '../client.js';
import { FakeTaxAuthority } from './fake-client.js';

/** MUT-574: checking a received allocation number and the fill it answers. */
const box = new TokenBox('a-test-secret-with-at-least-32-characters');
const now = new Date('2026-12-13T10:00:00Z');

const REPORTED: ReportedInvoice = {
  invoiceType: 305,
  vatNumber: 777777715,
  referenceNumber: '1043',
  customerVatNumber: 199999996,
  customerName: 'בדיקה',
  invoiceDate: '2026-12-13',
  amountBeforeDiscount: 6000,
  discount: 0,
  paymentAmount: 6000,
  vatAmount: 1080,
  paymentAmountIncludingVat: 7080,
};

async function setup(options: { connect?: boolean } = {}) {
  const client = new FakeTaxAuthority();
  const store = new MemoryLedgerStore();
  if (options.connect !== false) {
    const tokens = await client.exchangeCode('good-code');
    await store.issuing.putTaxConnection(connectionFrom({ box, client }, tokens, { organizationId: 'p1', connectedByUserId: 'u1', connectedAt: now, refreshExpiresAt: null }, now));
  }
  client.knownInvoices.set('245024664', REPORTED);
  return { client, deps: { store, client, box, stateSecret: 's', accountingSoftwareNumber: 987654321 } };
}

describe('normalizeLookupNumber', () => {
  it('keeps 9 to 30 digits, dropping separators and direction marks; anything else is null', () => {
    expect(normalizeLookupNumber('245 024 664')).toBe('245024664');
    expect(normalizeLookupNumber('‏2023-0612-0837-1368-2163-0105-92')).toBe('20230612083713682163010592');
    expect(normalizeLookupNumber('12345678')).toBeNull();
    expect(normalizeLookupNumber('1'.repeat(31))).toBeNull();
    expect(normalizeLookupNumber('24502466x')).toBeNull();
  });
});

describe('compareAllocation', () => {
  it('names each field that differs; agorot rounding is not a difference', () => {
    expect(compareAllocation({ supplierTaxId: '777777715', occurredOn: '2026-12-13', currency: 'ILS', amountMinor: 708000n, vatMinor: 108000n }, REPORTED)).toEqual([]);
    expect(compareAllocation({ amountMinor: 708001n, currency: 'ILS' }, REPORTED)).toEqual([]);
    expect(compareAllocation({ supplierTaxId: '514713288', occurredOn: '2026-12-12', currency: 'ILS', amountMinor: 700000n, vatMinor: 100000n }, REPORTED)).toEqual([
      { field: 'issuer', expected: '514713288', reported: '777777715' },
      { field: 'amount', expected: '700000', reported: '708000' },
      { field: 'vat', expected: '100000', reported: '108000' },
      { field: 'date', expected: '2026-12-12', reported: '2026-12-13' },
    ]);
  });

  it('compares the net only when no gross is given; amounts never against another currency', () => {
    expect(compareAllocation({ currency: 'ILS', netMinor: 500000n }, REPORTED)).toEqual([{ field: 'amount', expected: '500000', reported: '600000' }]);
    expect(compareAllocation({ currency: 'USD', amountMinor: 1n, vatMinor: 1n }, REPORTED)).toEqual([]);
    expect(compareAllocation({}, REPORTED)).toEqual([]);
  });
});

describe('checkAllocation', () => {
  it('a known number is checked and answers the fill (9 digits, gross, net, VAT in agorot)', async () => {
    const { client, deps } = await setup();
    const result = await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: { supplierTaxId: '777777715', currency: 'ILS', amountMinor: 708000n }, now });
    expect(result).toEqual({
      status: 'checked',
      reason: null,
      mismatches: [],
      invoice: { allocationNumber: '245024664', supplierTaxId: '777777715', invoiceType: 305, referenceNumber: '1043', invoiceDate: '2026-12-13', currency: 'ILS', amountMinor: 708000n, netMinor: 600000n, vatMinor: 108000n },
    });
    // The first ask carries no supplier: v1 wants it only when it asks again.
    expect(client.detailRequests[0]!.request).toEqual({ customerVatNumber: 199999996, confirmationNumber: '245024664' });
  });

  it('a long number is sent whole and stored as its 9 rightmost digits', async () => {
    const { client, deps } = await setup();
    const result = await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '20261213000000000245024664', expected: {}, now });
    expect(client.detailRequests[0]!.request.confirmationNumber).toBe('20261213000000000245024664');
    expect(result.invoice?.allocationNumber).toBe('245024664');
  });

  it('a wrong amount is a mismatch that still carries the reported invoice, never a rewrite', async () => {
    const { deps } = await setup();
    const result = await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: { currency: 'ILS', amountMinor: 650000n }, now });
    expect(result.status).toBe('mismatch');
    expect(result.mismatches).toEqual([{ field: 'amount', expected: '650000', reported: '708000' }]);
    expect(result.invoice?.amountMinor).toBe(708000n);
  });

  it('an unknown number is couldnt_check / unknown, not a mismatch', async () => {
    const { deps } = await setup();
    expect(await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '111111111', expected: { amountMinor: 1n, currency: 'ILS' }, now })).toEqual({ status: 'couldnt_check', reason: 'unknown', mismatches: [], invoice: null });
  });

  it('down, refused auth and a throw are couldnt_check with their reason', async () => {
    const { client, deps } = await setup();
    client.detailAnswers.push({ kind: 'unavailable', status: 503, message: null }, { kind: 'unauthorized' }, 'throw');
    const ask = () => checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: {}, now });
    expect((await ask()).reason).toBe('unavailable');
    expect((await ask()).reason).toBe('reconnect');
    expect((await ask()).reason).toBe('unavailable');
  });

  it('asks again with the supplier number when the service wants it; without one it is needs_supplier', async () => {
    const { client, deps } = await setup();
    client.detailAnswers.push({ kind: 'needs_supplier' });
    const result = await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: { supplierTaxId: '777777715' }, now });
    expect(result.status).toBe('checked');
    expect(client.detailRequests[1]!.request.vatNumber).toBe(777777715);
    client.detailAnswers.push({ kind: 'needs_supplier' });
    expect((await checked(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: {}, now })).reason).toBe('needs_supplier');
  });

  it('not connected: no call at all, and it says so', async () => {
    const { client, deps } = await setup({ connect: false });
    expect(await checkAllocation(deps, { organizationId: 'p1', customerVatNumber: 199999996, allocationNumber: '245024664', expected: {}, now })).toBe('not_connected');
    expect(client.detailRequests).toHaveLength(0);
  });
});

/** A check on a connected profile: its result, never `not_connected`. */
async function checked(...args: Parameters<typeof checkAllocation>) {
  const result = await checkAllocation(...args);
  if (result === 'not_connected') throw new Error('expected a connected profile');
  return result;
}
