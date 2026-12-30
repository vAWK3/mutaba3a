import { describe, expect, it } from 'vitest';
import { me, profile } from '../../__tests__/harness';
import { COUNTRY_LAYERS, IN_ISRAEL, IN_JORDAN, IN_PALESTINE, IN_UK, UNCONFIRMED, coreRules } from '../../__tests__/countryFixtures';
import type { Me, Receivable } from '../../api/client';
import { employeesOpen } from '../../pages/employees/employeeRules';
import { stepsFor } from '../../pages/invoicing/setupSteps';
import { topicsFor } from '../../support/categories';
import { quickEntriesFor, type QuickEntryFacts } from '../../shell/quickEntries';
import { collectionsFor } from '../collectionRules';
import { isSettleable } from '../incomeAffordances';
import { targetOf } from '../getStarted';
import { ownEntryTypes } from '../issueFirst';
import { billingAddressDue, offers, rulesOfCountry, someBusinessOffers } from '../jurisdiction';
import { EMPTY_TRANSFER_FORM, TYPED_BANK, transferFields, transferFormErrors, transferFormFor } from '../transferRules';
import { billingDetailsBody, EMPTY_BILLING_ADDRESS, missingBillingFields, newBusinessAddress } from '../billingAddressForm';

/** MUT-2420 (ADR-785): what a country brings shows only where it applies; a server that says nothing changes nothing. */
const business = (jurisdiction?: typeof IN_UK) => profile({ owned: true, type: 'BUSINESS', writerOfRecord: null, ...(jurisdiction ? { jurisdiction } : {}) });
const everyone = [['a server that says nothing', undefined, true], ['Israel', IN_ISRAEL, true], ['not confirmed yet', UNCONFIRMED, true], ['Palestine', IN_PALESTINE, false], ['Jordan', IN_JORDAN, false], ['the United Kingdom', IN_UK, false]] as const;

describe.each(everyone)('%s', (_name, jurisdiction, shown) => {
  const p = business(jurisdiction);
  const withPayroll = me([p]);
  withPayroll.user.features = ['payroll'];
  it(`payroll ${shown}`, () => expect(employeesOpen(withPayroll, p)).toBe(shown));
  it(`collections ${shown}`, () => expect(collectionsFor(p, ['collections', 'customer_reminders'])).toBe(shown));
  it(`the Tax Authority step ${shown}`, () => expect(stepsFor(p).includes('taxAuthority')).toBe(shown));
  it(`the bank list ${shown}`, () => expect(transferFormFor(p, EMPTY_TRANSFER_FORM).bank === TYPED_BANK).toBe(!shown));
  it(`the allocation number check ${shown}`, () => {
    const facts: QuickEntryFacts = { submitter: false, business: true, clearance: offers(p, 'CLEARANCE'), recordsReceived: true, writesExpenses: true, issues: true, invoiceInbox: true, cheques: true, statements: true };
    expect(quickEntriesFor(facts).includes('allocation_check')).toBe(shown);
  });
  it(`the plan's Tax Authority line and the support topic ${shown}`, () => {
    expect(someBusinessOffers(me([p]), 'CLEARANCE')).toBe(shown);
    expect(topicsFor(me([p])).includes('tax_authority')).toBe(shown);
  });
  it(`the Tax Authority step opens this business ${shown}`, () => {
    const issuer = me([p]);
    issuer.user.features = ['invoicing'];
    const context = { me: issuer, profile: p, hasGuide: () => false };
    expect(targetOf({ id: 'tax_authority', done: false }, context) !== null).toBe(shown);
  });
  it('an invoice in dollars is payable only where no country names the currency', () => {
    const owed = { origin: 'ISSUED_DOCUMENT', currency: 'USD', status: 'OPEN' } as unknown as Receivable;
    expect(isSettleable(owed, p)).toBe(!shown);
    expect(isSettleable({ ...owed, currency: 'ILS' }, p)).toBe(true);
  });
});

it('what is the person’s shows while one of their businesses has it; a personal profile is no business', () => {
  const personal = profile({ owned: true, type: 'PERSONAL', business: false });
  expect(someBusinessOffers(me([business(IN_JORDAN), business(IN_ISRAEL)]), 'CLEARANCE')).toBe(true);
  expect(someBusinessOffers(me([business(IN_JORDAN), personal]), 'CLEARANCE')).toBe(false);
  expect(someBusinessOffers(me([personal]), 'CLEARANCE')).toBe(true);
  expect(topicsFor(null)).toContain('tax_authority');
  const accountant = me([personal]);
  expect(topicsFor({ ...accountant, user: { ...accountant.user, roles: { accountant: true } } } as Me)).toContain('tax_authority');
});

it('an owner is asked for the billing address until it is confirmed', () => {
  expect(billingAddressDue(business(UNCONFIRMED))).toBe(true);
  expect(billingAddressDue(business(IN_UK))).toBe(false);
  expect(billingAddressDue(business())).toBe(false);
  expect(billingAddressDue({ ...business(UNCONFIRMED), owned: false })).toBe(false);
});

it('what a country would bring is known before the business is added', () => {
  const m = { countryLayers: COUNTRY_LAYERS } as unknown as Me;
  expect(rulesOfCountry(m, '')).toBeNull();
  expect(rulesOfCountry(m, 'IL')?.currency).toBe('ILS');
  expect(rulesOfCountry(m, 'IL')?.offers('CLEARANCE')).toBe(true);
  expect(rulesOfCountry(m, 'GB')?.currency).toBeNull();
  expect(rulesOfCountry(m, 'GB')?.offers('CLEARANCE')).toBe(false);
});

it('an entry becomes what the rules say: an invoice when owed, a receipt when received', () => {
  expect(ownEntryTypes(coreRules())).toEqual({ owed: ['TAX_INVOICE'], received: ['RECEIPT'] });
  expect(ownEntryTypes(undefined)).toBeUndefined();
});

describe('a bank account without a bank list', () => {
  const form = { ...EMPTY_TRANSFER_FORM, bank: TYPED_BANK, bankName: 'LHV', account: '123456789012' };
  it('needs the bank’s name and the account number, no branch', () => {
    expect(transferFormErrors({ ...EMPTY_TRANSFER_FORM, bank: TYPED_BANK })).toEqual({ bankName: true, account: true });
    expect(transferFormErrors(form)).toEqual({});
  });
  it('sends the name and never a bank code', () => expect(transferFields(form)).toMatchObject({ bankCode: null, bankName: 'LHV', branchCode: null, accountNumber: '123456789012' }));
});

describe('the billing address', () => {
  const full = { ...EMPTY_BILLING_ADDRESS, country: 'GB', legalName: ' Northwind Ltd ', line1: '1 High St', city: 'London' };
  it('asks for the country, the name, the address and the city', () => {
    expect(missingBillingFields(EMPTY_BILLING_ADDRESS)).toEqual(['country', 'legalName', 'line1', 'city']);
    expect(missingBillingFields(full)).toEqual([]);
  });
  it('sends the optional fields only when they are typed', () => {
    expect(billingDetailsBody(full)).toEqual({ country: 'GB', legalName: 'Northwind Ltd', line1: '1 High St', city: 'London' });
    expect(newBusinessAddress({ ...full, postalCode: 'N1', taxNumber: 'GB1' })).toEqual({
      address: { line1: '1 High St', city: 'London', country: 'GB', postalCode: 'N1' },
      billingDetails: { country: 'GB', legalName: 'Northwind Ltd', line1: '1 High St', city: 'London', postalCode: 'N1', taxNumber: 'GB1' },
    });
  });
});
