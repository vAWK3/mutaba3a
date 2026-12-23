import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { overdueItemsOf } from '../reminders/customer-reminder.js';
import { collectionsDueToday } from '../collections/due.js';
import { renderPush } from '../push/messages.js';
import type { PushRequest } from '../push/ports.js';
import type { PushService } from '../push/service.js';
import type { HomeCard } from '../home/types.js';
import { reroleMember } from './helpers/roles.js';
import { ADMIN, businessOf, idem, issuingHarness, JOB, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2322 (epic MUT-2321): Collections over the routes, on the memory store. The clock is T0 (2026-11-06 09:00 UTC, a
 * Friday, 11:00 in Jerusalem); the invoice is dated 2026-10-01 and due 2026-10-15, so with Israel's defaults friendly
 * was due 10-18, firm 10-25, final 11-05, pre-legal 11-19. No name, phone, amount or date may reach an event.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness(options: { on?: boolean; reminders?: boolean; push?: PushService } = {}) {
  const events = memoryServerEvents();
  return { ...issuingHarness({ store: new MemoryLedgerStore(), customerReminders: options.reminders ?? true, collections: options.on ?? true, businessHome: true, serverEvents: events, ...(options.push ? { push: options.push } : {}) }), events };
}
type H = ReturnType<typeof harness> & AccountantHarness;

async function world(h: H) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', phone: '+972 52-123-4567', email: 'acme@example.test' }, { ...on, ...idem() })));
  // MUT-2338: these flows run the whole sequence and the collection file.
  await h.store.customers.setCollectionLevel(profileId, customer.id, 'ESCALATE');
  const post = (path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) => h.app.request(path, json(body, { ...on, ...idem(), ...headers }));
  const get = (path: string) => h.app.request(path, { headers: on });
  const invoice = (over: Record<string, unknown> = {}) =>
    post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-10-01', dueDate: '2026-10-15', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }], ...over });
  const seq = `/v1/customers/${customer.id}/collections/ILS`;
  return { owner, profileId, on, customerId: customer.id as string, post, get, invoice, seq };
}

const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });

describe('Collections: sequences (MUT-2322)', () => {
  it('starts on a late customer, computes the next step, and refuses a second one or one with nothing overdue', async () => {
    const h = harness();
    const w = await world(h);
    expect(await reasonOf(await w.post(`${w.seq}/start`, {}))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    expect((await w.invoice()).status).toBe(201);
    const started = await w.post(`${w.seq}/start`, {});
    expect(started.status).toBe(201);
    const body = await read(started);
    expect(body).toMatchObject({ state: 'ACTIVE', anchorOn: '2026-10-15', startedBy: 'person', version: 1, stepsSent: [], nextStep: { stage: 'friendly', dueOn: '2026-10-18', due: true, deadlineOn: null } });
    expect(await reasonOf(await w.post(`${w.seq}/start`, {}))).toEqual({ status: 409, reason: 'SEQUENCE_EXISTS' });
    // Another currency has nothing to chase.
    expect(await reasonOf(await w.post(`/v1/customers/${w.customerId}/collections/USD/start`, {}))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    const audit = await h.store.audit.list(w.profileId, { action: 'collections.sequence_started' }, { limit: 5, cursor: null });
    expect(audit.items[0]?.metadata).toEqual({ currency: 'ILS' });
    expect(h.events.events.filter((e) => e.name.startsWith('collection_'))).toEqual([{ name: 'collection_sequence_started', properties: { trigger: 'owner', level: 'escalate' } }]);
  });

  it('a send through Remind records the due step (manual Remind counts), then the next stage; a stage asked for must be the next', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const started = await read(await w.post(`${w.seq}/start`, {}));
    const reminders = `/v1/customers/${w.customerId}/reminders`;
    // The draft says which step it would record, with the quiet flag (Friday 11:00 in Jerusalem: not quiet).
    expect(await read(await w.post(`${reminders}/draft`, { currency: 'ILS' }))).toMatchObject({ stage: 'friendly', sequenceId: started.id, deadlineOn: null, quietNow: false });
    expect(await reasonOf(await w.post(`${reminders}/draft`, { currency: 'ILS', stage: 'final' }))).toEqual({ status: 409, reason: 'STAGE_NOT_NEXT' });
    expect(await reasonOf(await w.post(reminders, { currency: 'ILS', channel: 'whatsapp', sequenceId: '00000000-0000-4000-8000-000000000001' }))).toEqual({ status: 409, reason: 'SEQUENCE_NOT_ACTIVE' });
    const sent = await read(await w.post(reminders, { currency: 'ILS', channel: 'whatsapp' }));
    expect(sent.stage).toBe('friendly');
    // Firm: due 10-25, but friendly went out today, so 7 days from now.
    const view = await read(await w.get(`/v1/customers/${w.customerId}/collections`));
    expect(view.currencies[0].sequence).toMatchObject({ stepsSent: [{ stage: 'friendly', on: '2026-11-06' }], nextStep: { stage: 'firm', dueOn: '2026-11-13', due: false } });
    // Sending firm early, by name, is allowed: it is the next one.
    expect((await read(await w.post(reminders, { currency: 'ILS', channel: 'copy', stage: 'firm', sequenceId: started.id }))).stage).toBe('firm');
    const stepEvents = h.events.events.filter((e) => e.name === 'collection_step_sent').map((e) => e.properties);
    expect(stepEvents).toEqual([
      { stage: 'friendly', channel: 'whatsapp', days_late_bucket: 'd8_30', is_manual_remind: true },
      { stage: 'firm', channel: 'copy', days_late_bucket: 'd8_30', is_manual_remind: false },
    ]);
    expect(JSON.stringify(h.events.events)).not.toMatch(/Acme|972|1000|1180|2026-/);
    // Before the final step is due, a send is a plain reminder.
    const third = await read(await w.post(reminders, { currency: 'ILS', channel: 'email' }));
    expect(third.stage).toBeNull();
  });

  it('pauses (a promise needs its day), resumes, stops; If-Match guards each change', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const started = await read(await w.post(`${w.seq}/start`, {}));
    expect(await reasonOf(await w.post(`${w.seq}/pause`, { reason: 'PROMISED' }))).toEqual({ status: 422, reason: 'REQUIRED' });
    expect(await reasonOf(await w.post(`${w.seq}/pause`, { reason: 'DISPUTED', promisedOn: '2026-11-20' }))).toEqual({ status: 422, reason: 'FIELD_NOT_ALLOWED' });
    expect(await reasonOf(await w.post(`${w.seq}/pause`, { reason: 'PROMISED', promisedOn: '2026-11-06' }))).toEqual({ status: 422, reason: 'PROMISE_OUT_OF_RANGE' });
    expect(await reasonOf(await w.post(`${w.seq}/pause`, { reason: 'DISPUTED' }, { 'if-match': '7' }))).toEqual({ status: 409, reason: 'VERSION_MISMATCH' });
    const paused = await read(await w.post(`${w.seq}/pause`, { reason: 'DISPUTED' }, { 'if-match': String(started.version) }));
    expect(paused).toMatchObject({ state: 'PAUSED', pauseReason: 'DISPUTED', nextStep: null, version: 2 });
    // Paused: a send is a plain reminder.
    expect((await read(await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'copy' }))).stage).toBeNull();
    expect(await reasonOf(await w.post(`${w.seq}/pause`, { reason: 'OTHER' }))).toEqual({ status: 409, reason: 'SEQUENCE_NOT_ACTIVE' });
    const resumed = await read(await w.post(`${w.seq}/resume`, {}));
    expect(resumed).toMatchObject({ state: 'ACTIVE', pauseReason: null, nextStep: { stage: 'friendly', due: true } });
    expect(await reasonOf(await w.post(`${w.seq}/resume`, {}))).toEqual({ status: 409, reason: 'SEQUENCE_NOT_PAUSED' });
    const stopped = await read(await w.post(`${w.seq}/stop`, {}));
    expect(stopped).toMatchObject({ state: 'ENDED', endReason: 'STOPPED', nextStep: null });
    expect(await reasonOf(await w.post(`${w.seq}/stop`, {}))).toEqual({ status: 404, reason: 'NO_SEQUENCE' });
    expect(h.events.events.filter((e) => e.name.startsWith('collection_sequence')).map((e) => [e.name, e.properties])).toEqual([
      ['collection_sequence_started', { trigger: 'owner', level: 'escalate' }],
      ['collection_sequence_paused', { reason: 'disputed' }],
      ['collection_sequence_resumed', { by: 'owner' }],
      ['collection_sequence_ended', { reason: 'stopped', stage_reached: 'none' }],
    ]);
    // A new sequence may start after a stop.
    expect((await w.post(`${w.seq}/start`, {})).status).toBe(201);
  });

  it('logs a call, a meeting and a registered letter; a call while a step is due is that step; a promise pauses until its day', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const attempts = `/v1/customers/${w.customerId}/contact-attempts`;
    // Before any sequence: a plain logged contact.
    const meeting = await read(await w.post(attempts, { currency: 'ILS', channel: 'in_person', on: '2026-11-01' }));
    expect(meeting).toMatchObject({ stage: null, sequence: null });
    expect(await reasonOf(await w.post(attempts, { currency: 'ILS', channel: 'phone_call', registered: true }))).toEqual({ status: 422, reason: 'FIELD_NOT_ALLOWED' });
    expect(await reasonOf(await w.post(attempts, { currency: 'ILS', channel: 'phone_call', on: '2026-11-07' }))).toEqual({ status: 422, reason: 'CONTACT_DAY_OUT_OF_RANGE' });
    expect(await reasonOf(await w.post(attempts, { currency: 'USD', channel: 'phone_call' }))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    await w.post(`${w.seq}/start`, {});
    const call = await read(await w.post(attempts, { currency: 'ILS', channel: 'phone_call', promisedOn: '2026-11-20' }));
    expect(call).toMatchObject({ stage: 'friendly', sequence: { state: 'PAUSED', pauseReason: 'PROMISED', promisedOn: '2026-11-20' } });
    const letter = await read(await w.post(attempts, { currency: 'ILS', channel: 'letter', registered: true }));
    expect(letter.stage).toBeNull();
    const view = await read(await w.get(`/v1/customers/${w.customerId}/collections`));
    expect(view.currencies).toHaveLength(1);
    expect(view.currencies[0]).toMatchObject({ currency: 'ILS', overdueCount: 1, outstanding: '1180.00', oldestDueOn: '2026-10-15', attempts: 3 });
    expect(view.currencies[0].contacts.map((x: { channel: string; stage: string | null; registered: boolean | null }) => [x.channel, x.stage, x.registered])).toEqual([
      ['letter', null, true],
      ['phone_call', 'friendly', null],
      ['in_person', null, null],
    ]);
    // Hand-logged contacts never reach the reminders' history (the shipped phone knows only the four sends).
    expect((await read(await w.get(`/v1/customers/${w.customerId}/reminders`))).items).toEqual([]);
    // Undo today's letter.
    expect((await w.post(`/v1/customer-reminders/${letter.id}/undo`, {})).status).toBe(204);
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].attempts).toBe(2);
    expect(h.events.events.filter((e) => e.name === 'collection_attempt_logged').map((e) => e.properties)).toEqual([{ channel: 'in_person' }, { channel: 'phone_call' }, { channel: 'letter' }]);
    const audit = await h.store.audit.list(w.profileId, { action: 'collections.attempt_logged' }, { limit: 5, cursor: null });
    expect(JSON.stringify(audit.items.map((a) => a.metadata))).not.toMatch(/Acme|1180|2026-/);
  });

  it('the daily run ends a settled sequence, resumes a lapsed promise from its day, and runs twice to the same end', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    await w.post(`${w.seq}/pause`, { reason: 'PROMISED', promisedOn: '2026-11-10' });
    const sweep = () => h.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB });
    expect(await read(await sweep())).toEqual({ ended: 0, resumed: 0, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 });
    h.setNow(new Date('2026-11-11T09:00:00Z'));
    expect(await read(await sweep())).toEqual({ ended: 0, resumed: 1, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 });
    expect(await read(await sweep())).toEqual({ ended: 0, resumed: 0, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 });
    const resumed = (await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].sequence;
    expect(resumed).toMatchObject({ state: 'ACTIVE', anchorOn: '2026-11-10', promisedOn: null, nextStep: { stage: 'friendly', dueOn: '2026-11-13' } });
    // Nothing left owed (here written off; a payment or a credit reads the same): reads as ended at once, recorded by the run.
    const receivableId = (await read(await w.get('/v1/receivables?status=OPEN'))).items[0].id as string;
    expect((await w.post(`/v1/receivables/${receivableId}/write-off`, { reason: 'Settled outside' })).status).toBe(200);
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies).toEqual([expect.objectContaining({ overdueCount: 0, sequence: expect.objectContaining({ state: 'ENDED', endReason: 'PAID', endedAt: null }) })]);
    expect(await read(await sweep())).toEqual({ ended: 1, resumed: 0, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 });
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies).toEqual([]);
    expect(h.events.events.filter((e) => e.name === 'collection_sequence_ended').map((e) => e.properties)).toEqual([{ reason: 'paid', stage_reached: 'none' }]);
    expect(h.events.events.filter((e) => e.name === 'collection_sequence_resumed').map((e) => e.properties)).toEqual([{ by: 'promise_lapsed' }]);
  });

  it('an archived customer’s collection ends (the daily run, when the archive itself did not)', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'copy' });
    await h.store.customers.archive(w.profileId, w.customerId, h.now());
    expect(await read(await h.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB }))).toEqual({ ended: 1, resumed: 0, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 });
    expect(h.events.events.filter((e) => e.name === 'collection_sequence_ended').map((e) => e.properties)).toEqual([{ reason: 'customer_archived', stage_reached: 'friendly' }]);
  });

  it('auto start only where the policy says, never over a sequence the owner stopped', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const sweep = async () => read(await h.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB }));
    expect((await sweep()).started).toBe(0);
    const policy = await read(await w.get('/v1/collections/policy'));
    expect(policy).toMatchObject({ version: 1, custom: false, autoStart: false, minDaysBetweenSteps: 7, stages: [{ key: 'friendly', offsetDays: 3 }, { key: 'firm', offsetDays: 10 }, { key: 'final', offsetDays: 21, deadlineDays: 7 }, { key: 'prelegal', offsetDays: 35, deadlineDays: 30 }] });
    const put = (body: Record<string, unknown>, version: number) => h.app.request('/v1/collections/policy', json(body, { ...w.on, 'if-match': String(version) }, 'PUT'));
    expect(await reasonOf(await put({ autoStart: true, stages: [{ key: 'firm', offsetDays: 9, deadlineDays: null }, { key: 'friendly', offsetDays: 12, deadlineDays: null }], minDaysBetweenSteps: null }, 1))).toEqual({ status: 422, reason: 'STAGES_INVALID' });
    const saved = await read(await put({ autoStart: true, stages: null, minDaysBetweenSteps: null }, 1));
    expect(saved).toMatchObject({ version: 2, custom: true, autoStart: true });
    expect(await reasonOf(await put({ autoStart: false, stages: null, minDaysBetweenSteps: null }, 1))).toEqual({ status: 409, reason: 'VERSION_MISMATCH' });
    expect((await sweep()).started).toBe(1);
    expect((await sweep()).started).toBe(0);
    expect(h.events.events.filter((e) => e.name === 'collection_sequence_started').map((e) => e.properties)).toEqual([{ trigger: 'auto', level: 'escalate' }]);
    expect((await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].sequence.startedBy).toBe('auto');
    await w.post(`${w.seq}/stop`, {});
    expect((await sweep()).started).toBe(0);
  });

  it('lists steps due, active and paused, oldest started first, without amounts', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    expect((await read(await w.get('/v1/collections'))).items).toEqual([]);
    await w.post(`${w.seq}/start`, {});
    const due = await read(await w.get('/v1/collections?state=due'));
    expect(due).toEqual({ items: [expect.objectContaining({ customerId: w.customerId, customerName: 'Acme Digital Ltd.', currency: 'ILS', state: 'ACTIVE', stage: 'friendly', dueOn: '2026-10-18', file: null })], nextCursor: null, closedFiles: [] });
    expect(JSON.stringify(due)).not.toMatch(/1180|1000/);
    await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'copy' });
    expect((await read(await w.get('/v1/collections?state=due'))).items).toEqual([]);
    expect((await read(await w.get('/v1/collections?state=active'))).items[0]).toMatchObject({ stage: 'firm', dueOn: '2026-11-13' });
    await w.post(`${w.seq}/pause`, { reason: 'PAYMENT_PLAN' });
    expect((await read(await w.get('/v1/collections?state=paused'))).items[0]).toMatchObject({ state: 'PAUSED', pauseReason: 'PAYMENT_PLAN', stage: null });
  });

  it('Home: the step card replaces the overdue card for that customer, and is absent while the flag is off', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const home = async () => (await read(await h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).needsYou.cards as Array<{ type: string; target: { params: Record<string, string> }; subject?: { name?: string }; dueOn?: string }>;
    expect((await home()).map((c) => c.type)).toContain('overdue_owed');
    await w.post(`${w.seq}/start`, {});
    const cards = await home();
    expect(cards.map((c) => c.type)).not.toContain('overdue_owed');
    const step = cards.find((c) => c.type === 'collection_steps_due')!;
    expect(step).toMatchObject({ dueOn: '2026-10-18', items: [{ name: 'Acme Digital Ltd.' }], target: { route: 'remind', params: { customerId: w.customerId, currency: 'ILS', stage: 'friendly' } } });
    expect(JSON.stringify(cards)).not.toMatch(/1180|1000/);
    // Sent: no step due today; the overdue card stays away while the customer is chased.
    await w.post(`/v1/customers/${w.customerId}/reminders`, { currency: 'ILS', channel: 'copy' });
    expect((await home()).map((c) => c.type)).not.toContain('collection_steps_due');
  });

  it('Home: the step card holds at most the daily cap (MUT-2389)', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    for (let i = 0; i < 6; i++) {
      const other = await read(await h.app.request('/v1/customers', json({ name: `Late ${i}` }, { ...w.on, ...idem() })));
      expect((await w.invoice({ customerId: other.id })).status).toBe(201);
      expect((await w.post(`/v1/customers/${other.id}/collections/ILS/start`, {})).status).toBe(201);
    }
    const cards = (await read(await h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).needsYou.cards as Array<{ type: string; items?: unknown[] }>;
    expect(cards.find((c) => c.type === 'collection_steps_due')!.items).toHaveLength(5);
  });

  it('MUT-2389: a replayed write under one Idempotency-Key writes once; without a key nothing changes', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    const contacts = async () => (await read(await w.get(`/v1/customers/${w.customerId}/collections`))).currencies[0].attempts as number;
    const attempts = `/v1/customers/${w.customerId}/contact-attempts`;
    const reminders = `/v1/customers/${w.customerId}/reminders`;
    for (const [path, body, other] of [
      [attempts, { currency: 'ILS', channel: 'phone_call' }, { currency: 'ILS', channel: 'in_person' }],
      [reminders, { currency: 'ILS', channel: 'whatsapp' }, { currency: 'ILS', channel: 'email' }],
    ] as const) {
      const before = await contacts();
      const key = { 'idempotency-key': `outbox-${before}-0001` };
      const first = await w.post(path, body, key);
      expect(first.status).toBe(201);
      const again = await w.post(path, body, key);
      expect(again.status).toBe(201);
      expect(await read(again)).toEqual(await read(first));
      expect(await contacts()).toBe(before + 1);
      expect(await reasonOf(await w.post(path, other, key))).toMatchObject({ status: 422 });
    }
    // No header: each request writes, as before.
    const before = await contacts();
    const bare = () => h.app.request(attempts, json({ currency: 'ILS', channel: 'phone_call' }, w.on));
    expect((await bare()).status).toBe(201);
    expect((await bare()).status).toBe(201);
    expect(await contacts()).toBe(before + 2);
    // A replayed stop does not end a run started again in between.
    const stopKey = { 'idempotency-key': 'outbox-stop-0001' };
    expect((await w.post(`${w.seq}/stop`, {}, stopKey)).status).toBe(200);
    expect((await w.post(`${w.seq}/start`, {})).status).toBe(201);
    expect((await w.post(`${w.seq}/stop`, {}, stopKey)).status).toBe(200);
    expect((await read(await w.get('/v1/collections?state=active'))).items).toHaveLength(1);
  });

  it('is dark while off (404, no feature, no job), needs customer reminders, and is for business profiles only', async () => {
    const off = harness({ on: false });
    const w = await world(off);
    await w.invoice();
    expect((await w.post(`${w.seq}/start`, {})).status).toBe(404);
    expect((await w.get('/v1/collections/policy')).status).toBe(404);
    expect((await off.app.request('/jobs/v1/collections/sweep', { method: 'POST', headers: JOB })).status).toBe(404);
    expect((await read(await off.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('collections');
    // The draft keeps its old shape.
    expect(await read(await w.post(`/v1/customers/${w.customerId}/reminders/draft`, { currency: 'ILS', stage: 'friendly' }))).not.toHaveProperty('quietNow');
    const noReminders = harness({ reminders: false });
    const v = await world(noReminders);
    expect((await v.get('/v1/collections/policy')).status).toBe(404);
    expect((await read(await noReminders.app.request('/v1/me', { headers: v.owner.auth }))).user.features).not.toContain('collections');
    const on = harness();
    const u = await world(on);
    expect((await read(await on.app.request('/v1/me', { headers: u.owner.auth }))).user.features).toContain('collections');
    expect(await reasonOf(await on.app.request('/v1/collections/policy', { headers: u.owner.on(u.owner.personalId) }))).toEqual({ status: 404, reason: 'NOT_A_BUSINESS_PROFILE' });
  });

  it('an accountant reads but changes nothing', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    const acc = await shared(h, w.owner, w.profileId);
    const as = acc.on(w.profileId);
    expect((await h.app.request(`/v1/customers/${w.customerId}/collections`, { headers: as })).status).toBe(200);
    expect((await h.app.request('/v1/collections?state=active', { headers: as })).status).toBe(200);
    expect((await h.app.request('/v1/collections/policy', { headers: as })).status).toBe(200);
    expect((await h.app.request(`${w.seq}/pause`, json({ reason: 'OTHER' }, { ...as, ...idem() }))).status).toBe(403);
    expect((await h.app.request(`/v1/customers/${w.customerId}/contact-attempts`, json({ currency: 'ILS', channel: 'phone_call' }, { ...as, ...idem() }))).status).toBe(403);
    expect((await h.app.request('/v1/collections/policy', json({ autoStart: true, stages: null, minDaysBetweenSteps: null }, { ...as, 'if-match': '1' }, 'PUT'))).status).toBe(403);
  });
});

describe('overdueItemsOf: a written-off part is never owed (MUT-2322 T8 regression)', () => {
  it('after a write-off is partly undone, only the reopened part is listed', async () => {
    const h = harness();
    const w = await world(h);
    await w.invoice();
    const receivableId = (await read(await w.get('/v1/receivables?status=OPEN'))).items[0].id as string;
    expect((await w.post(`/v1/receivables/${receivableId}/write-off`, { date: '2026-11-06', reason: 'Gone' })).status).toBe(200);
    const org = (await h.store.organizations.getById(w.profileId))!;
    expect(await overdueItemsOf(h.store, org, w.customerId, 'ILS', h.now())).toEqual([]);
    // 180.00 of the 1,180.00 owed again; 1,000.00 stays written off (the row is OPEN with writtenOffMinor > 0).
    expect((await h.store.receivables.undoWriteOff(w.profileId, receivableId, { amountMinor: 18_000n }, h.now())).kind).toBe('done');
    const items = await overdueItemsOf(h.store, org, w.customerId, 'ILS', h.now());
    expect(items.map((i) => i.outstandingMinor)).toEqual([18_000n]);
  });
});

describe('Collections: the customer’s level (MUT-2338)', () => {
  async function late(h: H) {
    const w = await world(h);
    // Back to a customer with no level of their own.
    const fresh = await read(await w.post('/v1/customers', { name: 'Fresh Ltd.' }));
    const base = `/v1/customers/${fresh.id}/collections`;
    expect((await w.invoice({ customerId: fresh.id })).status).toBe(201);
    const put = (level: string) => h.app.request(`${base}/level`, json({ level }, w.on, 'PUT'));
    const read_ = async () => read(await w.get(base));
    return { ...w, customerId: fresh.id as string, base, put, view: read_ };
  }
  const events = (h: H, name: string) => h.events.events.filter((e) => e.name === name).map((e) => e.properties);

  it('defaults to reminders only: two stages, no collection file; escalating is audited, idempotent and brings the file', async () => {
    const h = harness();
    const w = await late(h);
    expect((await w.post(`${w.base}/ILS/start`, {})).status).toBe(201);
    const before = await w.view();
    expect(before).toMatchObject({ level: 'REMINDERS', levelSource: 'default', levelEditable: true });
    expect(before.currencies[0].sequence.stages).toEqual(['friendly', 'firm']);
    expect(before.currencies[0].case).toEqual({ available: false });
    expect((await read(await w.get('/v1/collections'))).items[0]).toMatchObject({ level: 'REMINDERS', stages: ['friendly', 'firm'], sent: [] });

    expect(await read(await w.put('ESCALATE'))).toEqual({ customerId: w.customerId, level: 'ESCALATE', levelSource: 'customer' });
    expect((await w.put('ESCALATE')).status).toBe(200);
    const after = await w.view();
    expect(after).toMatchObject({ level: 'ESCALATE', levelSource: 'customer' });
    expect(after.currencies[0].sequence.stages).toEqual(['friendly', 'firm', 'final', 'prelegal']);
    expect(after.currencies[0].case.available).toBe(true);
    const audit = await h.store.audit.list(w.profileId, { action: 'collections.level_changed' }, { limit: 5, cursor: null });
    expect(audit.items.map((a) => a.metadata)).toEqual([{ from: 'REMINDERS', to: 'ESCALATE' }]);
    expect(events(h, 'collection_level_set')).toEqual([{ level: 'escalate', source: 'page' }]);
  });

  it('start takes a level; after firm a reminders-only run has no next step and stays active, and raising continues at final', async () => {
    const h = harness();
    const w = await late(h);
    const started = await read(await w.post(`${w.base}/ILS/start`, { level: 'REMINDERS' }));
    expect(started.stages).toEqual(['friendly', 'firm']);
    expect(events(h, 'collection_level_set')).toEqual([{ level: 'reminders', source: 'start' }]);
    expect(events(h, 'collection_sequence_started')).toEqual([{ trigger: 'owner', level: 'reminders' }]);
    const reminders = `/v1/customers/${w.customerId}/reminders`;
    expect((await read(await w.post(reminders, { currency: 'ILS', channel: 'copy', stage: 'friendly' }))).stage).toBe('friendly');
    expect((await read(await w.post(reminders, { currency: 'ILS', channel: 'copy', stage: 'firm' }))).stage).toBe('firm');
    expect((await w.view()).currencies[0].sequence).toMatchObject({ state: 'ACTIVE', nextStep: null });
    expect(await reasonOf(await w.post(reminders, { currency: 'ILS', channel: 'copy', stage: 'final' }))).toEqual({ status: 409, reason: 'STAGE_NOT_NEXT' });
    await w.put('ESCALATE');
    expect((await w.view()).currencies[0].sequence).toMatchObject({ state: 'ACTIVE', nextStep: { stage: 'final', dueOn: '2026-11-13' } });
    // Lowering again: nothing further is due, what was sent stays.
    await w.put('REMINDERS');
    expect((await w.view()).currencies[0].sequence).toMatchObject({ nextStep: null, stepsSent: [{ stage: 'friendly' }, { stage: 'firm' }] });
  });

  it('a refused start changes no level', async () => {
    const h = harness();
    const w = await late(h);
    expect(await reasonOf(await w.post(`${w.base}/USD/start`, { level: 'ESCALATE' }))).toEqual({ status: 409, reason: 'NOTHING_OVERDUE' });
    expect((await w.view()).levelSource).toBe('default');
  });

  it('owners only: not an accountant or a stranger; 404 while the flag is off', async () => {
    const h = harness();
    const w = await late(h);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await h.app.request(`${w.base}/level`, json({ level: 'ESCALATE' }, acc.on(w.profileId), 'PUT'))).status).toBe(403);
    const stranger = await person(h);
    expect((await h.app.request(`${w.base}/level`, json({ level: 'ESCALATE' }, stranger.on(w.profileId), 'PUT'))).status).toBeGreaterThanOrEqual(403);
    expect((await h.app.request(`${w.base}/level`, json({ level: 'SOMETIMES' }, w.on, 'PUT'))).status).toBe(422);
    const off = harness({ on: false });
    const o = await world(off);
    expect((await off.app.request(`/v1/customers/${o.customerId}/collections/level`, json({ level: 'ESCALATE' }, o.on, 'PUT'))).status).toBe(404);
  });
});

describe('Collections: the Reminders to send card and dismiss for today (MUT-2341)', () => {
  type W = Awaited<ReturnType<typeof world>>;
  const home = async (h: H, w: W, headers = w.on) => (await read(await h.app.request(`/v1/profiles/${w.profileId}/home`, { headers }))).needsYou.cards as HomeCard[];
  const card = async (h: H, w: W, headers?: Record<string, string>) => (await home(h, w, headers)).find((c) => c.type === 'collection_steps_due');
  const dismiss = (h: H, w: W, headers = w.on) => h.app.request(`/v1/profiles/${w.profileId}/home/dismissals`, json({ item: 'collection_steps_due' }, headers));
  const undo = (h: H, w: W) => h.app.request(`/v1/profiles/${w.profileId}/home/dismissals/collection_steps_due`, { method: 'DELETE', headers: w.on });
  async function chased(w: W, count: number) {
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    for (let i = 1; i < count; i++) {
      const customer = await read(await w.post('/v1/customers', { name: `Client ${i}` }));
      await w.invoice({ customerId: customer.id, dueDate: `2026-10-${16 + i}` });
      expect((await w.post(`/v1/customers/${customer.id}/collections/ILS/start`, {})).status).toBe(201);
    }
  }

  it('is one card with a row per due step, oldest first, capped, with the track and no amount', async () => {
    const h = harness();
    const w = await world(h);
    await chased(w, 6);
    const cards = await home(h, w);
    expect(cards.map((c) => c.type)).not.toContain('collection_step_due');
    const found = cards.filter((c) => c.type === 'collection_steps_due');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: 'collection_steps_due', urgency: 'overdue', dueOn: '2026-10-18', count: 5, target: { route: 'remind', params: { customerId: w.customerId, currency: 'ILS', stage: 'friendly' } } });
    const rows = found[0]!.items!;
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({ customerId: w.customerId, name: 'Acme Digital Ltd.', currency: 'ILS', stage: 'friendly', dueOn: '2026-10-18', level: 'ESCALATE', stages: ['friendly', 'firm', 'final', 'prelegal'], sent: [] });
    expect(rows.map((i) => i.name)).toEqual(['Acme Digital Ltd.', 'Client 1', 'Client 2', 'Client 3', 'Client 4']);
    expect(Object.keys(rows[0]!)).not.toContain('outstanding');
  });

  it('dismissed until tomorrow for that person only, later steps included; undo brings it back; the next day it returns', async () => {
    const h = harness();
    const w = await world(h);
    await chased(w, 1);
    const acc = await person(h);
    await h.store.memberships.grant(acc.userId, w.profileId, h.now());
    await reroleMember(h.store, acc.userId, w.profileId, 'BOOKKEEPER');
    expect((await read(await dismiss(h, w)))).toEqual({ item: 'collection_steps_due', until: '2026-11-07' });
    expect((await dismiss(h, w)).status).toBe(200);
    expect(await card(h, w)).toBeUndefined();
    expect(await card(h, w, acc.on(w.profileId))).toBeDefined();
    // A step falling due later the same day does not bring it back.
    const later = await read(await w.post('/v1/customers', { name: 'Later Ltd.' }));
    await w.invoice({ customerId: later.id });
    await w.post(`/v1/customers/${later.id}/collections/ILS/start`, {});
    expect(await card(h, w)).toBeUndefined();
    expect((await undo(h, w)).status).toBe(204);
    expect((await undo(h, w)).status).toBe(204);
    expect((await card(h, w))?.count).toBe(2);
    await dismiss(h, w);
    h.setNow(new Date('2026-11-07T06:00:00Z'));
    expect((await card(h, w))?.count).toBe(2);
    expect(h.events.events.filter((e) => e.name.startsWith('home_item')).map((e) => [e.name, e.properties])).toEqual([
      ['home_item_dismissed', { item: 'collection_steps_due', count_bucket: 'one' }],
      ['home_item_undismissed', { item: 'collection_steps_due' }],
      ['home_item_dismissed', { item: 'collection_steps_due', count_bucket: 'two_to_five' }],
    ]);
  });

  it('collectionsDueToday counts across business profiles and leaves out a dismissed one (the push reads it)', async () => {
    const h = harness();
    const w = await world(h);
    await chased(w, 2);
    expect(await collectionsDueToday(h.store, w.owner.userId, h.now())).toEqual({ count: 2, profiles: [{ organizationId: w.profileId, count: 2, oldestDueOn: '2026-10-18' }] });
    await dismiss(h, w);
    expect(await collectionsDueToday(h.store, w.owner.userId, h.now())).toEqual({ count: 0, profiles: [] });
  });

  it('access: a stranger and an accountant are refused; flag off 404; an unknown item 422', async () => {
    const h = harness();
    const w = await world(h);
    const stranger = await person(h);
    expect((await dismiss(h, w, stranger.on(w.profileId))).status).toBe(404);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await dismiss(h, w, acc.on(w.profileId))).status).toBe(403);
    expect((await h.app.request(`/v1/profiles/${w.profileId}/home/dismissals`, json({ item: 'other' }, w.on))).status).toBe(422);
    const off = harness({ on: false });
    const o = await world(off);
    expect((await dismiss(off, o)).status).toBe(404);
    expect((await undo(off, o)).status).toBe(404);
  });
});

describe('Collections: the daily push (MUT-2339)', () => {
  const PUSH = '/jobs/v1/collections/push';
  const run = async (h: H) => read(await h.app.request(PUSH, { method: 'POST', headers: JOB }));
  async function phoned(options: Parameters<typeof harness>[0] = {}) {
    const sent: PushRequest[] = [];
    const push: PushService = { enabled: true, sendTest: async () => [], notifyUser: async (_userId, request) => (sent.push(request), { sent: 1, failed: 0, removed: 0 }) };
    const h = harness({ ...options, push });
    const w = await world(h);
    expect((await h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'owner-phone' }, w.owner.auth))).status).toBeLessThan(300);
    await w.invoice();
    await w.post(`${w.seq}/start`, {});
    return { h, w, sent };
  }

  it('one push a day with the count across profiles, the profile with the most due first', async () => {
    const { h, w, sent } = await phoned();
    expect(await run(h)).toEqual({ people: 1, sent: 1, failed: 0 });
    expect(sent).toEqual([{ kind: 'collections_due', vars: { count: 1 }, data: { profileId: w.profileId, route: `/p/${w.profileId}/home?item=collection_steps_due` } }]);
    expect(await run(h)).toEqual({ people: 0, sent: 0, failed: 0 });
    expect(h.events.events.filter((e) => e.name === 'collection_push_sent').map((e) => e.properties)).toEqual([{ count_bucket: 'one' }]);
    h.setNow(new Date('2026-11-08T07:00:00Z'));
    expect((await run(h)).sent).toBe(1);
  });

  it('nothing on a quiet day or hour, when dismissed, or with the Owed reminder off; a job token is needed', async () => {
    const { h, w, sent } = await phoned();
    const now = h.now();
    h.setNow(new Date('2026-11-07T07:00:00Z')); // Saturday
    expect((await run(h)).people).toBe(0);
    h.setNow(new Date('2026-11-06T14:30:00Z')); // Friday 16:30
    expect((await run(h)).people).toBe(0);
    h.setNow(now);
    await h.app.request(`/v1/profiles/${w.profileId}/home/dismissals`, json({ item: 'collection_steps_due' }, w.on));
    expect((await run(h)).people).toBe(0);
    await h.app.request(`/v1/profiles/${w.profileId}/home/dismissals/collection_steps_due`, { method: 'DELETE', headers: w.on });
    await h.store.reminders.updatePrefs({ userId: w.owner.userId, patch: { kinds: { owed: false } }, at: h.now() });
    expect((await run(h)).people).toBe(0);
    expect(sent).toEqual([]);
    expect((await h.app.request(PUSH, { method: 'POST' })).status).toBe(401);
    const off = harness({ on: false });
    expect((await off.app.request(PUSH, { method: 'POST', headers: JOB })).status).toBe(404);
  });

  it('words the count in each language', () => {
    const body = (count: number, locale: 'ar' | 'en' | 'he') => renderPush('collections_due', { count }, locale).body;
    expect([1, 2, 3, 11].map((n) => body(n, 'ar'))).toEqual(['تذكير واحد للإرسال اليوم', 'تذكيران للإرسال اليوم', '3 تذكيرات للإرسال اليوم', '11 تذكيرًا للإرسال اليوم']);
    expect([1, 2].map((n) => body(n, 'en'))).toEqual(['1 reminder to send today', '2 reminders to send today']);
    expect([1, 2].map((n) => body(n, 'he'))).toEqual(['תזכורת אחת לשליחה היום', '2 תזכורות לשליחה היום']);
  });
});
