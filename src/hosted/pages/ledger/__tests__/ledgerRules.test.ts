import { afterEach, describe, expect, it } from 'vitest';
import type { LedgerAccount } from '../../../api/client';
import { ledgerPeriod, sourceOpener } from '../ledgerPeriod';
import { blankDraft, entryOfDraft, groupByType, hasContent, inItsSense, keepDraft, keptDraft, lineRefusal, neighbourOf, openMonths, percentOf, parseLedgerPageSearch, parseLedgerSearch, partnerKey, totalsOfDraft, upOne, withoutOpen, type Draft } from '../ledgerRules';
import { parseClientBookSearch } from '../../client-books/clientBooksRules';

/** MUT-1288: the ledger views' rules. The figures are the server's; only a draft is summed here, in minor units. */

const ID = '88888888-8888-4888-8888-888888888888';
const account = (id: string, over: Partial<LedgerAccount> = {}): LedgerAccount => ({ id, code: id, nameAr: id, nameEn: id, nameHe: id, type: 'ASSET', parentId: null, form6111Code: null, systemRole: null, allowManual: true, archivedAt: null, version: 1, ...over });
const CHART = [account('cash'), account('rent', { type: 'EXPENSE' }), account('customers', { allowManual: false }), account('group'), account('child', { parentId: 'group' }), account('old', { archivedAt: '2026-01-01T00:00:00Z' })];
const draft = (...lines: Array<[string | null, string, string]>): Draft => ({ entryDate: '2026-11-05', memo: '', lines: lines.map(([accountId, debit, credit], i) => ({ key: `k${i}`, accountId, debit, credit, memo: '' })) });

describe('the address', () => {
  it('keeps the ledger’s own keys and drops anything else', () => {
    expect(parseLedgerSearch({ lv: 'pl', basis: 'cash', account: ID, gl: ID, newEntry: 'true', ledger: 'held', other: 'x' })).toEqual({ lv: 'pl', basis: 'cash', account: ID, gl: ID, newEntry: true, ledger: 'held' });
    expect(parseLedgerSearch({ lv: 'tb', basis: 'accrual', account: 'a b', gl: 'nope', newEntry: false, ledger: 'x' })).toEqual({});
    // A derived account's key may be digits, which the router reads as a number.
    expect(parseLedgerSearch({ account: 4000 })).toEqual({ account: '4000' });
  });

  it('exists in a client’s book only while the ledger is the view', () => {
    expect(parseClientBookSearch({ view: 'ledger', lv: 'bs', account: ID })).toEqual({ view: 'ledger', lv: 'bs', account: ID });
    expect(parseClientBookSearch({ view: 'invoices', lv: 'bs', account: ID, newEntry: true })).toEqual({ view: 'invoices' });
  });

  it('keeps the period on the Bookkeeper’s page', () => {
    expect(parseLedgerPageSearch({ preset: 'custom', from: '2026-09', to: '2026-13', lv: 'journal' })).toEqual({ preset: 'custom', from: '2026-09', lv: 'journal' });
  });

  it('leaves what is open behind when stepping to another client', () => {
    expect(withoutOpen({ lv: 'pl', basis: 'cash', account: ID, gl: ID, newEntry: true, ledger: 'close' })).toEqual({ lv: 'pl', basis: 'cash' });
  });

  it('goes up from an entry to its card, then out', () => {
    expect(upOne({ account: 'a', gl: ID })).toEqual({ account: 'a', gl: undefined });
    expect(upOne({ gl: ID })).toEqual({ account: undefined, gl: undefined });
  });
});

describe('figures', () => {
  it('says a credit balance with the word, never a minus; a zero has no side', () => {
    expect(inItsSense('-120.50')).toEqual({ amount: '120.50', credit: true });
    expect(inItsSense('120.50')).toEqual({ amount: '120.50', credit: false });
    expect(inItsSense('-0.00')).toEqual({ amount: '0.00', credit: false });
  });

  it('groups by type in an accountant’s order, and steps through the rows as shown', () => {
    const rows = [{ accountId: 'e', type: 'EXPENSE' }, { accountId: 'a', type: 'ASSET' }, { accountId: 'b', type: 'ASSET' }] as never;
    expect(groupByType(rows).map((g) => g.type)).toEqual(['ASSET', 'EXPENSE']);
    expect([neighbourOf(rows, 'a', 1), neighbourOf(rows, 'b', 1), neighbourOf(rows, 'e', 1), neighbourOf(rows, 'a', -1), neighbourOf(rows, 'gone', 1)]).toEqual(['b', 'e', null, null, null]);
  });

  it('names a partner’s part and the months still open', () => {
    expect(partnerKey('SONDOK:pos.daily_close:card_isracard')).toEqual({ app: 'SONDOK', event: 'pos.daily_close', part: 'card_isracard' });
    expect(['1800', '1750', '1000', '50'].map(percentOf)).toEqual(['18', '17.5', '10', '0.5']);
    expect(openMonths(2026, '2026-10')).toEqual(['2026-11', '2026-12']);
    expect(openMonths(2026, '2027-01')).toEqual([]);
    expect(openMonths(2026, null)).toHaveLength(12);
  });
});

describe('a hand-written entry', () => {
  it('posts only two or more full lines with equal sides', () => {
    expect(entryOfDraft(draft(['rent', '100.10', ''], ['cash', '', '100.1']), CHART, 'ILS')).toEqual({
      entryDate: '2026-11-05',
      lines: [
        { accountId: 'rent', currency: 'ILS', debit: '100.10' },
        { accountId: 'cash', currency: 'ILS', credit: '100.10' },
      ],
    });
    for (const bad of [draft(['rent', '100', ''], ['cash', '', '99.99']), draft(['rent', '100', ''], [null, '', '100']), draft(['rent', '0', ''], ['cash', '', '0']), draft(['rent', '-5', ''], ['cash', '', '-5']), draft(['rent', 'x', ''], ['cash', '', '']), draft(['rent', '5', '5']), { ...draft(['rent', '1', ''], ['cash', '', '1']), entryDate: '' }]) {
      expect(entryOfDraft(bad, CHART, 'ILS')).toBeNull();
    }
  });

  it('ignores blank lines and shows the difference exactly', () => {
    expect(entryOfDraft(draft(['rent', '1', ''], [null, '', ''], ['cash', '', '1']), CHART, 'ILS')?.lines).toHaveLength(2);
    expect(totalsOfDraft(draft(['rent', '0.1', ''], ['rent', '0.2', ''], ['cash', '', '0.3']), 'ILS')).toEqual({ debit: '0.30', credit: '0.30', difference: '0.00', balanced: true });
    expect(totalsOfDraft(draft(['rent', '10', ''], ['cash', '', '4']), 'ILS')).toMatchObject({ difference: '6.00', balanced: false });
  });

  it('refuses a control account, a group and an archived one', () => {
    expect(['cash', 'customers', 'group', 'old', 'unknown', null].map((id) => lineRefusal(CHART, id))).toEqual([null, 'control', 'closed', 'closed', 'closed', null]);
    expect(entryOfDraft(draft(['customers', '1', ''], ['cash', '', '1']), CHART, 'ILS')).toBeNull();
  });

  afterEach(() => sessionStorage.clear());
  it('is kept per client until it is posted or emptied', () => {
    const typed = draft(['rent', '5', '']);
    keepDraft('a', typed);
    expect(keptDraft('a')).toMatchObject({ lines: [{ accountId: 'rent', debit: '5' }] });
    expect(keptDraft('b')).toBeNull();
    expect(hasContent(blankDraft('2026-11-05'))).toBe(false);
    keepDraft('a', blankDraft('2026-11-05'));
    expect(keptDraft('a')).toBeNull();
  });
});

describe('where the ledger opens and leads', () => {
  it('opens on the last ended VAT period, else last month', () => {
    expect(ledgerPeriod({ from: '2026-09', to: '2026-10' }, '2026-11')).toEqual({ preset: 'custom', from: '2026-09', to: '2026-10' });
    expect(ledgerPeriod({ from: '2026-11', to: '2026-12' }, '2026-12')).toEqual({ preset: 'custom', from: '2026-11', to: '2026-11' });
    expect(ledgerPeriod(null, '2027-01')).toEqual({ preset: 'custom', from: '2026-12', to: '2026-12' });
  });

  it('opens an expense, a payment and an income; the rest is a name', () => {
    const opened: unknown[] = [];
    for (const type of ['expense', 'payment', 'receivable', 'bill', 'partner_event']) sourceOpener(type, ID, (id) => opened.push({ expense: id }), (d) => opened.push(d))?.();
    expect(opened).toEqual([{ expense: ID }, { payment: ID }, { income: ID }]);
  });
});
