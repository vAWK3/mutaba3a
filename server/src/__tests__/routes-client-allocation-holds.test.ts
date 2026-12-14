import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, JOB, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1952 (ADR-560): a held allocation number is decided by the profile's accountant, never by the owner. The owner may
 * only cancel; the accountant issues without a number (an approval the owner's re-sent issue then uses), cancels, or asks the
 * Tax Authority for a review. The Tax Authority is a scripted fake.
 */
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const HELD_TEXT = 'החשבונית הוחזקה: Acme Digital Ltd. 6000';

interface Desk {
  h: AccountantHarness;
  client: FakeTaxAuthority;
  logs: string[];
  owner: Person;
  accountant: Person;
  profileId: string;
  business: string;
  on: Record<string, string>;
  grantId: string;
  sender: FakePushSender;
}

const invoice = (customerId: string, extra: Record<string, unknown> = {}) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-05',
  currency: 'ILS',
  language: 'he',
  customerId,
  lines: [{ description: 'פיתוח אפליקציה – ספרינט 3', kind: 'SERVICE', quantity: '1', unitPrice: '6000.00' }],
  ...extra,
});

async function desk(options: { writing?: boolean; accountantWrite?: boolean; threads?: boolean; ownerLocale?: 'en' | 'ar' } = {}): Promise<Desk> {
  const client = new FakeTaxAuthority();
  const logs: string[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void logs.push(line) });
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  const threads = options.threads ? { store, push: createPushService({ store, sender, logger }), accountantMessages: true, accountantThreads: true } : {};
  const h = issuingHarness({ ...threads, taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 }, accountantWrite: options.accountantWrite ?? true, accountantOffice: true, logger });
  const owner = await person(h, { displayName: 'Nour', ...(options.ownerLocale ? { locale: options.ownerLocale } : {}) });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const business = (await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', taxId: '516123452' }, { ...on, ...idem() })))).id as string;
  const state = new URL((await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...on, origin: 'http://localhost' } }))).authorizeUrl).searchParams.get('state')!;
  expect((await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`)).status).toBe(302);
  const accountant = await shared(h, owner, profileId);
  expect((await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, accountant.auth, 'PUT'))).status).toBe(200);
  const grantId = ((await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }))).items as Array<{ id: string }>)[0]!.id;
  // With ACCOUNTANT_WRITE off the grant's write switch does not exist (404): the grant stays as it was made.
  if (options.accountantWrite !== false) expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grantId}/write`, json({ canWrite: options.writing ?? true }, owner.auth, 'PUT'))).status).toBe(200);
  return { h, client, logs, owner, accountant, profileId, business, on, grantId, sender };
}

/** The owner issues; the Tax Authority holds the number. Returns the held request's key and the refusal body. */
async function held(d: Desk): Promise<{ key: string; error: Loose }> {
  d.client.answers = [{ kind: 'held', message: HELD_TEXT }];
  const key = idem();
  const res = await d.h.app.request('/v1/issued-documents', json(invoice(d.business), { ...d.on, ...key }));
  expect(res.status).toBe(409);
  return { key: key['idempotency-key'], error: (await read(res)).error };
}

const holds = (d: Desk) => d.h.app.request(`/v1/clients/${d.profileId}/allocation-holds`, { headers: d.accountant.auth });
const decide = (d: Desk, heldKey: string, choice: string, who: Person = d.accountant) => d.h.app.request(`/v1/clients/${d.profileId}/allocation-holds/${heldKey}/decision`, json({ choice }, who.auth));

describe('a held issue (MUT-1952)', () => {
  it('the refusal carries heldKey, the owner’s choice (cancel only), the accountant’s choices and the Tax Authority’s own text; the text is not logged', async () => {
    const d = await desk();
    const { key, error } = await held(d);
    expect(error.details).toMatchObject({ reason: 'ALLOCATION_HELD', heldKey: key, choices: ['CANCEL'], accountantChoices: ['CANCEL', 'CONTINUE', 'FURTHER_OBJECTION'], authorityMessage: HELD_TEXT });
    expect(d.logs.some((l) => l.includes('"event":"issuing_request_refused"') && l.includes('ALLOCATION_HELD'))).toBe(true);
    expect(d.logs.join('\n')).not.toContain('Acme Digital');
    // Kept for the desk, and listed for the owner so a reload still finds it.
    const mine = await read(await d.h.app.request('/v1/issuing/allocation-holds', { headers: d.on }));
    expect(mine.holds).toEqual([expect.objectContaining({ heldKey: key, status: 'HELD', docType: 'TAX_INVOICE', currency: 'ILS', grossMinor: '708000', customerName: 'Acme Digital Ltd.', authorityMessage: HELD_TEXT, decidedVia: null })]);
  });

  it('a refused request carries the Tax Authority’s own text too', async () => {
    const d = await desk();
    d.client.answers = [{ kind: 'refused', errors: [{ code: 434, message: 'Invoice date is too old', param: 'invoice_date' }] }];
    const res = await d.h.app.request('/v1/issued-documents', json(invoice(d.business), { ...d.on, ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_REFUSED', authorityMessage: '434: Invoice date is too old' });
  });

  it('the owner cannot ask for a review or issue without a number; the Tax Authority hears nothing', async () => {
    const d = await desk();
    const { key } = await held(d);
    const objection = await d.h.app.request('/v1/issuing/allocation-decisions', json({ heldKey: key, choice: 'FURTHER_OBJECTION' }, d.on));
    expect(objection.status).toBe(403);
    expect((await read(objection)).error.details).toMatchObject({ reason: 'ACCOUNTANT_DECISION_REQUIRED' });
    const without = await d.h.app.request('/v1/issued-documents', json(invoice(d.business, { withoutAllocation: { heldKey: key } }), { ...d.on, ...idem() }));
    expect(without.status).toBe(409);
    expect((await read(without)).error.details).toMatchObject({ reason: 'ACCOUNTANT_APPROVAL_REQUIRED', heldKey: key, status: 'HELD' });
    expect(d.client.decisions).toEqual([]);
    expect((await read(await d.h.app.request('/v1/issued-documents', { headers: d.on }))).items).toHaveLength(0);
  });

  it('the owner can still cancel; the hold is CANCELLED by the owner', async () => {
    const d = await desk();
    const { key } = await held(d);
    expect((await d.h.app.request('/v1/issuing/allocation-decisions', json({ heldKey: key, choice: 'CANCEL' }, d.on))).status).toBe(204);
    expect(d.client.decisions).toEqual([expect.objectContaining({ choice: 'CANCEL' })]);
    expect(await d.h.store.issuing.allocationHold(d.profileId, key)).toMatchObject({ status: 'CANCELLED', decidedVia: 'OWNER' });
    const events = await d.h.store.audit.listByOrganization(d.profileId, 100);
    expect(events.find((e) => e.action === 'issued_document.allocation_decision')?.metadata).toMatchObject({ choice: 'CANCEL', via: 'owner' });
  });
});

describe('the accountant decides (MUT-1952)', () => {
  it('lists the client’s open holds with the summary and whether the grant writes', async () => {
    const d = await desk();
    const { key } = await held(d);
    const listed = await read(await holds(d));
    expect(listed.canWrite).toBe(true);
    expect(listed.holds).toEqual([expect.objectContaining({ heldKey: key, status: 'HELD', customerName: 'Acme Digital Ltd.', grossMinor: '708000', authorityMessage: HELD_TEXT })]);
    // A hold that is decided leaves the open list.
    expect((await decide(d, key, 'CANCEL')).status).toBe(200);
    expect((await read(await holds(d))).holds).toEqual([]);
  });

  it('asks the Tax Authority for a review, under the accountant’s name, from HELD only', async () => {
    const d = await desk();
    const { key } = await held(d);
    const res = await decide(d, key, 'FURTHER_OBJECTION');
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'REVIEW_REQUESTED', decidedVia: 'ACCOUNTANT' });
    expect(d.client.decisions).toEqual([expect.objectContaining({ choice: 'FURTHER_OBJECTION', userName: 'Hadi Accountant' })]);
    const again = await decide(d, key, 'FURTHER_OBJECTION');
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'ALLOCATION_HOLD_STATE', status: 'REVIEW_REQUESTED' });
    const events = await d.h.store.audit.listByOrganization(d.profileId, 100);
    expect(events.find((e) => e.action === 'issued_document.allocation_decision' && e.actorId === d.accountant.userId)?.metadata).toMatchObject({ choice: 'FURTHER_OBJECTION', via: 'accountant' });
  });

  it('approves issuing without a number: the owner’s re-sent issue then goes through, tells the Tax Authority CONTINUE, and closes the hold', async () => {
    const d = await desk();
    const { key } = await held(d);
    const res = await decide(d, key, 'CONTINUE');
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT' });
    // The Tax Authority hears CONTINUE only when the issue goes through.
    expect(d.client.decisions).toEqual([]);
    const issued = await d.h.app.request('/v1/issued-documents', json(invoice(d.business, { withoutAllocation: { heldKey: key } }), { ...d.on, ...idem() }));
    expect(issued.status, await issued.clone().text()).toBe(201);
    expect(await read(issued)).toMatchObject({ number: 1, allocationNumber: null });
    expect(d.client.decisions).toEqual([expect.objectContaining({ choice: 'CONTINUE' })]);
    expect(await d.h.store.issuing.allocationHold(d.profileId, key)).toMatchObject({ status: 'ISSUED', decidedVia: 'ACCOUNTANT', decidedByUserId: d.accountant.userId });
  });

  it('may still cancel after approving, but not approve or ask for a review twice', async () => {
    const d = await desk();
    const { key } = await held(d);
    expect((await decide(d, key, 'CONTINUE')).status).toBe(200);
    expect((await decide(d, key, 'CONTINUE')).status).toBe(409);
    expect((await decide(d, key, 'FURTHER_OBJECTION')).status).toBe(409);
    expect((await decide(d, key, 'CANCEL')).status).toBe(200);
    expect(d.client.decisions).toEqual([expect.objectContaining({ choice: 'CANCEL' })]);
    expect((await decide(d, key, 'CANCEL')).status).toBe(409);
  });

  it('a decision the Tax Authority refuses says why and leaves the hold as it was', async () => {
    const d = await desk();
    const { key } = await held(d);
    d.client.decisionRefusal = { ok: false, message: 'Not accepted', errors: [{ code: 446, message: 'user missing', param: 'user_name' }] };
    const res = await decide(d, key, 'CANCEL');
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ALLOCATION_DECISION_REFUSED', authorityMessage: 'Not accepted\n446: user missing' });
    expect(await d.h.store.issuing.allocationHold(d.profileId, key)).toMatchObject({ status: 'HELD', decidedVia: null });
  });

  it('a read-only grant sees the holds but decides nothing; ACCOUNTANT_WRITE off is the same', async () => {
    const readOnly = await desk({ writing: false });
    const first = await held(readOnly);
    const listed = await read(await holds(readOnly));
    expect(listed.canWrite).toBe(false);
    expect(listed.holds).toHaveLength(1);
    const refused = await decide(readOnly, first.key, 'CANCEL');
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'ACCOUNTANT_READ_ONLY' });
    expect(readOnly.client.decisions).toEqual([]);

    const off = await desk({ accountantWrite: false });
    const second = await held(off);
    expect((await read(await holds(off))).canWrite).toBe(false);
    expect((await decide(off, second.key, 'CANCEL')).status).toBe(403);
  });

  it('a stranger, the owner and a signed-out caller are refused', async () => {
    const d = await desk();
    const { key } = await held(d);
    const stranger = await person(d.h, { displayName: 'Not mine' });
    expect((await d.h.app.request(`/v1/clients/${d.profileId}/allocation-holds`, { headers: stranger.auth })).status).toBe(404);
    expect((await decide(d, key, 'CANCEL', stranger)).status).toBe(404);
    // The owner holds no grant on their own profile: the accountant's door is not theirs.
    expect((await decide(d, key, 'CONTINUE', d.owner)).status).toBe(404);
    expect((await d.h.app.request(`/v1/clients/${d.profileId}/allocation-holds`)).status).toBe(401);
    expect(await d.h.store.issuing.allocationHold(d.profileId, key)).toMatchObject({ status: 'HELD' });
  });

  it('an unknown hold is 404, and a revoked accountant decides nothing', async () => {
    const d = await desk();
    const { key } = await held(d);
    expect((await decide(d, '00000000-0000-4000-8000-000000000000', 'CANCEL')).status).toBe(404);
    expect((await d.h.app.request(`/v1/profiles/${d.profileId}/accountants/${d.grantId}`, { method: 'DELETE', headers: d.owner.auth })).status).toBeLessThan(300);
    expect((await decide(d, key, 'CANCEL')).status).toBe(404);
  });
});

describe('the owner is told of the accountant’s decision (MUT-1952)', () => {
  const dispatch = async (d: Desk) => {
    for (let i = 0; i < 3; i++) {
      await new Promise((r) => setTimeout(r, 5));
      await d.h.app.request('/jobs/v1/accountant-messages/dispatch', { method: 'POST', headers: JOB });
    }
  };
  const ownerThreads = async (d: Desk) => (await read(await d.h.app.request(`/v1/threads?profileId=${d.profileId}`, { headers: d.owner.auth }))).threads as Array<{ id: string }>;
  const messagesOf = async (d: Desk, id: string) => ((await read(await d.h.app.request(`/v1/threads/${id}`, { headers: d.owner.auth }))).messages as Array<{ body: string; from: string }>).map((m) => m.body);

  it.each([
    ['CONTINUE', 'Your accountant approved issuing the held invoice without a number. Issue it again.'],
    ['CANCEL', 'Your accountant cancelled the held invoice.'],
    ['FURTHER_OBJECTION', 'Your accountant asked the Tax Authority to review the held invoice.'],
  ])('%s posts one message in the accountant’s conversation and one push to the owner', async (choice, text) => {
    const d = await desk({ threads: true });
    await d.h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'owner-phone' }, d.owner.auth));
    const { key } = await held(d);
    expect((await decide(d, key, choice)).status).toBe(200);
    await dispatch(d);
    const [thread] = await ownerThreads(d);
    expect(await messagesOf(d, thread!.id)).toEqual([text]);
    expect(d.sender.deliveries.filter((p) => p.token === 'owner-phone')).toHaveLength(1);
  });

  it('writes in the owner’s language', async () => {
    const d = await desk({ threads: true, ownerLocale: 'ar' });
    const { key } = await held(d);
    expect((await decide(d, key, 'CANCEL')).status).toBe(200);
    const [thread] = await ownerThreads(d);
    expect(await messagesOf(d, thread!.id)).toEqual(['ألغى المحاسب الفاتورة المعلّقة.']);
  });

  it('is silent while the conversations are off, and the decision still stands', async () => {
    const d = await desk();
    const { key } = await held(d);
    expect((await decide(d, key, 'CANCEL')).status).toBe(200);
    expect(d.sender.deliveries).toEqual([]);
    expect(await d.h.store.issuing.allocationHold(d.profileId, key)).toMatchObject({ status: 'CANCELLED' });
  });
});
