import { describe, expect, it } from 'vitest';
import type { PaymentAccountRecord, PayMethodKind, PayMethodRecord } from '../../repositories/ports.js';
import { daysSinceSentBucket, payPageOpenThrottle } from '../events.js';
import { factsFrom, isComplete, publicPayMethodOf, resolvePayMethods, servedPayMethods, snapshotOf, type PayFacts } from '../resolve.js';
import { checkedLine, checkedPayLink, maskedNumber, OLD_LINKS_SHOW_NONE, PAY_DETAILS_WINDOW_DAYS, payDetailsOpen, payDetailsUntilFrom } from '../rules.js';

/**
 * MUT-2274: the resolver (send > customer > business, live and complete only, the business's order), the page's reader
 * (snapshot ∩ live now, bank and link only inside the window), the payment link's checks and the beacon's helpers.
 */
const T0 = new Date('2026-12-18T10:00:00Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(T0.getTime() + days * DAY);

const ACCOUNT: PaymentAccountRecord = {
  id: 'acc-1', organizationId: 'org', kind: 'BANK', label: null, tail: '4417', bankCode: '12', currency: 'ILS', isDefault: true, bankName: null,
  branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417', onDocuments: true, archivedAt: null,
  createdByUserId: null, version: 1, createdAt: T0, updatedAt: T0,
};

let seq = 0;
function method(kind: PayMethodKind, over: Partial<PayMethodRecord> = {}): PayMethodRecord {
  return {
    id: `${kind.toLowerCase()}-${++seq}`, organizationId: 'org', kind, position: seq, onByDefault: true,
    paymentAccountId: kind === 'BANK_TRANSFER' ? ACCOUNT.id : null, url: kind === 'PAY_LINK' ? 'https://pay.example.test/haddad' : null,
    chequePayee: null, officeHours: null, bankSharedConfirmedAt: kind === 'BANK_TRANSFER' ? T0 : null, bankSharedConfirmedByUserId: null,
    archivedAt: null, createdAt: T0, updatedAt: T0, ...over,
  };
}

const FACTS: PayFacts = { legalName: 'Haddad Studio Ltd.', phone: '04-6012345', address: 'Main St 1', city: 'Nazareth', printedAccount: ACCOUNT };

describe('resolvePayMethods (at a send)', () => {
  const bank = method('BANK_TRANSFER', { position: 0 });
  const phone = method('PHONE', { position: 1 });
  const cash = method('CASH', { position: 2, onByDefault: false });
  const link = method('PAY_LINK', { position: 3 });
  const all = [link, cash, phone, bank];

  it('falls back business on-by-default, in the business order', () => {
    expect(resolvePayMethods({ customer: null, methods: all, facts: FACTS })).toEqual([bank.id, phone.id, link.id]);
  });

  it('a customer choice wins over the business, the send over both; an empty choice shows none', () => {
    expect(resolvePayMethods({ customer: [cash.id, phone.id], methods: all, facts: FACTS })).toEqual([phone.id, cash.id]);
    expect(resolvePayMethods({ requested: [link.id], customer: [cash.id], methods: all, facts: FACTS })).toEqual([link.id]);
    expect(resolvePayMethods({ requested: [], customer: [cash.id], methods: all, facts: FACTS })).toEqual([]);
    expect(resolvePayMethods({ requested: null, customer: [], methods: all, facts: FACTS })).toEqual([]);
  });

  it('drops unknown, archived and incomplete ways', () => {
    const archived = method('CHEQUE', { position: 4, archivedAt: T0 });
    const noPhone = { ...FACTS, phone: null };
    expect(resolvePayMethods({ customer: ['nope', archived.id, phone.id], methods: [...all, archived], facts: noPhone })).toEqual([]);
    expect(resolvePayMethods({ customer: null, methods: all, facts: { ...FACTS, printedAccount: null } })).toEqual([phone.id, link.id]);
  });
});

describe('completeness', () => {
  it('bank needs the printed account it was turned on for, and the consent', () => {
    expect(isComplete(method('BANK_TRANSFER'), FACTS)).toBe(true);
    expect(isComplete(method('BANK_TRANSFER', { paymentAccountId: 'acc-old' }), FACTS)).toBe(false);
    expect(isComplete(method('BANK_TRANSFER', { bankSharedConfirmedAt: null }), FACTS)).toBe(false);
    expect(isComplete(method('BANK_TRANSFER'), { ...FACTS, printedAccount: null })).toBe(false);
  });

  it('phone and office read Business details; cheque and cash always show', () => {
    expect(isComplete(method('PHONE'), { ...FACTS, phone: null })).toBe(false);
    expect(isComplete(method('OFFICE'), { ...FACTS, address: null })).toBe(false);
    expect(isComplete(method('CHEQUE'), FACTS)).toBe(true);
    expect(isComplete(method('CASH'), FACTS)).toBe(true);
  });

  it('facts: Business details first, else the profile; blanks are missing; only a live printed BANK account counts', () => {
    const org = { name: 'Haddad Studio', addressLine1: 'Old Rd 2', city: 'Haifa' };
    expect(factsFrom(org, null, [])).toEqual({ legalName: 'Haddad Studio', phone: null, address: 'Old Rd 2', city: 'Haifa', printedAccount: null });
    expect(factsFrom(org, { legalName: 'Haddad Ltd.', phone: ' ', address: 'Main St 1', city: 'Nazareth' }, [ACCOUNT])).toEqual({ legalName: 'Haddad Ltd.', phone: null, address: 'Main St 1', city: 'Nazareth', printedAccount: ACCOUNT });
    expect(factsFrom(org, null, [{ ...ACCOUNT, onDocuments: false }, { ...ACCOUNT, kind: 'CARD' }]).printedAccount).toBeNull();
  });
});

describe('what a way shows', () => {
  it('only its own fields; the cheque payee defaults to the legal name; masked keeps the last 4', () => {
    expect(publicPayMethodOf(method('BANK_TRANSFER'), FACTS)).toEqual({ kind: 'BANK_TRANSFER', bankCode: '12', bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417' });
    expect(publicPayMethodOf(method('BANK_TRANSFER'), FACTS, true)).toMatchObject({ accountNumber: '••4417', iban: '••4417' });
    expect(publicPayMethodOf(method('CHEQUE'), FACTS)).toEqual({ kind: 'CHEQUE', payee: 'Haddad Studio Ltd.' });
    expect(publicPayMethodOf(method('CHEQUE', { chequePayee: 'R. Saleh' }), FACTS)).toEqual({ kind: 'CHEQUE', payee: 'R. Saleh' });
    expect(publicPayMethodOf(method('OFFICE', { officeHours: 'Sun–Thu 9–17' }), FACTS)).toEqual({ kind: 'OFFICE', address: 'Main St 1', city: 'Nazareth', hours: 'Sun–Thu 9–17' });
    expect(publicPayMethodOf(method('PHONE'), FACTS)).toEqual({ kind: 'PHONE', phone: '04-6012345' });
    expect(publicPayMethodOf(method('CASH'), FACTS)).toEqual({ kind: 'CASH' });
    expect(publicPayMethodOf(method('PHONE'), { ...FACTS, phone: null })).toBeNull();
  });
});

describe('servedPayMethods (the public page)', () => {
  const bank = method('BANK_TRANSFER', { position: 0 });
  const link = method('PAY_LINK', { position: 1 });
  const phone = method('PHONE', { position: 2 });
  const cash = method('CASH', { position: 3 });
  const methods = [cash, phone, link, bank];
  const sent = { payMethodIds: [bank.id, link.id, phone.id, cash.id], payDetailsUntil: payDetailsUntilFrom(T0) };
  const none = () => [] as string[];

  it('shows the snapshot in the business order, bank and link inside the window only', () => {
    expect(servedPayMethods({ link: sent, methods, facts: FACTS, now: at(1), fallback: none }).map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'CASH']);
    expect(servedPayMethods({ link: sent, methods, facts: FACTS, now: at(PAY_DETAILS_WINDOW_DAYS), fallback: none }).map((m) => m.kind)).toEqual(['PHONE', 'CASH']);
  });

  it('a way turned off since the send disappears at once; one turned on since is not there until the next send', () => {
    const later = method('CHEQUE', { position: 4 });
    expect(servedPayMethods({ link: sent, methods: [bank, link, phone, later], facts: FACTS, now: at(1), fallback: none }).map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'PHONE']);
    expect(servedPayMethods({ link: sent, methods: [bank, link, { ...phone, archivedAt: T0 }, cash], facts: FACTS, now: at(1), fallback: none }).map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PAY_LINK', 'CASH']);
  });

  it('a link never sent with ways to pay shows none (OLD_LINKS_SHOW_NONE), or follows now without bank details', () => {
    const old = { payMethodIds: null, payDetailsUntil: null };
    const served = servedPayMethods({ link: old, methods, facts: FACTS, now: at(1), fallback: () => [bank.id, phone.id] }).map((m) => m.kind);
    expect(served).toEqual(OLD_LINKS_SHOW_NONE ? [] : ['PHONE']);
    expect(snapshotOf({ payMethodIds: [phone.id] }, none)).toEqual([phone.id]);
  });
});

describe('rules', () => {
  it('the payment link is https only, with a host, no credentials, at most 300 characters', () => {
    expect(checkedPayLink('  https://pay.example.test/x?a=1 ')).toBe('https://pay.example.test/x?a=1');
    for (const bad of ['http://pay.example.test', 'javascript:alert(1)', 'data:text/html,hi', 'https://user:pw@pay.example.test', 'https://user@pay.example.test', `https://pay.example.test/${'a'.repeat(300)}`, 'https://pay .example.test', 'pay.example.test', '', null]) {
      expect(() => checkedPayLink(bad), String(bad)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', details: expect.objectContaining({ reason: 'PAY_LINK_INVALID' }) }));
    }
  });

  it('a line of text: trimmed, empty is null, one line, a cap', () => {
    expect(checkedLine('  Sun–Thu 9–17 ', 'officeHours', 80)).toBe('Sun–Thu 9–17');
    expect(checkedLine('   ', 'officeHours', 80)).toBeNull();
    expect(() => checkedLine('a\nb', 'officeHours', 80)).toThrow();
    expect(() => checkedLine('a'.repeat(81), 'officeHours', 80)).toThrow();
  });

  it('the window and the mask', () => {
    expect(payDetailsUntilFrom(T0)).toEqual(at(60));
    expect(payDetailsOpen(at(60), at(59))).toBe(true);
    expect(payDetailsOpen(at(60), at(60))).toBe(false);
    expect(payDetailsOpen(null, T0)).toBe(false);
    expect(maskedNumber('12 345 678')).toBe('••5678');
    expect(maskedNumber(null)).toBeNull();
  });
});

describe('the beacon helpers', () => {
  it('days since the send, bucketed', () => {
    const until = payDetailsUntilFrom(T0);
    expect(daysSinceSentBucket(null, T0)).toBe('unknown');
    expect(daysSinceSentBucket(until, at(0))).toBe('d0_1');
    expect(daysSinceSentBucket(until, at(5))).toBe('d2_7');
    expect(daysSinceSentBucket(until, at(20))).toBe('d8_30');
    expect(daysSinceSentBucket(until, at(45))).toBe('d31_60');
    expect(daysSinceSentBucket(until, at(90))).toBe('d60_plus');
  });

  it('opened once per link per window, bounded', () => {
    const t = payPageOpenThrottle(30 * 60_000, 2);
    expect(t.first('a', T0)).toBe(true);
    expect(t.first('a', new Date(T0.getTime() + 29 * 60_000))).toBe(false);
    expect(t.first('a', new Date(T0.getTime() + 31 * 60_000))).toBe(true);
    expect(t.first('b', T0)).toBe(true);
    expect(t.first('c', T0)).toBe(true);
    // 'a' fell out of the bounded memory: it counts again.
    expect(t.first('a', new Date(T0.getTime() + 32 * 60_000))).toBe(true);
  });
});
