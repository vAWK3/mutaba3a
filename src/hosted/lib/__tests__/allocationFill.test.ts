import { describe, expect, it } from 'vitest';
import { applyReported, expectedFromValues, fillFromCheck, rateOfInvoice, type AllocationInvoice } from '../allocationFill';
import { problemLine } from '../allocationProblem';
import { emptyExpenseValues } from '../../components/expenseForm/useHostedExpenseForm';

/** MUT-574: what the check compares and fills. Never overwrites a typed field. */

const invoice: AllocationInvoice = {
  allocationNumber: '245024664',
  supplierTaxId: '516123452',
  supplierName: 'Acme Digital Ltd.',
  vendorId: null,
  invoiceType: 305,
  referenceNumber: null,
  invoiceDate: '2026-09-02',
  currency: 'ILS',
  amountMinor: '708000',
  netMinor: '600000',
  vatMinor: '108000',
};
const empty = { ...emptyExpenseValues('Asia/Jerusalem') };

describe('expectedFromValues', () => {
  it('sends only what was typed', () => {
    expect(expectedFromValues(empty)).toEqual({});
  });

  it('sends the amount in minor units only for ILS, with its currency', () => {
    expect(expectedFromValues({ ...empty, amount: '7080', currency: 'ILS' })).toEqual({ currency: 'ILS', amountMinor: '708000' });
    expect(expectedFromValues({ ...empty, amount: '7080', currency: 'USD' })).toEqual({ currency: 'USD' });
  });

  it('sends the VAT split of the typed amount and rate', () => {
    const expected = expectedFromValues({ ...empty, amount: '7080', currency: 'ILS', vatTreatment: 'STANDARD_RATED', vatRate: '18' });
    expect(expected).toMatchObject({ amountMinor: '708000', netMinor: '600000', vatMinor: '108000' });
  });

  it('counts the date only when the person set it, and the supplier number when the entry has one', () => {
    expect(expectedFromValues({ ...empty, occurredAt: '2026-09-02' })).toEqual({});
    expect(expectedFromValues({ ...empty, occurredAt: '2026-09-02' }, { dateTyped: true, supplierTaxId: '516123452' })).toEqual({ occurredOn: '2026-09-02', supplierTaxId: '516123452' });
  });
});

describe('fillFromCheck', () => {
  it('fills every empty field from the reported invoice', () => {
    const { values, filled } = fillFromCheck(empty, invoice);
    expect(values).toMatchObject({ vendor: 'Acme Digital Ltd.', occurredAt: '2026-09-02', amount: '7080.00', currency: 'ILS', vatTreatment: 'STANDARD_RATED', vatRate: '18' });
    expect(filled).toEqual(['vendor', 'occurredAt', 'amount', 'vat']);
  });

  it('leaves a typed vendor, date and amount as they are', () => {
    const typed = { ...empty, vendor: 'My shop', occurredAt: '2026-08-01', amount: '100', currency: 'ILS' as const };
    const { values, filled } = fillFromCheck(typed, invoice, { dateTyped: true });
    expect(values).toMatchObject({ vendor: 'My shop', occurredAt: '2026-08-01', amount: '100', currency: 'ILS' });
    expect(filled).toEqual(['vat']);
  });

  it('does not touch a typed amount in another currency or add VAT to it', () => {
    const { values, filled } = fillFromCheck({ ...empty, amount: '50', currency: 'USD' }, invoice);
    expect(values).toMatchObject({ amount: '50', currency: 'USD', vatTreatment: '' });
    expect(filled).not.toContain('amount');
    expect(filled).not.toContain('vat');
  });

  it('keeps a VAT treatment the person chose', () => {
    const { values } = fillFromCheck({ ...empty, vatTreatment: 'EXEMPT' }, invoice);
    expect(values.vatTreatment).toBe('EXEMPT');
  });
});

describe('rateOfInvoice', () => {
  it('rounds the rate to basis points', () => {
    expect(rateOfInvoice({ netMinor: '600000', vatMinor: '108000' })).toBe(1800);
    expect(rateOfInvoice({ netMinor: '85470', vatMinor: '14530' })).toBe(1700);
  });

  it('is null unless both are above zero', () => {
    expect(rateOfInvoice({ netMinor: '600000', vatMinor: '0' })).toBeNull();
    expect(rateOfInvoice({ netMinor: null, vatMinor: '108000' })).toBeNull();
  });
});

describe('applyReported (Use it)', () => {
  it('sets the field the mismatch names from the reported invoice', () => {
    expect(applyReported(invoice, 'amount')).toEqual({ amount: '7080.00', currency: 'ILS' });
    expect(applyReported(invoice, 'date')).toEqual({ occurredAt: '2026-09-02' });
    expect(applyReported(invoice, 'vat')).toEqual({ vatTreatment: 'STANDARD_RATED', vatRate: '18' });
    expect(applyReported({ ...invoice, supplierName: null }, 'issuer')).toBeNull();
  });
});

describe('problemLine', () => {
  const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}:${JSON.stringify(vars)}` : key);

  it('says nothing for a checked answer or none', () => {
    expect(problemLine(t, { status: 'checked', fields: [] }, 'en')).toBeNull();
    expect(problemLine(t, null, 'en')).toBeNull();
  });

  it('names the fields of a mismatch and says Couldn\'t check for the rest', () => {
    expect(problemLine(t, { status: 'mismatch', fields: ['amount', 'vat'] }, 'en')).toContain('hosted.allocationCheck.amount, hosted.allocationCheck.vat');
    expect(problemLine(t, { status: 'couldnt_check', fields: [] }, 'en')).toBe('hosted.allocationCheck.couldnt');
  });
});
