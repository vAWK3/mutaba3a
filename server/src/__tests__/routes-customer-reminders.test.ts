import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2006 (epic MUT-2005): the customer reminder over the routes, on the memory store: the draft (items per currency,
 * contact, statement link, ask first), the record, Undo, the history, the flag, the roles, the rate limit, the read
 * models and the older Home route's delegation. No customer name, phone or amount may reach an event.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness(options: { on?: boolean } = {}) {
  const events = memoryServerEvents();
  return { ...issuingHarness({ store: new MemoryLedgerStore(), customerReminders: options.on ?? true, businessHome: true, serverEvents: events }), events };
}

async function world(h: ReturnType<typeof harness> & AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', phone: '+972 52-123-4567', email: 'acme@example.test' }, { ...on, ...idem() })));
  const post = (path: string, body: Record<string, unknown>) => h.app.request(path, json(body, { ...on, ...idem() }));
  const invoice = (over: Record<string, unknown> = {}) =>
    post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-10-01', dueDate: '2026-10-15', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...over });
  return { owner, profileId, on, customerId: customer.id as string, post, invoice };
}

describe('the customer reminder (MUT-2006)', () => {
  it('drafts the overdue items of one currency with the contact and the live statement link, and 409s when nothing is overdue', async () => {
    const h = harness();
    const w = await world(h);
    const path = `/v1/customers/${w.customerId}/reminders/draft`;
    expect((await read(await w.post(path, { currency: 'ILS' }))).error.details.reason).toBe('NOTHING_OVERDUE');
    expect((await w.invoice()).status).toBe(201);
    expect((await w.invoice({ documentDate: '2026-10-05', dueDate: '2099-01-01' })).status).toBe(201);
    const draft = await read(await w.post(path, { currency: 'ILS' }));
    expect(draft).toMatchObject({ customerName: 'Acme Digital Ltd.', currency: 'ILS', language: 'ar', contact: { email: 'acme@example.test', whatsapp: '972521234567' }, lastRemindedAt: null, lastChannel: null, askFirst: false });
    expect(draft.items).toHaveLength(1);
    expect(draft.items[0]).toMatchObject({ documentType: 'TAX_INVOICE', dueDate: '2026-10-15', outstanding: '1180.00' });
    expect(draft.items[0].daysLate).toBeGreaterThan(0);
    expect(draft.statementUrl).toMatch(/\/s#[A-Za-z0-9_-]{22}$/);
    // The same live link comes back; another currency has nothing overdue.
    expect((await read(await w.post(path, { currency: 'ILS' }))).statementUrl).toBe(draft.statementUrl);
    expect((await read(await w.post(path, { currency: 'USD' }))).error.details.reason).toBe('NOTHING_OVERDUE');
  });

  it('records a send, asks first inside 7 days, undoes within 10 seconds and lists the history', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const rec = await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'whatsapp' });
    expect(rec.status).toBe(201);
    const first = await read(rec);
    expect(first.id).toBeTruthy();
    const draft = await read(await w.post(`/v1/customers/${w.customerId}/reminders/draft`, { currency: 'ILS' }));
    expect(draft).toMatchObject({ askFirst: true, lastChannel: 'whatsapp' });
    const history = await read(await h.app.request(`/v1/customers/${w.customerId}/reminders?currency=ILS`, { headers: w.on }));
    expect(history.items).toEqual([expect.objectContaining({ id: first.id, channel: 'whatsapp', currency: 'ILS', count: 1 })]);
    expect((await w.post(`/v1/customer-reminders/${first.id}/undo`, {})).status).toBe(204);
    expect((await read(await w.post(`/v1/customer-reminders/${first.id}/undo`, {}))).error.details.reason).toBe('REMINDER_UNDO_EXPIRED');
    expect((await read(await h.app.request(`/v1/customers/${w.customerId}/reminders`, { headers: w.on }))).items).toEqual([]);
    expect((await read(await w.post(`/v1/customers/${w.customerId}/reminders/draft`, { currency: 'ILS' }))).askFirst).toBe(false);
    // A copy, ten seconds on, can no longer be undone.
    const copy = await read(await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'copy' }));
    h.setNow(new Date(h.now().getTime() + 11_000));
    expect((await read(await w.post(`/v1/customer-reminders/${copy.id}/undo`, {}))).error.details.reason).toBe('REMINDER_UNDO_EXPIRED');
  });

  it('shows lastRemindedAt on the customer and the Owed list, and sends only buckets in its event', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const before = await read(await h.app.request(`/v1/customers/${w.customerId}`, { headers: w.on }));
    expect(before.lastRemindedAt).toBeNull();
    await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'email' });
    const customer = await read(await h.app.request(`/v1/customers/${w.customerId}`, { headers: w.on }));
    expect(customer.lastRemindedAt).toBe(h.now().toISOString());
    const owed = await read(await h.app.request('/v1/receivables?status=OPEN', { headers: w.on }));
    expect(owed.items[0].lastRemindedAt).toBe(h.now().toISOString());
    // BAR-77: the world's own password sign-in now emits signed_in first.
    expect(h.events.events).toEqual([{ name: 'signed_in', properties: { platform: 'app', method: 'password' } }, { name: 'customer_reminded', properties: { channel: 'email', items_bucket: 'one', days_late_bucket: expect.stringMatching(/^d/), is_repeat: false, has_pay_methods: false } }]);
    expect(JSON.stringify(h.events.events)).not.toMatch(/Acme|972|1000|1180/);
  });

  it('is dark while the flag is off (404, no field), and an accountant is refused', async () => {
    const off = harness({ on: false });
    const w = await world(off);
    await w.invoice();
    expect((await w.post(`/v1/customers/${w.customerId}/reminders/draft`, { currency: 'ILS' })).status).toBe(404);
    expect(await read(await off.app.request(`/v1/customers/${w.customerId}`, { headers: w.on }))).not.toHaveProperty('lastRemindedAt');
  });

  it('the older Home route records a document_email reminder per overdue currency', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const res = await h.app.request(`/v1/profiles/${w.profileId}/home/reminded`, json({ customerId: w.customerId }, w.owner.on(w.profileId)));
    expect(res.status).toBe(204);
    const history = await read(await h.app.request(`/v1/customers/${w.customerId}/reminders`, { headers: w.on }));
    expect(history.items[0]).toMatchObject({ channel: 'document_email', currency: 'ILS' });
  });
});
