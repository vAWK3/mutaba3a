import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2043 (epic MUT-2041, ADR-630): GET /v1/profiles/{id}/home and POST …/home/reminded. The harness's clock is
 * 2026-11-06 09:00 UTC (Asia/Jerusalem profiles).
 */
const get = (h: AccountantHarness, profileId: string, who: Person) => h.app.request(`/v1/profiles/${profileId}/home`, { headers: who.auth });
const reminded = (h: AccountantHarness, profileId: string, who: Person, customerId: string) => h.app.request(`/v1/profiles/${profileId}/home/reminded`, json({ customerId }, who.auth));

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ businessHome: true, invoicingForAll: true, ...over });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId };
}

async function customerOn(h: AccountantHarness, p: Person, profileId: string, name: string): Promise<string> {
  const res = await h.app.request('/v1/customers', json({ name }, { ...p.on(profileId), ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function owedOn(h: AccountantHarness, p: Person, profileId: string, customerId: string, dueDate: string, occurredOn = '2026-10-01'): Promise<void> {
  const res = await h.app.request('/v1/income', json({ kind: 'owed', amount: '500.00', currency: 'ILS', occurredOn, dueDate, customerId }, { ...p.on(profileId), ...idem() }));
  expect(res.status).toBe(201);
}

async function member(h: AccountantHarness, profileId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> {
  const who = await person(h);
  await h.store.memberships.grant(who.userId, profileId, h.now());
  await reroleMember(h.store, who.userId, profileId, role);
  return who;
}

const MONEY_KEYS = /amount|minor|total|sum|balance|gross|outstanding|currency/i;
function keysOf(value: unknown, out: string[] = []): string[] {
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) out.push(k, ...keysOf(v));
  return out;
}

describe('GET /v1/profiles/{id}/home: access', () => {
  it('404 while BUSINESS_HOME is off; /v1/me names business_home only when on', async () => {
    const off = await setup({ businessHome: false });
    expect((await get(off.h, off.profileId, off.owner)).status).toBe(404);
    expect((await read(await off.h.app.request('/v1/me', { headers: off.owner.auth }))).user.features).not.toContain('business_home');
    const on = await setup();
    expect((await read(await on.h.app.request('/v1/me', { headers: on.owner.auth }))).user.features).toContain('business_home');
  });

  it('the owner, a co-owner and staff read it; staff get no Accountant section', async () => {
    const { h, owner, profileId } = await setup();
    const coOwner = await member(h, profileId, 'OWNER');
    const staff = await member(h, profileId, 'BOOKKEEPER');
    const mine = await get(h, profileId, owner);
    expect(mine.status).toBe(200);
    expect(mine.headers.get('cache-control')).toBe('private, no-store');
    const body = await read(mine);
    expect(body).toMatchObject({ profileId, generatedAt: '2026-11-06T09:00:00.000Z', needsYou: { status: 'ok' }, documents: { status: 'ok', items: [] }, accountant: { status: 'ok', state: 'none', unreadThreads: 0, openInquiries: 0, pendingRequests: 0, latest: null } });
    expect((await read(await get(h, profileId, coOwner))).accountant).toMatchObject({ status: 'ok' });
    const staffs = await get(h, profileId, staff);
    expect(staffs.status).toBe(200);
    expect((await read(staffs)).accountant).toBeNull();
  });

  it('403 ROLE_NOT_PERMITTED for a submitter and for an accountant without a membership', async () => {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    const accountant = await shared(h, owner, profileId);
    for (const who of [submitter, accountant]) {
      const res = await get(h, profileId, who);
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('ROLE_NOT_PERMITTED');
    }
  });

  it('409 NOT_BUSINESS_PROFILE on a personal profile; 404 for a stranger', async () => {
    const { h, owner, profileId } = await setup();
    const personal = await get(h, owner.personalId, owner);
    expect(personal.status).toBe(409);
    expect((await read(personal)).error.details).toEqual({ reason: 'NOT_BUSINESS_PROFILE' });
    expect((await get(h, profileId, await person(h))).status).toBe(404);
  });
});

describe('GET /v1/profiles/{id}/home: cards', () => {
  it('a new business gets the get-started nudges, in order', async () => {
    const { h, owner, profileId } = await setup();
    const body = await read(await get(h, profileId, owner));
    expect(body.needsYou.cards.map((c: { type: string }) => c.type)).toEqual(['nudge_business_details', 'nudge_first_receipt']);
    expect(body.needsYou.cards.every((c: { urgency: string }) => c.urgency === 'nudge')).toBe(true);
  });

  it('an overdue customer is a card with their name and oldest Owed, ranked by days late; no money anywhere', async () => {
    const { h, owner, profileId } = await setup();
    const amal = await customerOn(h, owner, profileId, 'Amal');
    const rami = await customerOn(h, owner, profileId, 'Rami');
    await owedOn(h, owner, profileId, amal, '2026-11-01');
    await owedOn(h, owner, profileId, rami, '2026-10-15');
    await owedOn(h, owner, profileId, rami, '2026-10-20');
    const body = await read(await get(h, profileId, owner));
    const overdue = body.needsYou.cards.filter((c: { type: string }) => c.type === 'overdue_owed');
    expect(overdue.map((c: { subject: { name: string } }) => c.subject.name)).toEqual(['Rami', 'Amal']);
    expect(overdue[0]).toMatchObject({ urgency: 'overdue', dueOn: '2026-10-15', count: 2, subject: { kind: 'customer', id: rami }, target: { route: 'remind', params: { customerId: rami } } });
    expect(body.needsYou.cards.some((c: { urgency: string }) => c.urgency === 'nudge')).toBe(false);
    expect(keysOf(body).filter((k) => MONEY_KEYS.test(k))).toEqual([]);
  });

  it('after Remind the customer hides for 3 days and comes back on the fourth if still unpaid', async () => {
    const { h, owner, profileId } = await setup();
    const amal = await customerOn(h, owner, profileId, 'Amal');
    await owedOn(h, owner, profileId, amal, '2026-11-01');
    expect((await reminded(h, profileId, owner, amal)).status).toBe(204);
    const types = async () => (await read(await get(h, profileId, owner))).needsYou.cards.map((c: { type: string }) => c.type);
    expect(await types()).not.toContain('overdue_owed');
    h.setNow(new Date('2026-11-08T20:00:00Z'));
    expect(await types()).not.toContain('overdue_owed');
    h.setNow(new Date('2026-11-09T07:00:00Z'));
    expect(await types()).toContain('overdue_owed');
  });

  it('Remind is 404 for another profile’s customer and refused like Home for a submitter', async () => {
    const { h, owner, profileId } = await setup();
    const other = await businessOf(h, owner, 'Other Studio');
    const theirs = await customerOn(h, owner, other, 'Elsewhere');
    expect((await reminded(h, profileId, owner, theirs)).status).toBe(404);
    const submitter = await member(h, profileId, 'SUBMITTER');
    expect((await reminded(h, profileId, submitter, theirs)).status).toBe(403);
  });

  it('a bill due this week is a due card; the documents section lists nothing before anything is issued', async () => {
    const { h, owner, profileId } = await setup();
    const res = await h.app.request('/v1/bills', json({ vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '117.00', issueDate: '2026-11-01', dueDate: '2026-11-10', title: 'Paper' }, { ...owner.on(profileId), ...idem() }));
    expect(res.status).toBe(201);
    const body = await read(await get(h, profileId, owner));
    expect(body.needsYou.cards.find((c: { type: string }) => c.type === 'bill_due')).toMatchObject({ urgency: 'due', dueOn: '2026-11-10', subject: { kind: 'bill', name: 'Al-Quds Stationery' } });
  });

  it('one source failing drops only its cards: 200 with needsYou partial', async () => {
    const { h, owner, profileId } = await setup();
    const amal = await customerOn(h, owner, profileId, 'Amal');
    await owedOn(h, owner, profileId, amal, '2026-11-01');
    h.store.bills.list = async () => {
      throw new Error('bills store down');
    };
    const res = await get(h, profileId, owner);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.needsYou.status).toBe('partial');
    expect(body.needsYou.cards.map((c: { type: string }) => c.type)).toContain('overdue_owed');
  });
});

describe('GET /v1/profiles/{id}/home: the Accountant section', () => {
  it('connected with an active accountant; unread messages and document inquiries counted per thread, the newest named', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    const thread = await h.store.support.createConversation({ kind: 'accountant', organizationId: profileId, counterpartyUserId: accountant.userId, locale: 'en', channel: 'web', at: h.now() });
    const inquiry = await h.store.support.createConversation({ kind: 'document_inquiry', organizationId: profileId, counterpartyUserId: accountant.userId, subjectType: 'expense', subjectId: '00000000-0000-4000-8000-000000000001', locale: 'en', channel: 'web', at: h.now() });
    const say = (threadId: string, at: Date) => h.store.support.appendConversationMessage({ threadId, message: { authorKind: 'accountant', authorUserId: accountant.userId, authorName: 'Abeer', kind: 'message', body: 'Hello', draftUsed: false, createdAt: at }, writerUserId: accountant.userId });
    await say(thread.id, new Date('2026-11-06T07:00:00Z'));
    await say(thread.id, new Date('2026-11-06T07:30:00Z'));
    await say(inquiry.id, new Date('2026-11-06T08:00:00Z'));
    const body = await read(await get(h, profileId, owner));
    expect(body.accountant).toEqual({ status: 'ok', state: 'connected', unreadThreads: 1, openInquiries: 1, pendingRequests: 0, openDocumentRequests: [], latest: { threadId: inquiry.id, kind: 'inquiry', fromName: 'Abeer', at: '2026-11-06T08:00:00.000Z' } });
    await h.store.support.markRead({ threadId: inquiry.id, userId: owner.userId, at: new Date('2026-11-06T08:30:00Z') });
    const after = await read(await get(h, profileId, owner));
    expect(after.accountant).toMatchObject({ unreadThreads: 1, openInquiries: 0, latest: { threadId: thread.id, kind: 'message' } });
  });

  it('the Accountant section failing alone answers status error, the rest intact', async () => {
    const { h, owner, profileId } = await setup();
    h.store.support.unreadThreadsOf = async () => {
      throw new Error('support store down');
    };
    const body = await read(await get(h, profileId, owner));
    expect(body.accountant).toEqual({ status: 'error', state: null, unreadThreads: 0, openInquiries: 0, pendingRequests: 0, openDocumentRequests: [], latest: null });
    expect(body.needsYou.status).toBe('ok');
  });
});

describe('GET /v1/profiles/{id}/home: the reporting period', () => {
  it('an ended monthly period is the VAT card, due on the records day (due within 7 days, open before)', async () => {
    const { h, owner, profileId } = await setup({ vatPeriodReminders: true });
    expect((await h.app.request(`/v1/profiles/${profileId}/reporting-rhythm`, json({ kind: 'MONTHLY', recordsDueDay: 10 }, owner.auth, 'PUT'))).status).toBe(200);
    const body = await read(await get(h, profileId, owner));
    expect(body.needsYou.cards[0]).toMatchObject({ type: 'vat_period_due', urgency: 'due', dueOn: '2026-11-10', subject: { kind: 'period', id: '2026-M10' }, target: { route: 'vat_period', params: { periodKey: '2026-M10' } } });
    await h.app.request(`/v1/profiles/${profileId}/reporting-rhythm`, json({ kind: 'MONTHLY', recordsDueDay: 20 }, owner.auth, 'PUT'));
    expect((await read(await get(h, profileId, owner))).needsYou.cards[0]).toMatchObject({ type: 'vat_period_due', urgency: 'open', dueOn: '2026-11-20' });
  });
});

describe('GET /v1/profiles/{id}/home: cheques (CHEQUES)', () => {
  const chequeBody = (over: Record<string, unknown>) => ({ number: '000123', bankCode: '12', branch: '600', account: '987654321', ...over });

  it('a cheque received from a customer and one given to a supplier are each a card when their day is within 7 days or past; never an amount', async () => {
    const { h, owner, profileId } = await setup({ cheques: true });
    const haddad = await customerOn(h, owner, profileId, 'Haddad Trading');
    const received = await h.app.request('/v1/income', json({ kind: 'received', amount: '1200.00', currency: 'ILS', occurredOn: '2026-11-01', method: 'CHEQUE', customerId: haddad, cheque: chequeBody({ maturityOn: '2026-11-05', drawerName: 'Haddad Trading' }) }, { ...owner.on(profileId), ...idem() }));
    expect(received.status).toBe(201);
    const later = await h.app.request('/v1/income', json({ kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-11-01', method: 'CHEQUE', customerId: haddad, cheque: chequeBody({ number: '000124', maturityOn: '2026-12-30', drawerName: 'Haddad Trading' }) }, { ...owner.on(profileId), ...idem() }));
    expect(later.status).toBe(201);
    const bill = await read(await h.app.request('/v1/bills', json({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '585.00', issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Cards' }, { ...owner.on(profileId), ...idem() })));
    const paid = await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '585.00', paidOn: '2026-11-02', method: 'CHEQUE', allocations: [{ billId: bill.id, amount: '585.00' }], cheque: chequeBody({ number: '000200', maturityOn: '2026-11-09', payeeName: 'Ramallah Print House' }) }, { ...owner.on(profileId), ...idem() }));
    expect(paid.status).toBe(201);
    const body = await read(await get(h, profileId, owner));
    const cheques = body.needsYou.cards.filter((c: { type: string }) => c.type.startsWith('cheque'));
    expect(cheques).toEqual([
      expect.objectContaining({ type: 'cheque_received_to_clear', urgency: 'overdue', dueOn: '2026-11-05', subject: expect.objectContaining({ kind: 'cheque', direction: 'received', name: 'Haddad Trading' }) }),
      expect.objectContaining({ type: 'cheque_to_clear', urgency: 'due', dueOn: '2026-11-09', subject: expect.objectContaining({ kind: 'cheque', direction: 'issued', name: 'Ramallah Print House' }) }),
    ]);
    expect(keysOf(body).filter((k) => MONEY_KEYS.test(k))).toEqual([]);
  });

  it('no cheque cards while CHEQUES is off', async () => {
    const { h, owner, profileId } = await setup({ cheques: false });
    const body = await read(await get(h, profileId, owner));
    expect(body.needsYou.cards.some((c: { type: string }) => c.type.startsWith('cheque'))).toBe(false);
  });
});

describe('GET /v1/profiles/{id}/home: Received and Customers (MUT-2163)', () => {
  it('empty sections on a new business', async () => {
    const { h, owner, profileId } = await setup();
    const body = await read(await get(h, profileId, owner));
    expect(body.received).toEqual({ status: 'ok', items: [] });
    expect(body.customers).toEqual({ status: 'ok', items: [] });
  });

  it('at most five customers, newest first, with a name and a day only (no tax number, email, phone or amount)', async () => {
    const { h, owner, profileId } = await setup();
    const ids: string[] = [];
    for (const name of ['Aya', 'Bashar', 'Carmel', 'Dana', 'Eli', 'Fadi']) {
      const res = await h.app.request('/v1/customers', json({ name, email: `${name.toLowerCase()}@x.test`, phone: '0501234567' }, { ...owner.on(profileId), ...idem() }));
      expect(res.status).toBe(201);
      ids.push((await read(res)).id as string);
    }
    // Dated the day the customers were added: all six tie on added-at, so only this income's own day keeps Aya in the five.
    await owedOn(h, owner, profileId, ids[0]!, '2026-12-30', h.now().toISOString().slice(0, 10));
    const body = await read(await get(h, profileId, owner));
    expect(body.customers.status).toBe('ok');
    expect(body.customers.items).toHaveLength(5);
    expect(body.customers.items.map((x: { id: string }) => x.id)).toContain(ids[0]);
    for (const item of body.customers.items) expect(Object.keys(item).sort()).toEqual(['id', 'lastActivityOn', 'name']);
    const text = JSON.stringify(body.customers) + JSON.stringify(body.received);
    expect(text).not.toMatch(/x\.test|0501234567|taxId/);
    expect(keysOf(body.customers).filter((k) => MONEY_KEYS.test(k))).toEqual([]);
  });

  it('an archived customer is not shown', async () => {
    const { h, owner, profileId } = await setup();
    const id = await customerOn(h, owner, profileId, 'Aya');
    await h.store.customers.archive(profileId, id, h.now());
    expect((await read(await get(h, profileId, owner))).customers.items).toEqual([]);
  });

  it('Customers failing alone answers status error, the rest intact', async () => {
    const { h, owner, profileId } = await setup();
    h.store.customers.listRecent = async () => {
      throw new Error('customers down');
    };
    const body = await read(await get(h, profileId, owner));
    expect(body.customers).toEqual({ status: 'error', items: [] });
    expect(body.received.status).toBe('ok');
    expect(body.needsYou.status).toBe('ok');
  });
});

describe('GET /v1/profiles/{id}/home: to approve, not closed, no tax ID (MUT-2414)', () => {
  const NEW = ['expenses_to_approve', 'month_not_closed', 'clients_no_tax_id'];
  type Card = { type: string; count?: number; subject?: unknown; target: unknown; urgency: string; dueOn?: string };
  const cardsOf = async (h: AccountantHarness, profileId: string, who: Person): Promise<Card[]> => (await read(await get(h, profileId, who))).needsYou.cards.filter((c: Card) => NEW.includes(c.type));
  const closedThrough = (h: AccountantHarness, profileId: string, month: string) => {
    (h.store as unknown as { orgs: Map<string, { closedThroughMonth?: string | null }> }).orgs.get(profileId)!.closedThroughMonth = month;
  };

  /** A profile that requires approval, with two expenses a submitter recorded. */
  async function waiting() {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    (h.store as unknown as { orgs: Map<string, { requireApproval?: boolean }> }).orgs.get(profileId)!.requireApproval = true;
    for (const vendor of ['Paper', 'Coffee']) {
      const res = await h.app.request('/v1/expenses', json({ amount: '20.00', currency: 'ILS', occurredOn: '2026-11-02', vendor }, { ...submitter.on(profileId), ...idem() }));
      expect(res.status).toBe(201);
    }
    return { h, owner, profileId, submitter };
  }

  it('the owner and a bookkeeper get the approval and month cards; a submitter is refused as before', async () => {
    const { h, owner, profileId, submitter } = await waiting();
    closedThrough(h, profileId, '2026-09');
    const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
    const coOwner = await member(h, profileId, 'OWNER');
    for (const who of [owner, bookkeeper, coOwner]) {
      expect(await cardsOf(h, profileId, who)).toEqual([
        expect.objectContaining({ type: 'expenses_to_approve', urgency: 'open', count: 2, target: { route: 'approvals', params: {} } }),
        expect.objectContaining({ type: 'month_not_closed', urgency: 'open', subject: { kind: 'period', id: '2026-10' }, target: { route: 'month_close', params: { month: '2026-10' } } }),
      ]);
    }
    expect((await get(h, profileId, submitter)).status).toBe(403);
    expect(keysOf(await read(await get(h, profileId, owner))).filter((k) => MONEY_KEYS.test(k))).toEqual([]);
  });

  it('nothing waiting, never closed, or before the 5th: no card', async () => {
    const { h, owner, profileId } = await setup();
    expect(await cardsOf(h, profileId, owner)).toEqual([]);
    closedThrough(h, profileId, '2026-09');
    h.setNow(new Date('2026-11-04T09:00:00Z'));
    expect(await cardsOf(h, profileId, owner)).toEqual([]);
    h.setNow(new Date('2026-11-05T09:00:00Z'));
    expect((await cardsOf(h, profileId, owner)).map((c) => c.type)).toEqual(['month_not_closed']);
  });

  it('counts the active clients without a tax ID and opens the first by name on Details', async () => {
    const { h, owner, profileId } = await setup();
    const zeina = await customerOn(h, owner, profileId, 'Zeina');
    const amal = await customerOn(h, owner, profileId, 'Amal');
    const archived = await customerOn(h, owner, profileId, 'Aaron');
    await h.store.customers.archive(profileId, archived, h.now());
    expect((await h.app.request('/v1/customers', json({ name: 'Basma', taxId: '516123452' }, { ...owner.on(profileId), ...idem() }))).status).toBe(201);
    const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
    for (const who of [owner, bookkeeper]) {
      expect(await cardsOf(h, profileId, who)).toEqual([expect.objectContaining({ type: 'clients_no_tax_id', count: 2, target: { route: 'customer', params: { customerId: amal, section: 'details' } } })]);
    }
    expect(zeina).not.toBe(amal);
  });

  it('a failing source drops only its own card', async () => {
    const { h, owner, profileId } = await waiting();
    await customerOn(h, owner, profileId, 'Amal');
    h.store.customers.withoutTaxId = async () => {
      throw new Error('customers store down');
    };
    const body = await read(await get(h, profileId, owner));
    expect(body.needsYou.status).toBe('partial');
    expect(body.needsYou.cards.map((c: Card) => c.type)).toContain('expenses_to_approve');
    expect(body.needsYou.cards.map((c: Card) => c.type)).not.toContain('clients_no_tax_id');
  });
});
