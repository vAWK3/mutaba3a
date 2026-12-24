import { describe, expect, it } from 'vitest';
import type { AccountantClientWithStats, DeskCustomer } from '../deskRules';
import { buildDeskRows, canTakeCardFor, dueInDays, trialBadgeOf, edgeOf, filterCounts, matchDeskRow, matchesDeskFilter, matchesDeskRow, nextActionOf, pillOf, setupActionOf, sortByUrgency, urgencyOf } from '../deskRules';
import type { ClientVat } from '../vatPeriodRules';

/**
 * MUT-768 (accountant channel, wireframe states): one row per client book, joined with the accountant's customers by
 * profile. The state is the word the badge shows; the next action is the ONE button on the row.
 */
const client = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats => ({
  profileId: 'p1',
  name: 'Café Nour',
  ownerName: 'Samer Haddad',
  sharedSince: '2026-11-01T09:00:00Z',
  profileType: 'BUSINESS',
  status: 'active',
  endedReason: null,
  endedAt: null,
  entriesThisMonth: 3,
  lastActivityAt: null,
  ...over,
});
const customer = (over: Partial<DeskCustomer> = {}): DeskCustomer => ({
  userId: 'u1',
  email: 'samer@cafenour.ps',
  displayName: 'Samer Haddad',
  profile: { id: 'p1', name: 'Café Nour' },
  provisionedAt: '2026-11-01T09:00:00Z',
  state: 'awaiting_claim',
  link: { expiresAt: '2026-11-15T09:00:00Z', mailStatus: 'SENT' },
  paid: false,
  trial: null,
  ...over,
});
const stateOf = (c: DeskCustomer | null, activating: string[] = [], over: Partial<AccountantClientWithStats> = {}) =>
  buildDeskRows([client(over)], c ? [c] : [], new Set(activating))[0]!.state;

describe('desk row state', () => {
  it('is Active for a client book nobody provisioned, and Ended for one no longer shared', () => {
    expect(stateOf(null)).toBe('active');
    expect(stateOf(null, [], { status: 'ended', endedReason: 'revoked' })).toBe('ended');
  });

  it('follows the customer: awaiting claim, link expired, and a locked code needs a new code like an unclaimed one', () => {
    expect(stateOf(customer({ state: 'awaiting_claim' }))).toBe('await');
    expect(stateOf(customer({ state: 'code_locked' }))).toBe('await');
    expect(stateOf(customer({ state: 'link_expired' }))).toBe('expired');
  });

  it('is Activating while Stripe confirms a card the accountant took before the claim, then Awaiting claim once paid', () => {
    expect(stateOf(customer({ state: 'awaiting_claim', paid: false }), ['u1'])).toBe('activating');
    expect(stateOf(customer({ state: 'awaiting_claim', paid: true }), ['u1'])).toBe('await');
    expect(stateOf(customer({ state: 'link_expired', paid: false }), ['u1'])).toBe('expired');
  });

  it('is Needs card once claimed and not paid, Activating while we wait for Stripe, Active once paid', () => {
    expect(stateOf(customer({ state: 'claimed', paid: false }))).toBe('card');
    expect(stateOf(customer({ state: 'claimed', paid: false }), ['u1'])).toBe('activating');
    expect(stateOf(customer({ state: 'claimed', paid: true }), ['u1'])).toBe('active');
  });

  it('lets Ended win over everything, so a removed share never offers setup actions', () => {
    expect(stateOf(customer({ state: 'awaiting_claim' }), [], { status: 'ended' })).toBe('ended');
  });
});

describe('desk rows', () => {
  it('lists a customer whose profile is not among the client books, by the customer’s own name', () => {
    const rows = buildDeskRows([], [customer({ profile: null })], new Set());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: 'await', name: 'Samer Haddad', email: 'samer@cafenour.ps', client: null });
  });

  it('joins on the profile, carrying the client book’s name and owner and the customer’s email', () => {
    const [row] = buildDeskRows([client()], [customer()], new Set());
    expect(row).toMatchObject({ key: 'p1', name: 'Café Nour', ownerName: 'Samer Haddad', email: 'samer@cafenour.ps' });
    expect(row!.client).not.toBeNull();
    expect(row!.customer?.userId).toBe('u1');
  });

  it('keeps the client books in their order and puts customers without a book after them', () => {
    const rows = buildDeskRows([client({ profileId: 'b' }), client({ profileId: 'a' })], [customer({ userId: 'x', profile: { id: 'zz', name: 'Z' } })], new Set());
    expect(rows.map((r) => r.key)).toEqual(['b', 'a', 'x']);
  });
});

describe('the one next action', () => {
  const next = (c: DeskCustomer | null, over: Partial<AccountantClientWithStats> = {}) => nextActionOf(buildDeskRows([client(over)], c ? [c] : [], new Set())[0]!);

  it('is Take card for an unclaimed customer nobody has paid for yet (ADR-295: only before the claim)', () => {
    expect(next(customer({ state: 'awaiting_claim', paid: false }))).toBe('takeCard');
  });

  it('is New code for a locked code and Resend link for an expired one', () => {
    expect(next(customer({ state: 'code_locked' }))).toBe('newCode');
    expect(next(customer({ state: 'link_expired' }))).toBe('resend');
  });

  it('is nothing once paid, once claimed (the customer pays at the end of their own setup), or for an ended share', () => {
    expect(next(customer({ state: 'awaiting_claim', paid: true }))).toBeNull();
    expect(next(customer({ state: 'claimed', paid: false }))).toBeNull();
    expect(next(customer({ state: 'claimed', paid: true }))).toBeNull();
    expect(next(null)).toBeNull();
    expect(next(customer(), { status: 'ended' })).toBeNull();
  });
});

describe('filters and counts', () => {
  const rows = buildDeskRows(
    [client({ profileId: 'a' }), client({ profileId: 'b' }), client({ profileId: 'c' }), client({ profileId: 'd' }), client({ profileId: 'e', status: 'ended' })],
    [
      customer({ userId: 'ua', profile: { id: 'a', name: 'A' }, state: 'awaiting_claim' }),
      customer({ userId: 'ub', profile: { id: 'b', name: 'B' }, state: 'link_expired' }),
      customer({ userId: 'uc', profile: { id: 'c', name: 'C' }, state: 'claimed', paid: false }),
    ],
    new Set(),
  );

  it('counts All, Awaiting claim (unclaimed and expired), Needs card and Active', () => {
    expect(filterCounts(rows)).toEqual({ all: 5, awaiting: 2, needcard: 1, active: 1 });
  });

  it('shows the rows of one filter', () => {
    const keys = (f: Parameters<typeof matchesDeskFilter>[1]) => rows.filter((r) => matchesDeskFilter(r, f)).map((r) => r.key);
    expect(keys('all')).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(keys('awaiting')).toEqual(['a', 'b']);
    expect(keys('needcard')).toEqual(['c']);
    expect(keys('active')).toEqual(['d']);
  });

  it('keeps Activating under Active, so it does not vanish while Stripe settles', () => {
    const activating = buildDeskRows([client()], [customer({ state: 'claimed' })], new Set(['u1']));
    expect(matchesDeskFilter(activating[0]!, 'active')).toBe(true);
    expect(matchesDeskFilter(activating[0]!, 'needcard')).toBe(false);
  });
});

describe('search', () => {
  const [row] = buildDeskRows([client()], [customer()], new Set());
  it('matches the business, the owner and the email, ignoring case, and everything on an empty query', () => {
    for (const q of ['café', 'SAMER', 'cafenour.ps', '']) expect(matchesDeskRow(row!, q), q).toBe(true);
    expect(matchesDeskRow(row!, 'jaber')).toBe(false);
    // MUT-1408: the fold, and the identifiers the desk row carries
    expect(matchDeskRow(row!, 'CAFÉ')).toBe('name');
  });
});


/** MUT-762 (desk v2): urgency order, the row's edge and its one pill. */
const NOW = new Date('2026-11-12T10:00:00Z');
const vat = (state: 'OPEN' | 'CLIENT_DONE' | 'CONFIRMED' | 'MORE_NEEDED', due: string | null, kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' = 'BIMONTHLY'): ClientVat =>
  ({ profileId: 'p', kind, chosenKind: null, period: { periodKey: '2026-B5', kind, year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due, state, note: null, announcedAt: '2026-11-01T06:00:00.000Z', doneAt: null } }) as ClientVat;
const row = (id: string, over: Partial<AccountantClientWithStats> = {}) => buildDeskRows([client({ profileId: id, name: id, ...over })], [], new Set())[0]!;

describe('dueInDays', () => {
  it('counts whole days to the filing day, negative once past, null where none is stated', () => {
    expect(dueInDays('2026-11-15', NOW)).toBe(3);
    expect(dueInDays('2026-11-12', NOW)).toBe(0);
    expect(dueInDays('2026-11-09', NOW)).toBe(-3);
    expect(dueInDays(null, NOW)).toBeNull();
  });
});

describe('the pill', () => {
  it('is Late, Due in, Waiting, Ready or Filed, the one most urgent word', () => {
    expect(pillOf(vat('OPEN', '2026-11-09'), NOW)).toEqual({ kind: 'late', days: 3 });
    expect(pillOf(vat('OPEN', '2026-11-15'), NOW)).toEqual({ kind: 'due', days: 3 });
    expect(pillOf(vat('MORE_NEEDED', '2026-11-30'), NOW)).toEqual({ kind: 'waiting', days: null });
    expect(pillOf(vat('OPEN', null), NOW)).toEqual({ kind: 'waiting', days: null });
    expect(pillOf(vat('CLIENT_DONE', '2026-11-09'), NOW)).toEqual({ kind: 'sent', days: null });
    expect(pillOf(vat('CONFIRMED', '2026-11-09'), NOW)).toEqual({ kind: 'filed', days: null });
    expect(pillOf(undefined, NOW)).toEqual({ kind: 'none', days: null });
  });
});

describe('urgency order', () => {
  const items = new Map<string, ClientVat>([
    ['late', vat('OPEN', '2026-11-09')],
    ['soon', vat('OPEN', '2026-11-15')],
    ['far', vat('OPEN', '2026-11-30')],
    ['sent', vat('CLIENT_DONE', '2026-11-30')],
    ['filed', vat('CONFIRMED', null)],
    ['filedMany', vat('CONFIRMED', null)],
  ]);
  const rows = ['filed', 'sent', 'far', 'soon', 'late', 'filedMany'].map((id) => row(id, id === 'filedMany' ? ({ receiptsSince: 9, receiptsCantClaim: 2 } as never) : {}));
  it('puts late VAT first, then due soon, waiting, sent, and filed last; counts break ties among the same status', () => {
    expect(sortByUrgency(rows, items, NOW).map((r) => r.name)).toEqual(['late', 'soon', 'far', 'sent', 'filedMany', 'filed']);
  });
  it('puts an ended book after everything and keeps the order of equals stable by name', () => {
    const ended = row('zz', { status: 'ended' });
    expect(sortByUrgency([ended, row('b'), row('a')], new Map(), NOW).map((r) => r.name)).toEqual(['a', 'b', 'zz']);
    expect(urgencyOf(ended, undefined, NOW)).toBeLessThan(urgencyOf(row('a'), undefined, NOW));
  });
});

describe('the edge', () => {
  it('is danger for late VAT, warning for due within a week or receipts that cannot claim, accent once the client sent everything, else none', () => {
    expect(edgeOf(row('a'), vat('OPEN', '2026-11-09'), NOW)).toBe('danger');
    expect(edgeOf(row('a'), vat('OPEN', '2026-11-18'), NOW)).toBe('warning');
    expect(edgeOf(row('a', { receiptsCantClaim: 2 } as never), vat('OPEN', '2026-11-30'), NOW)).toBe('warning');
    expect(edgeOf(row('a'), vat('CLIENT_DONE', '2026-11-09'), NOW)).toBe('accent');
    expect(edgeOf(row('a'), vat('CONFIRMED', null), NOW)).toBeNull();
    expect(edgeOf(row('a'), undefined, NOW)).toBeNull();
  });
});

// MUT-1353 (epic MUT-1351, ADR-469): a trial covers the customer: no card due, no Take card; the badge turns butter in the last week.
describe('the accountant’s trial on the desk', () => {
  const trial = { phase: 'pilot' as const, tier: 'BUSINESS' as const, startDay: '2026-12-07', lastDay: '2027-02-04', endsAt: '2027-02-04T21:59:59.000Z', days: 60, maxDays: 60, changeable: true };

  it('a claimed customer on a trial is Active, not Needs card', () => {
    expect(stateOf(customer({ state: 'claimed', trial }))).toBe('active');
    expect(stateOf(customer({ state: 'claimed' }))).toBe('card');
  });

  it('offers no Take card while a trial runs', () => {
    const row = buildDeskRows([client()], [customer({ trial })], new Set())[0]!;
    expect(nextActionOf(row)).toBeNull();
    expect(canTakeCardFor(row)).toBe(false);
    const plain = buildDeskRows([client()], [customer()], new Set())[0]!;
    expect(nextActionOf(plain)).toBe('takeCard');
    expect(canTakeCardFor(plain)).toBe(true);
  });

  it('reads "until" up to the last week, then "soon" with the days left, and nothing once over', () => {
    expect(trialBadgeOf(trial, '2026-12-20')).toEqual({ kind: 'until', daysLeft: 46 });
    expect(trialBadgeOf(trial, '2027-01-28')).toEqual({ kind: 'soon', daysLeft: 7 });
    expect(trialBadgeOf(trial, '2027-02-04')).toEqual({ kind: 'soon', daysLeft: 0 });
    expect(trialBadgeOf(trial, '2027-02-05')).toBeNull();
    expect(trialBadgeOf(null, '2027-01-01')).toBeNull();
  });
});


describe('setupActionOf (MUT-2543)', () => {
  const trial = (changeable: boolean) => ({ changeable }) as never;
  const rowOf = (state: string, customer: object | null, desk = 'await') => ({ state: desk, customer: customer && { state, paid: false, trial: null, ...customer } }) as never;
  it('keeps the link for a client on a trial or paid who has not signed in', () => {
    expect(setupActionOf(rowOf('awaiting_claim', { trial: trial(true) }))).toBe('resend');
    expect(setupActionOf(rowOf('awaiting_claim', { paid: true }))).toBe('resend');
    expect(setupActionOf(rowOf('code_locked', { trial: trial(true) }))).toBe('newCode');
    expect(setupActionOf(rowOf('awaiting_claim', {}))).toBe('takeCard');
  });
  it('is the trial’s length once they signed in, and nothing when that is closed', () => {
    expect(setupActionOf(rowOf('claimed', { trial: trial(true) }, 'active'))).toBe('trialLength');
    expect(setupActionOf(rowOf('claimed', { trial: trial(false) }, 'active'))).toBeNull();
    expect(setupActionOf(rowOf('claimed', { paid: true }, 'active'))).toBeNull();
  });
  it('is nothing for a client who shared their own book, or one who stopped', () => {
    expect(setupActionOf(rowOf('', null, 'active'))).toBeNull();
    expect(setupActionOf(rowOf('awaiting_claim', { trial: trial(true) }, 'ended'))).toBeNull();
  });
});
