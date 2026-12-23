import { describe, expect, it } from 'vitest';
import type { HostedProfile, PayMethod } from '../../api/client';
import { DEFAULT_KIND_ORDER, canEditPayMethods, choosableMethods, inputOn, inputsOf, isPayLinkUrl, moved, payMethodsOn, rowsOf, showsPayMethods, summaryKinds } from '../payMethodRules';

const m = (kind: PayMethod['kind'], over: Partial<PayMethod> = {}): PayMethod =>
  ({ id: `id-${kind}`, kind, onByDefault: true, paymentAccountId: null, url: null, chequePayee: null, officeHours: null, bankSharedAt: null, complete: true, shows: { kind: 'CASH' }, ...over }) as PayMethod;
const list = (methods: PayMethod[]) => ({ version: 1, printedAccount: null, methods });
const profile = (over: Partial<HostedProfile>) => ({ type: 'BUSINESS', owned: true, ...over }) as HostedProfile;

describe('ways to pay rules', () => {
  it('the flag and the profile kind decide whether anything shows', () => {
    expect(payMethodsOn(['how_to_pay'])).toBe(true);
    expect(payMethodsOn(undefined)).toBe(false);
    expect(showsPayMethods(profile({}), ['how_to_pay'])).toBe(true);
    expect(showsPayMethods(profile({ type: 'PERSONAL' }), ['how_to_pay'])).toBe(false);
    expect(showsPayMethods(profile({}), [])).toBe(false);
  });

  it('only owners and co-owners of a business edit', () => {
    expect(canEditPayMethods(profile({}))).toBe(true);
    expect(canEditPayMethods(profile({ owned: false }))).toBe(false);
    expect(canEditPayMethods(profile({ type: 'PERSONAL' }))).toBe(false);
  });

  it('https only, no credentials, within 300 characters', () => {
    expect(isPayLinkUrl('https://pay.example.com/x')).toBe(true);
    expect(isPayLinkUrl(' https://pay.example.com ')).toBe(true);
    for (const bad of ['', 'http://pay.example.com', 'javascript:alert(1)', 'https://u:p@pay.example.com', 'pay.example.com', `https://x.com/${'a'.repeat(300)}`]) expect(isPayLinkUrl(bad)).toBe(false);
  });

  it('six rows: the ways that are on keep the business order, the rest follow in the default order', () => {
    const rows = rowsOf(list([m('PHONE'), m('BANK_TRANSFER')]));
    expect(rows.map((r) => r.kind)).toEqual(['PHONE', 'BANK_TRANSFER', ...DEFAULT_KIND_ORDER.filter((k) => k !== 'PHONE' && k !== 'BANK_TRANSFER')]);
    expect(rows.filter((r) => r.method).length).toBe(2);
  });

  it('a PUT carries only the ways that are on, each with its own fields; the bank names the printed account', () => {
    const rows = rowsOf(list([m('BANK_TRANSFER', { paymentAccountId: 'old' }), m('PAY_LINK', { url: 'https://p.test' }), m('CHEQUE', { chequePayee: 'Nour' }), m('OFFICE', { officeHours: '9-5' })]));
    expect(inputsOf(rows, 'printed')).toEqual([
      { kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: 'printed' },
      { kind: 'PAY_LINK', onByDefault: true, url: 'https://p.test' },
      { kind: 'CHEQUE', onByDefault: true, chequePayee: 'Nour' },
      { kind: 'OFFICE', onByDefault: true, officeHours: '9-5' },
    ]);
  });

  it('switching a way on: a bank needs the printed account, a link needs a valid URL', () => {
    expect(inputOn('BANK_TRANSFER', null)).toBeNull();
    expect(inputOn('BANK_TRANSFER', 'a')).toEqual({ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: 'a' });
    expect(inputOn('PAY_LINK', null, { url: 'http://x.test' })).toBeNull();
    expect(inputOn('PAY_LINK', null, { url: ' https://x.test ' })).toEqual({ kind: 'PAY_LINK', onByDefault: true, url: 'https://x.test' });
    expect(inputOn('CASH', null)).toEqual({ kind: 'CASH', onByDefault: true });
  });

  it('moves only among the ways that are on', () => {
    const rows = rowsOf(list([m('PHONE'), m('BANK_TRANSFER')]));
    expect(moved(rows, 0, 1).slice(0, 2).map((r) => r.kind)).toEqual(['BANK_TRANSFER', 'PHONE']);
    expect(moved(rows, 0, -1).map((r) => r.kind)).toEqual(rows.map((r) => r.kind));
    expect(moved(rows, 1, 1).map((r) => r.kind)).toEqual(rows.map((r) => r.kind));
  });

  it('the ways a person can tick are the complete ones that are on by default, plus the ones already chosen', () => {
    const l = list([m('BANK_TRANSFER'), m('PHONE', { complete: false }), m('CASH', { onByDefault: false }), m('CHEQUE', { onByDefault: false })]);
    expect(choosableMethods(l).map((x) => x.kind)).toEqual(['BANK_TRANSFER']);
    expect(choosableMethods(l, ['id-CHEQUE']).map((x) => x.kind)).toEqual(['BANK_TRANSFER', 'CHEQUE']);
    expect(summaryKinds(l)).toEqual(['BANK_TRANSFER', 'CASH', 'CHEQUE'].filter((k) => k === 'BANK_TRANSFER'));
  });
});
