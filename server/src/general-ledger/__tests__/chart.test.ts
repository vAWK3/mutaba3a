import { describe, expect, it } from 'vitest';
import { archived, assertDeletable, assertMappable, assertPostable, newAccount, patched } from '../chart.js';
import { resolveAccount } from '../mappings.js';
import type { ChartSnapshot, GlAccount, GlMapping } from '../records.js';
import { templateFor } from '../templates.js';

const ORG = '00000000-0000-4000-8000-000000000001';
const AT = new Date('2026-12-22T10:00:00Z');
const accounts = (): GlAccount[] => templateFor('LICENSED').map((t) => ({ ...t, id: t.code, organizationId: ORG, parentId: null, archivedAt: null, version: 1 }));
const snapshot = (over: Partial<ChartSnapshot> = {}): ChartSnapshot => ({
  defaultCurrency: 'ILS',
  books: { organizationId: ORG, status: 'ACTIVE', homeCurrency: 'ILS', template: 'LICENSED', openingDate: null, activatedAt: AT, createdAt: AT },
  accounts: accounts(),
  mappings: [],
  usedAccountIds: new Set(),
  ...over,
});
const by = (s: ChartSnapshot, code: string) => s.accounts.find((a) => a.code === code)!;
const rent = { kind: 'EXPENSE_CATEGORY', key: 'cat', accountId: '5300', organizationId: ORG, version: 1 } satisfies GlMapping;
const added = { code: '5305', nameAr: 'أ', nameEn: 'A', nameHe: 'א', type: 'EXPENSE' as const };
const reasonOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    const e = error as { code: string; details?: { reason?: string } };
    return e.details?.reason ?? e.code;
  }
  return null;
};

describe('adding and renaming', () => {
  it('refuses a taken code, and a profile with no books', () => {
    expect(reasonOf(() => newAccount(snapshot(), ORG, 'n', { ...added, code: '5300' }))).toBe('ACCOUNT_CODE_TAKEN');
    expect(reasonOf(() => newAccount(snapshot({ books: null }), ORG, 'n', added))).toBe('BOOKS_NOT_OPEN');
  });

  it('groups only under an account of its type that takes no postings', () => {
    expect(newAccount(snapshot(), ORG, 'n', { ...added, parentId: '5300' }).parentId).toBe('5300');
    expect(reasonOf(() => newAccount(snapshot(), ORG, 'n', { ...added, parentId: '4900' }))).toBe('PARENT_TYPE');
    expect(reasonOf(() => newAccount(snapshot(), ORG, 'n', { ...added, parentId: '5000' }))).toBe('PARENT_POSTS');
    expect(reasonOf(() => newAccount(snapshot({ mappings: [rent] }), ORG, 'n', { ...added, parentId: '5300' }))).toBe('PARENT_POSTS');
    expect(reasonOf(() => newAccount(snapshot({ usedAccountIds: new Set(['5300']) }), ORG, 'n', { ...added, parentId: '5300' }))).toBe('PARENT_POSTS');
  });

  it('moves the version only when a name or the 6111 line changes', () => {
    const account = by(snapshot(), '5300');
    expect(patched(account, { nameAr: account.nameAr })).toBe(account);
    expect(patched(account, { nameAr: 'إيجار', nameEn: 'Rent', nameHe: 'שכירות' })).toMatchObject({ nameEn: 'Rent', version: 2 });
    expect(patched(account, { form6111Code: null }).version).toBe(2);
  });
});

describe('archiving and deleting', () => {
  it('keeps a system account and a mapped one', () => {
    const s = snapshot({ mappings: [rent] });
    expect(reasonOf(() => archived(s, by(s, '1300'), AT))).toBe('SYSTEM_ACCOUNT');
    expect(reasonOf(() => assertDeletable(s, by(s, '1300')))).toBe('SYSTEM_ACCOUNT');
    expect(reasonOf(() => archived(s, by(s, '5300'), AT))).toBe('ACCOUNT_MAPPED');
  });

  it('keeps a sole trader’s drawings account, where Pay yourself posts, and lets nothing group under it (MUT-2531)', () => {
    const s = snapshot();
    expect(reasonOf(() => archived(s, by(s, '3200'), AT))).toBe('SYSTEM_ACCOUNT');
    expect(reasonOf(() => assertDeletable(s, by(s, '3200')))).toBe('SYSTEM_ACCOUNT');
    expect(reasonOf(() => newAccount(s, ORG, 'n', { ...added, type: 'EQUITY', parentId: '3200' }))).toBe('PARENT_POSTS');
    // A company's 3200 is its share premium.
    const company = snapshot({ books: { ...s.books!, template: 'COMPANY' } });
    expect(archived(company, by(company, '3200'), AT).archivedAt).toEqual(AT);
  });

  it('archives an account with lines but never deletes it', () => {
    const s = snapshot({ usedAccountIds: new Set(['5300']) });
    expect(archived(s, by(s, '5300'), AT)).toMatchObject({ archivedAt: AT, version: 2 });
    expect(reasonOf(() => assertDeletable(s, by(s, '5300')))).toBe('ACCOUNT_HAS_LINES');
  });
});

describe('where records post', () => {
  it('refuses an archived or a group account as a target', () => {
    const s = snapshot();
    s.accounts.push(newAccount(s, ORG, 'child', { ...added, parentId: '5300' }));
    by(s, '5310').archivedAt = AT;
    expect(reasonOf(() => assertPostable(s.accounts, '5300'))).toBe('GROUP');
    expect(reasonOf(() => assertPostable(s.accounts, '5310'))).toBe('ARCHIVED');
    expect(reasonOf(() => assertPostable(s.accounts, 'nothing'))).toBe('UNKNOWN');
    expect(reasonOf(() => assertPostable(s.accounts, '5320'))).toBeNull();
  });

  it('maps nothing onto a control account, but cheques onto cheques in hand', () => {
    const { accounts: chart } = snapshot();
    for (const code of ['1300', '2100', '2200', '1400', '1350', '3800']) expect(reasonOf(() => assertMappable(chart, 'EXPENSE_CATEGORY', 'cat', code)), code).toBe('CONTROL');
    expect(reasonOf(() => assertMappable(chart, 'PAYMENT_METHOD', 'CHEQUE', '1350'))).toBeNull();
    expect(reasonOf(() => assertMappable(chart, 'PAYMENT_METHOD', 'CARD', '1250'))).toBeNull();
  });

  it.each([
    ['EXPENSE_CATEGORY', 'any', undefined, '5000'],
    ['PAYMENT_ACCOUNT', 'any', 'BANK', '1200'],
    ['PAYMENT_ACCOUNT', 'any', 'CARD', '1250'],
    ['INCOME_RATE', '1800', undefined, '4000'],
    ['INCOME_RATE', 'EXEMPT', undefined, '4100'],
    ['INCOME_RATE', 'ZERO', undefined, '4100'],
    ['PAYMENT_METHOD', 'CASH', undefined, '1100'],
    ['PAYMENT_METHOD', 'BANK', undefined, '1200'],
    ['PAYMENT_METHOD', 'CARD', undefined, '1200'],
    ['PAYMENT_METHOD', 'CHEQUE', undefined, '1350'],
    ['PAYMENT_METHOD', 'OTHER', undefined, '1200'],
  ] as const)('%s %s (%s) defaults to %s', (kind, key, accountKind, code) => {
    expect(resolveAccount(snapshot(), kind, key, accountKind)?.code).toBe(code);
  });

  it('a mapping wins; an unmapped partner event has no account', () => {
    expect(resolveAccount(snapshot({ mappings: [rent] }), 'EXPENSE_CATEGORY', 'cat')?.code).toBe('5300');
    expect(resolveAccount(snapshot(), 'PARTNER_EVENT', 'SONDOK:pos.daily_close:cash')).toBeNull();
  });
});
