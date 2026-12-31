import { describe, it, expect } from 'vitest';
import type { HostedProfile, Payment, Receivable } from '../../api/client';
import { bookkeeperMoney, partnerMoney, profile } from '../../__tests__/harness';
import { payment, receivable } from '../../pages/__tests__/fixtures';
import { canAddClient, canCreditOwed, canOpenOwed, canOpenPayment, canRedateOwed, canRedatePayment, canReversePayment, incomeAffordancesFor, isSettleable, isCancelledOwed, cancelledRest, canWriteOff, redateAffordancesFor } from '../incomeAffordances';

const PERSONAL_RULES = { received: true, owed: true, customer: 'optional' } as const;
const MALAFAT_RULES = { received: true, owed: false, customer: 'linked-required' } as const;
const PERSONAL_ACCESS = { payments: 'read-write', capture: 'read-write', expenses: 'read-write' } as const;

function personal(overrides: Partial<HostedProfile> = {}): HostedProfile {
  return profile({ writerOfRecord: null, isPersonalDefault: true, owned: true, type: 'PERSONAL', access: { ...PERSONAL_ACCESS }, income: { ...PERSONAL_RULES }, ...overrides });
}

describe('incomeAffordancesFor (MUT-133 D-gate)', () => {
  it('offers both kinds and settling on the signed-in user\'s own personal profile', () => {
    expect(incomeAffordancesFor(personal())).toEqual({ kinds: ['received', 'owed'], customer: 'optional', owedNeedsMatter: false, canSettle: true });
  });

  it('MUT-712: a Malafat firm follows the role the server published: Partner Owed and Received, Bookkeeper Received and settling, Submitter nothing', () => {
    expect(incomeAffordancesFor(profile({ ...partnerMoney }))).toEqual({ kinds: ['received', 'owed'], customer: 'linked-or-none', owedNeedsMatter: true, canSettle: true });
    expect(incomeAffordancesFor(profile({ ...bookkeeperMoney }))).toEqual({ kinds: ['received'], customer: 'linked-or-none', owedNeedsMatter: true, canSettle: true });
    expect(incomeAffordancesFor(profile())).toEqual({ kinds: [], customer: 'linked-or-none', owedNeedsMatter: true, canSettle: false });
  });

  it('MUT-712: a Malafat firm lets a Bookkeeper re-date and reverse a payment any app made, never credit or re-date an Owed', () => {
    const book = profile({ ...bookkeeperMoney });
    const partner = profile({ ...partnerMoney });
    const theirs = payment('p9', 'c1', { origin: 'integration', capturedBy: null }) as Payment;
    expect(canReversePayment(book, theirs)).toBe(true);
    expect(canRedatePayment(book, theirs, 'u-me')).toBe(true);
    const owedRow = { ...receivable('r1', 'c1', 'p1', '100.00', 'DUE'), origin: 'ADJUSTMENT', capturedByUserId: 'u-other' } as Receivable;
    expect(canRedateOwed(book, owedRow, 'u-me')).toBe(false);
    expect(canCreditOwed(book, owedRow)).toBe(false);
    expect(canRedateOwed(partner, owedRow, 'u-me')).toBe(true);
    expect(canCreditOwed(partner, owedRow)).toBe(true);
    expect(canReversePayment(profile(), theirs)).toBe(false);
  });

  it('offers both kinds and settling on a business profile the user created (MUT-182)', () => {
    const business = personal({ isPersonalDefault: false, owned: true, type: 'BUSINESS' });
    expect(incomeAffordancesFor(business)).toEqual({ kinds: ['received', 'owed'], customer: 'optional', owedNeedsMatter: false, canSettle: true });
  });

  it('offers nothing on a writable profile the user does not own, such as a writer-null firm (ADR-066)', () => {
    const firm = personal({ isPersonalDefault: false, owned: false, type: null });
    expect(incomeAffordancesFor(firm).kinds).toEqual([]);
    expect(incomeAffordancesFor(firm).canSettle).toBe(false);
  });

  it('gates Add on capture access and settling on payments access', () => {
    expect(incomeAffordancesFor(personal({ access: { ...PERSONAL_ACCESS, capture: 'read' } })).kinds).toEqual([]);
    const noPayments = incomeAffordancesFor(personal({ access: { ...PERSONAL_ACCESS, payments: 'read' } }));
    expect(noPayments.kinds).toEqual(['received', 'owed']);
    expect(noPayments.canSettle).toBe(false);
  });

  it('follows the published rules: no Owed means no Owed kind and nothing to settle', () => {
    const receivedOnly = incomeAffordancesFor(personal({ income: { received: true, owed: false, customer: 'optional' } }));
    expect(receivedOnly).toEqual({ kinds: ['received'], customer: 'optional', owedNeedsMatter: false, canSettle: false });
  });
});

describe('isSettleable', () => {
  const adjustment = (status: string, outstanding = '100.00'): Receivable => ({ ...receivable('r1', 'c1', 'p1', outstanding, status), origin: 'ADJUSTMENT' });

  it('accepts an open entry captured through /v1/income', () => {
    for (const status of ['PENDING', 'DUE', 'OVERDUE', 'PARTIALLY_PAID']) expect(isSettleable(adjustment(status))).toBe(true);
  });

  it('refuses a paid or void entry, and anything Malafat posted (the server would answer 404)', () => {
    expect(isSettleable(adjustment('PAID', '0.00'))).toBe(false);
    expect(isSettleable(adjustment('VOID'))).toBe(false);
    expect(isSettleable({ ...adjustment('DUE'), origin: 'INSTALLMENT' })).toBe(false);
    expect(isSettleable({ ...adjustment('DUE'), origin: 'RETAINER_CHARGE' })).toBe(false);
  });
});

describe('canRedateOwed (MUT-224)', () => {
  const VIEWER = 'u-me';
  const owed = (status = 'DUE'): Receivable => ({ ...receivable('r1', 'c1', 'p1', '100.00', status), origin: 'ADJUSTMENT', capturedByUserId: VIEWER });

  it('refuses an entry someone else captured, as on a profile shared with a partner (MUT-373)', () => {
    expect(canRedateOwed(personal(), { ...owed(), capturedByUserId: 'u-partner' }, VIEWER)).toBe(false);
    expect(canRedateOwed(personal(), { ...owed(), capturedByUserId: null }, VIEWER)).toBe(false);
  });

  it('offers it for an Owed entry on a profile the user owns, open or settled', () => {
    expect(canRedateOwed(personal(), owed(), VIEWER)).toBe(true);
    expect(canRedateOwed(personal(), owed('PAID'), VIEWER)).toBe(true);
  });

  it('refuses a void entry, anything Malafat posted, a profile without capture write, and any profile the user does not own', () => {
    expect(canRedateOwed(personal(), owed('VOID'), VIEWER)).toBe(false);
    expect(canRedateOwed(personal(), { ...owed(), origin: 'INSTALLMENT' }, VIEWER)).toBe(false);
    expect(canRedateOwed(personal({ access: { ...PERSONAL_ACCESS, capture: 'read' } }), owed(), VIEWER)).toBe(false);
    expect(canRedateOwed(personal({ owned: false }), owed(), VIEWER)).toBe(false);
    expect(canRedateOwed(personal({ owned: false, writerOfRecord: 'MALAFAT', income: { ...MALAFAT_RULES } }), owed(), VIEWER)).toBe(false);
  });
});

describe('canRedatePayment (MUT-224)', () => {
  const ME = 'u-me';
  const mine = (over: Partial<Payment> = {}): Payment => ({ ...payment('p1', 'PAY-2026-0001'), origin: 'capture', status: 'POSTED', capturedBy: { userId: ME, displayName: 'Me' }, ...over });

  it("offers it for the user's own posted capture on a profile they own, settle payments included", () => {
    expect(canRedatePayment(personal(), mine(), ME)).toBe(true);
    expect(canRedatePayment(personal(), mine({ allocated: '585.00', unallocated: '0.00' }), ME)).toBe(true);
  });

  it("refuses an undone payment, Malafat's payment, someone else's capture, no payments write, and a profile the user does not own", () => {
    expect(canRedatePayment(personal(), mine({ status: 'REVERSED' }), ME)).toBe(false);
    expect(canRedatePayment(personal(), mine({ origin: 'integration', capturedBy: null }), ME)).toBe(false);
    expect(canRedatePayment(personal(), mine({ capturedBy: { userId: 'u-other', displayName: 'Rami' } }), ME)).toBe(false);
    expect(canRedatePayment(personal({ access: { ...PERSONAL_ACCESS, payments: 'read' } }), mine(), ME)).toBe(false);
    // MUT-712: a Malafat firm is by role; with no payments write published (a Submitter) it is closed.
    expect(canRedatePayment(personal({ owned: false, writerOfRecord: 'MALAFAT', access: { ...PERSONAL_ACCESS, payments: 'read' }, income: { ...MALAFAT_RULES } }), mine(), ME)).toBe(false);
  });
});

describe('redateAffordancesFor (MUT-224)', () => {
  it('offers both drawers on a profile the user owns, each on its own access row', () => {
    expect(redateAffordancesFor(personal())).toEqual({ owed: true, payments: true });
    expect(redateAffordancesFor(personal({ access: { ...PERSONAL_ACCESS, capture: 'read' } }))).toEqual({ owed: false, payments: true });
    expect(redateAffordancesFor(personal({ access: { ...PERSONAL_ACCESS, payments: 'read' } }))).toEqual({ owed: true, payments: false });
  });

  it('offers neither on a Malafat-fed profile or a firm the user does not own', () => {
    expect(redateAffordancesFor(profile())).toEqual({ owed: false, payments: false });
    expect(redateAffordancesFor(personal({ owned: false }))).toEqual({ owed: false, payments: false });
  });
});

describe('canAddClient (MUT-286)', () => {
  it('lets the owner add a client on their personal or business profile', () => {
    expect(canAddClient(personal())).toBe(true);
    expect(canAddClient(personal({ isPersonalDefault: false, type: 'BUSINESS' }))).toBe(true);
  });

  it('never on a Malafat-fed profile: Malafat writes its clients', () => {
    expect(canAddClient(profile({ writerOfRecord: 'MALAFAT', owned: false }))).toBe(false);
  });

  it('never on a writer-null firm the person does not own (ADR-066)', () => {
    expect(canAddClient(personal({ owned: false, isPersonalDefault: false, type: null }))).toBe(false);
  });
});

describe('the lapse gate (MUT-361)', () => {
  it('a profile that is not writable offers no income write, settle, re-date or new client', async () => {
    const { incomeAffordancesFor, redateAffordancesFor, canAddClient } = await import('../incomeAffordances');
    const owned = personal();
    expect(incomeAffordancesFor(owned, false)).toEqual({ kinds: [], customer: 'optional', owedNeedsMatter: false, canSettle: false });
    expect(redateAffordancesFor(owned, false)).toEqual({ owed: false, payments: false });
    expect(canAddClient(owned, false)).toBe(false);
    expect(canAddClient(owned, true)).toBe(true);
  });
});

describe('corrections (MUT-453)', () => {
  const ME = 'user-me';
  const recorded = (over: Partial<Payment> = {}): Payment => ({ ...payment('p1', 'PAY-2026-0001'), origin: 'capture', status: 'POSTED', capturedBy: { userId: 'partner', displayName: 'Partner' }, ...over });
  const owed = (over: Partial<Receivable> = {}): Receivable => ({ ...receivable('r1', 'c1', 'p1', '100.00', 'DUE'), origin: 'ADJUSTMENT', capturedByUserId: 'partner', ...over });
  const malafat = profile({ writerOfRecord: 'MALAFAT', isPersonalDefault: false, owned: false, access: { payments: 'read', capture: 'read-write' }, income: { ...MALAFAT_RULES } });
  const firm = personal({ isPersonalDefault: false, owned: false, type: null });

  it('reverses any payment a person recorded on an owned profile, a partner’s included; never twice', () => {
    expect(canReversePayment(personal(), recorded())).toBe(true);
    expect(canReversePayment(personal(), recorded({ status: 'REVERSED' }))).toBe(false);
    expect(canReversePayment(personal(), recorded({ origin: 'integration' }))).toBe(false);
  });

  it('credits an Owed a person recorded while something is left', () => {
    expect(canCreditOwed(personal(), owed())).toBe(true);
    expect(canCreditOwed(personal(), owed({ status: 'PARTIALLY_PAID', outstanding: '40.00' }))).toBe(true);
    expect(canCreditOwed(personal(), owed({ status: 'PAID', outstanding: '0.00' }))).toBe(false);
    expect(canCreditOwed(personal(), owed({ status: 'VOID' }))).toBe(false);
    expect(canCreditOwed(personal(), owed({ origin: 'INSTALLMENT' }))).toBe(false);
  });

  it('offers neither on a Malafat-fed profile, a firm nobody owns (ADR-066), without payments access, or when lapsed', () => {
    for (const p of [malafat, firm, personal({ access: { ...PERSONAL_ACCESS, payments: 'read' } })]) {
      expect(canReversePayment(p, recorded())).toBe(false);
      expect(canCreditOwed(p, owed())).toBe(false);
    }
    expect(canReversePayment(personal(), recorded(), false)).toBe(false);
    expect(canCreditOwed(personal(), owed(), false)).toBe(false);
  });

  it('opens a payment or an Owed when its date can change, it can be corrected, or to show what happened to it', () => {
    expect(canOpenPayment(personal(), recorded(), ME)).toBe(true);
    expect(canOpenPayment(personal(), recorded({ status: 'REVERSED', reversalReason: 'Wrong job' }), ME)).toBe(true);
    expect(canOpenPayment(personal(), recorded({ status: 'REVERSED', reversalReason: 'capture_undo' }), ME)).toBe(false);
    expect(canOpenPayment(personal(), recorded({ origin: 'integration' }), ME)).toBe(false);
    expect(canOpenPayment(malafat, recorded(), ME)).toBe(false);
    expect(canOpenOwed(personal(), owed({ status: 'PAID', outstanding: '0.00' }), ME)).toBe(true);
    expect(canOpenOwed(personal(), owed({ status: 'VOID' }), ME)).toBe(false);
    expect(canOpenOwed(personal(), owed({ origin: 'INSTALLMENT' }), ME)).toBe(false);
  });

  it('reads Cancelled when everything was credited and nothing paid', () => {
    expect(isCancelledOwed(owed({ status: 'PAID', paid: '0.00', credited: '1170.00', gross: '1170.00', outstanding: '0.00' }))).toBe(true);
    expect(isCancelledOwed(owed({ status: 'PAID', paid: '170.00', credited: '1000.00', gross: '1170.00', outstanding: '0.00' }))).toBe(false);
    expect(isCancelledOwed(owed({ credited: '100.00' }))).toBe(false);
  });

  it('names the cancelled rest only when part was paid and nothing is left (MUT-455)', () => {
    const rest = (o: Parameters<typeof owed>[0]) => cancelledRest(owed({ status: 'PAID', gross: '1170.00', outstanding: '0.00', ...o }));
    expect(rest({ paid: '870.00', credited: '300.00' })).toBe('300.00');
    expect(rest({ paid: '0.00', credited: '1170.00' })).toBeNull();
    expect(rest({ paid: '1170.00', credited: '0.00' })).toBeNull();
    expect(rest({ paid: '500.00', credited: '300.00', status: 'PARTIALLY_PAID', outstanding: '370.00' })).toBeNull();
    expect(rest({ paid: '870.00', credited: '300.00', writtenOff: { at: '2026-11-01T00:00:00Z' } as never })).toBeNull();
  });
});

describe('a Malafat firm whose money MTB3A owns (MUT-2786, ADR-815)', () => {
  const firm = { writerOfRecord: null, managedInMalafat: true, moneyInMtb3a: true, access: { ...PERSONAL_ACCESS }, income: { ...PERSONAL_RULES } } as const;
  const partner = profile({ ...firm, owned: true, role: 'OWNER' });
  const bookkeeper = profile({ ...firm, owned: false, role: 'BOOKKEEPER' });
  const installment = { ...receivable('r1', 'c1', 'p1', '100.00', 'DUE'), origin: 'INSTALLMENT', capturedByUserId: null } as Receivable;
  const owed = { ...installment, origin: 'ADJUSTMENT', capturedByUserId: 'u-other' } as Receivable;

  it('pays an installment or a retainer charge, and only here', () => {
    expect(isSettleable(installment, partner)).toBe(true);
    expect(isSettleable({ ...installment, origin: 'RETAINER_CHARGE' } as Receivable, bookkeeper)).toBe(true);
    expect(isSettleable({ ...installment, status: 'PAID' } as Receivable, partner)).toBe(false);
    expect(isSettleable(installment, profile({ ...partnerMoney }))).toBe(false);
    expect(isSettleable(installment, personal())).toBe(false);
  });

  it('a partner credits and writes it off; a bookkeeper only opens it to record its payment', () => {
    expect(canCreditOwed(partner, installment)).toBe(true);
    expect(canCreditOwed(bookkeeper, installment)).toBe(false);
    expect(canWriteOff(partner)).toBe(true);
    expect(canWriteOff(bookkeeper)).toBe(false);
    expect(canOpenOwed(bookkeeper, installment, 'u-me')).toBe(true);
    expect(canOpenOwed(bookkeeper, { ...installment, status: 'PAID' } as Receivable, 'u-me')).toBe(false);
  });

  it('its date is its agreement’s; an Owed is a partner’s to re-date, a bookkeeper’s only when they recorded it', () => {
    expect(canRedateOwed(partner, installment, 'u-me')).toBe(false);
    expect(canRedateOwed(partner, owed, 'u-me')).toBe(true);
    expect(canRedateOwed(bookkeeper, owed, 'u-me')).toBe(false);
    expect(canRedateOwed(bookkeeper, { ...owed, capturedByUserId: 'u-me' } as Receivable, 'u-me')).toBe(true);
  });

  it('both re-date and reverse a payment Malafat made', () => {
    const theirs = payment('p9', 'c1', { origin: 'integration', capturedBy: null }) as Payment;
    for (const who of [partner, bookkeeper]) {
      expect(canReversePayment(who, theirs)).toBe(true);
      expect(canRedatePayment(who, theirs, 'u-me')).toBe(true);
      expect(canOpenPayment(who, theirs, 'u-me')).toBe(true);
    }
  });
});
