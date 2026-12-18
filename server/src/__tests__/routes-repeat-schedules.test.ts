import { describe, expect, it } from 'vitest';
import { dueOccurrences, finished, isOccurrence, occurrences, timingError } from '../issuing/repeat.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2008 (ADR-657): a document repeated on a schedule, over the routes on the memory store, behind REPEAT_DOCUMENTS.
 * A schedule only proposes: each date shows in To issue, a person issues it (once) or skips it; nothing is ever
 * issued, numbered, posted or sent by the schedule.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness(on = true) {
  return issuingHarness({ store: new MemoryLedgerStore(), repeatDocuments: on });
}

async function world(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const post = (path: string, body: unknown, extra: Record<string, string> = {}) => h.app.request(path, json(body, { ...on, ...idem(), ...extra }));
  const invoice = await read(await post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-06', currency: 'ILS', language: 'he', customerId: customer.id, customerOrderRef: 'PO-77', lines: [{ description: 'Monthly retainer', kind: 'SERVICE', quantity: '1', unitPrice: '3000.00' }] }));
  const due = async () => (await read(await h.app.request('/v1/documents-due', { headers: on }))).groups.flatMap((g: { items: Array<Record<string, unknown>> }) => g.items).filter((i: Record<string, unknown>) => i.origin === 'REPEAT');
  const schedule = async (extra: Record<string, unknown> = {}) => read(await post('/v1/repeat-schedules', { fromDocumentId: invoice.id, interval: 1, day: 6, firstDate: '2026-12-06', end: { kind: 'none' }, ...extra }));
  const issueDate = async (scheduleId: string, date: string) => {
    const start = await read(await h.app.request(`/v1/repeat-schedules/${scheduleId}/issue-start?date=${date}`, { headers: on }));
    return post('/v1/issued-documents', start);
  };
  return { owner, profileId, on, customer, invoice, post, due, schedule, issueDate };
}

describe('repeat schedules (MUT-2008)', () => {
  it('copies an issued document and proposes nothing before its first date', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule();
    expect(s).toMatchObject({ docType: 'TAX_INVOICE', customerId: w.customer.id, currency: 'ILS', language: 'he', customerOrderRef: 'PO-77', interval: 1, day: 6, state: 'ACTIVE', due: [], next: '2026-12-06' });
    expect(s.body.lines[0]).toMatchObject({ description: 'Monthly retainer', quantity: '1', unitPrice: '3000.00' });
    expect(await w.due()).toEqual([]);
  });

  it('every 3 months (MUT-2219): accepted, its dates every third month; 4 is refused', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule({ interval: 3, day: 10, firstDate: '2026-12-10' });
    expect(s).toMatchObject({ interval: 3, next: '2026-12-10' });
    const bad = await w.post('/v1/repeat-schedules', { fromDocumentId: w.invoice.id, interval: 4, day: 6, firstDate: '2026-12-06', end: { kind: 'none' } });
    expect(bad.status).toBe(422);
  });

  it('a date due shows in To issue and the count; issued once from issue-start, a second is 409; the next date follows', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule();
    const before = (await read(await h.app.request('/v1/documents-due/count', { headers: w.on }))).total;
    h.setNow(new Date('2026-12-06T09:00:00Z'));
    const items = await w.due();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'TAX_INVOICE', origin: 'REPEAT', date: '2026-12-06', customerId: w.customer.id, repeat: { scheduleId: s.id, date: '2026-12-06', overflow: 0 }, entry: { kind: 'repeat', id: s.id } });
    expect((await read(await h.app.request('/v1/documents-due/count', { headers: w.on }))).total).toBe(before + 1);
    const issued = await w.issueDate(s.id, '2026-12-06');
    expect(issued.status).toBe(201);
    expect(await read(issued)).toMatchObject({ docType: 'TAX_INVOICE', documentDate: '2026-12-06', customerOrderRef: 'PO-77', number: 2 });
    const again = await read(await w.issueDate(s.id, '2026-12-06'));
    expect(again.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'REPEAT_ALREADY_ISSUED' } });
    expect(await w.due()).toEqual([]);
    expect((await read(await h.app.request(`/v1/repeat-schedules/${s.id}`, { headers: w.on }))).next).toBe('2027-01-06');
  });

  it("a document's repeat (MUT-2219): the schedule set from it, and the schedule an occurrence was issued by", async () => {
    const h = harness();
    const w = await world(h);
    const readOf = async (id: string, query = '') => read(await h.app.request(`/v1/issued-documents/${id}/repeat${query}`, { headers: w.on }));
    expect(await readOf(w.invoice.id)).toEqual({ schedule: null, issuedFrom: null });
    const s = await w.schedule();
    const own = await readOf(w.invoice.id);
    expect(own.schedule).toMatchObject({ id: s.id, interval: 1, state: 'ACTIVE', next: '2026-12-06' });
    expect(own.issuedFrom).toBeNull();
    h.setNow(new Date('2026-12-07T09:00:00Z'));
    const issued = await read(await w.issueDate(s.id, '2026-12-06'));
    const child = await readOf(issued.id);
    expect(child.schedule).toBeNull();
    expect(child.issuedFrom).toMatchObject({ date: '2026-12-06', schedule: { id: s.id } });
    expect((await w.post(`/v1/repeat-schedules/${s.id}/end`, {})).status).toBe(200);
    expect((await readOf(w.invoice.id)).schedule).toBeNull();
    expect((await readOf(w.invoice.id, '?withEnded=true')).schedule).toMatchObject({ id: s.id, state: 'ENDED' });
    expect((await h.app.request('/v1/issued-documents/00000000-0000-4000-8000-000000000000/repeat', { headers: w.on })).status).toBe(404);
  });

  it('a document\'s repeat is 404 while the flag is off', async () => {
    const h = harness(false);
    const w = await world(h);
    expect((await h.app.request(`/v1/issued-documents/${w.invoice.id}/repeat`, { headers: w.on })).status).toBe(404);
  });

  it('skip advances like an issue; at most three missed dates are listed, the rest counted', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule();
    h.setNow(new Date('2027-04-07T09:00:00Z'));
    const items = await w.due();
    expect(items.map((i: Record<string, unknown>) => i.date)).toEqual(['2027-02-06', '2027-03-06', '2027-04-06']);
    expect((items[0]!.repeat as { overflow: number }).overflow).toBe(2);
    expect((await w.post(`/v1/repeat-schedules/${s.id}/skip`, { date: '2027-04-06' })).status).toBe(200);
    expect((await w.due()).map((i: Record<string, unknown>) => i.date)).toEqual(['2027-01-06', '2027-02-06', '2027-03-06']);
    expect((await read(await w.post(`/v1/repeat-schedules/${s.id}/skip`, { date: '2027-04-05' }))).error.details.reason).toBe('REPEAT_DATE_INVALID');
  });

  it('13 dates with nobody acting: no document, no Owed, no allocation (it only proposes)', async () => {
    const h = harness();
    const w = await world(h);
    await w.schedule();
    const docs = async () => (await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items.length;
    const owed = async () => (await read(await h.app.request(`/v1/receivables?customerId=${w.customer.id}`, { headers: w.on }))).items.length;
    const [d0, o0] = [await docs(), await owed()];
    // 13 dates (Dec 2026 to Dec 2027), each passed with nobody acting (the test sessions last 400 days).
    for (let month = 0; month <= 12; month++) {
      h.setNow(new Date(Date.UTC(2026, 11 + month, 7, 9)));
      await w.due();
      await h.app.request('/v1/documents-due/count', { headers: w.on });
    }
    expect(await docs()).toBe(d0);
    expect(await owed()).toBe(o0);
    expect((await h.store.issuing.counters(w.profileId)).find((c) => c.docType === 'TAX_INVOICE')?.next).toBe(2);
  });

  it('pauses itself when its customer is archived, and lists nothing then', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule();
    await h.store.customers.archive(w.profileId, w.customer.id, h.now());
    h.setNow(new Date('2026-12-06T09:00:00Z'));
    expect(await w.due()).toEqual([]);
    expect(await read(await h.app.request(`/v1/repeat-schedules/${s.id}`, { headers: w.on }))).toMatchObject({ state: 'PAUSED', pausedReason: 'CUSTOMER_ARCHIVED' });
  });

  it('pause, resume (the pause\'s dates are not owed), end by count, and If-Match on a change', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule({ end: { kind: 'count', count: 2 } });
    expect((await w.post(`/v1/repeat-schedules/${s.id}/pause`, {})).status).toBe(200);
    h.setNow(new Date('2027-01-10T09:00:00Z'));
    expect(await w.due()).toEqual([]);
    expect((await w.post(`/v1/repeat-schedules/${s.id}/resume`, {})).status).toBe(200);
    expect(await w.due()).toEqual([]);
    const stale = await h.app.request(`/v1/repeat-schedules/${s.id}`, json({ day: 0 }, { ...w.on, 'If-Match': '1' }, 'PATCH'));
    expect((await read(stale)).error.details.reason).toBe('VERSION_MISMATCH');
    const current = (await read(await h.app.request(`/v1/repeat-schedules/${s.id}`, { headers: w.on }))).version;
    expect((await h.app.request(`/v1/repeat-schedules/${s.id}`, json({ day: 0 }, { ...w.on, 'If-Match': String(current) }, 'PATCH'))).status).toBe(200);
    h.setNow(new Date('2027-01-31T09:00:00Z'));
    expect((await w.due()).map((i: Record<string, unknown>) => i.date)).toEqual(['2027-01-31']);
    expect((await w.issueDate(s.id, '2027-01-31')).status).toBe(201);
    // The paused month's date (31 Dec) is not listed, but may still be skipped; then every date is done and it ends.
    expect((await w.post(`/v1/repeat-schedules/${s.id}/skip`, { date: '2026-12-31' })).status).toBe(200);
    expect((await read(await h.app.request(`/v1/repeat-schedules/${s.id}`, { headers: w.on }))).state).toBe('ENDED');
  });

  it('refuses a quote or receipt, a mismatching issue, and answers 404 while REPEAT_DOCUMENTS is off', async () => {
    const h = harness();
    const w = await world(h);
    const s = await w.schedule();
    h.setNow(new Date('2026-12-06T09:00:00Z'));
    const start = await read(await h.app.request(`/v1/repeat-schedules/${s.id}/issue-start?date=2026-12-06`, { headers: w.on }));
    expect((await read(await w.post('/v1/issued-documents', { ...start, currency: 'USD' }))).error.details).toMatchObject({ reason: 'REPEAT_MISMATCH' });
    expect((await read(await w.post('/v1/issued-documents', { ...start, fromRepeat: { scheduleId: s.id, date: '2026-12-07' } }))).error.details.reason).toBe('REPEAT_DATE_INVALID');
    const off = harness(false);
    const w2 = await world(off);
    expect((await w2.post('/v1/repeat-schedules', { fromDocumentId: w2.invoice.id, interval: 1, day: 6, firstDate: '2026-12-06', end: { kind: 'none' } })).status).toBe(404);
    expect((await read(await off.app.request('/v1/me', { headers: w2.owner.auth }))).user.features).not.toContain('repeat_documents');
  });
});

describe('the schedule rules (pure)', () => {
  const t = { interval: 1, day: 1, firstDate: '2026-01-31', end: { kind: 'none' as const }, dueFrom: null, pausedAt: null, endedAt: null };
  it('clamps the day and handles the last day, two months and a year', () => {
    expect(occurrences({ ...t, day: 0 }, '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrences({ ...t, day: 28, firstDate: '2028-02-01' }, '2028-03-31')).toEqual(['2028-02-28', '2028-03-28']);
    expect(occurrences({ ...t, interval: 2, day: 15, firstDate: '2026-01-15' }, '2026-06-30')).toEqual(['2026-01-15', '2026-03-15', '2026-05-15']);
    expect(occurrences({ ...t, interval: 3, day: 10, firstDate: '2026-01-10' }, '2026-12-31')).toEqual(['2026-01-10', '2026-04-10', '2026-07-10', '2026-10-10']);
    expect(occurrences({ ...t, interval: 12, day: 1, firstDate: '2026-03-01' }, '2028-12-31')).toEqual(['2026-03-01', '2027-03-01', '2028-03-01']);
    expect(occurrences({ ...t, day: 10, firstDate: '2026-01-20' }, '2026-03-31')).toEqual(['2026-02-10', '2026-03-10']);
  });
  it('ends by date or count, and knows its dates', () => {
    expect(occurrences({ ...t, day: 5, firstDate: '2026-01-05', end: { kind: 'count', count: 2 } }, '2027-01-01')).toEqual(['2026-01-05', '2026-02-05']);
    expect(occurrences({ ...t, day: 5, firstDate: '2026-01-05', end: { kind: 'date', date: '2026-03-04' } }, '2027-01-01')).toEqual(['2026-01-05', '2026-02-05']);
    expect(isOccurrence({ ...t, day: 5, firstDate: '2026-01-05' }, '2026-02-05')).toBe(true);
    expect(isOccurrence({ ...t, day: 5, firstDate: '2026-01-05' }, '2026-02-06')).toBe(false);
    expect(finished({ ...t, day: 5, firstDate: '2026-01-05', end: { kind: 'count', count: 2 } }, new Set(['2026-01-05', '2026-02-05']))).toBe(true);
    expect(timingError({ interval: 3, day: 1, firstDate: '2026-01-01', end: { kind: 'none' } })).toBeNull();
    expect(timingError({ interval: 4, day: 1, firstDate: '2026-01-01', end: { kind: 'none' } })).toBe('INTERVAL_INVALID');
  });
  it('a pause and dueFrom hold back the dates', () => {
    const base = { ...t, day: 5, firstDate: '2026-01-05' };
    expect(dueOccurrences({ ...base, pausedAt: new Date() }, new Set(), '2026-03-10').dates).toEqual([]);
    expect(dueOccurrences({ ...base, dueFrom: '2026-03-01' }, new Set(), '2026-03-10').dates).toEqual(['2026-03-05']);
  });
});
