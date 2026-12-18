import { describe, expect, it } from 'vitest';
import { accountantHarness, idem, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-2031 (ADR-644, epic MUT-2025): a pin for everything MUT-2027 and MUT-2029 touch, read as a personal profile reads it.
 * A personal profile has no document requirement, no `backing`, no VAT mode, no Bills: its Owed, Received and expense rows
 * keep today's shape and states. The snapshot masks ids, versions and timestamps only; any other change to what a personal
 * profile is told (a field, a state, a word) fails here and needs a decision, not a snapshot update.
 */
const MASK_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const MASK_AT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g;
// Rows that tie on date and sort key come back in id order, and ids are random: sort every list of objects by its own text.
const stable = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(stable).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, stable(child)]));
  return node;
};
const masked = (value: unknown): unknown => stable(JSON.parse(JSON.stringify(value).replace(MASK_ID, '<id>').replace(MASK_AT, '<at>')));

async function personalBooks(h: AccountantHarness) {
  const owner = await person(h);
  const on = owner.on(owner.personalId);
  const post = async (path: string, body: unknown): Promise<Loose> => read(await h.app.request(path, json(body, { ...on, ...idem() })));
  const client = await post('/v1/customers', { name: 'Rami Haddad' });
  const owed = await post('/v1/income', { kind: 'owed', amount: '120.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: client.id });
  expect(owed.id, JSON.stringify(owed)).toBeTruthy();
  const received = await post('/v1/income', { kind: 'received', amount: '80.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: client.id });
  const part = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ amount: '20.00', paidAt: '2026-11-05' }, { ...on, ...idem() }));
  expect(part.status, await part.clone().text()).toBe(201);
  const expense = await post('/v1/expenses', { occurredOn: '2026-11-04', amount: '42.00', currency: 'ILS', title: 'Bread' });
  const get = async (path: string): Promise<Loose> => read(await h.app.request(path, { headers: on }));
  return { owner, on, owed, received, expense, get };
}

describe('a personal profile reads as it did before MUT-2025 (MUT-2031)', () => {
  it('income routes: Owed (partly paid), Received, and the lists that carry them', async () => {
    const h = accountantHarness();
    const b = await personalBooks(h);
    const answers = {
      receivables: await b.get('/v1/receivables'),
      receivable: await b.get(`/v1/receivables/${b.owed.id}`),
      payments: await b.get('/v1/payments'),
      payment: await b.get(`/v1/payments/${b.received.id}`),
    };
    expect(masked(answers)).toMatchSnapshot();
    for (const answer of Object.values(answers)) {
      const text = JSON.stringify(answer);
      expect(text).not.toContain('"backing"');
      expect(text).not.toContain('TO_COLLECT');
    }
  });

  it('expense routes: the list, one expense, the feed, and Bills stays closed', async () => {
    const h = accountantHarness();
    const b = await personalBooks(h);
    const answers = {
      expenses: await b.get('/v1/expenses'),
      expense: await b.get(`/v1/expenses/${b.expense.id}`),
      entries: await b.get(`/v1/entries?profileId=${b.owner.personalId}`),
      summary: await b.get('/v1/summaries/organization'),
    };
    expect(masked(answers)).toMatchSnapshot();
    for (const answer of Object.values(answers)) expect(JSON.stringify(answer)).not.toContain('"backing"');
    const bills = await h.app.request('/v1/bills', { headers: b.on });
    expect(bills.status).toBe(409);
  });
});
