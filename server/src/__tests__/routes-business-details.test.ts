import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { scrubEvent } from '../observability/sentry-scrub.js';
import { accountantHarness, businessOf, person as accountantPerson, shared } from './helpers/accountants.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1606 (ADR-488, plan mut-1580-1578): the business's printed receiving account and "customers pay by transfer".
 * Full transfer details live only on the one BANK account printed on invoices (Basel, 2026-12-09); owners and co-owners
 * write them; owners, co-owners and bookkeepers read them; accountants and submitters see the bank's name and the mark.
 * Everything new is behind BUSINESS_DETAILS. Nothing about an account reaches a log, an audit event or Sentry.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `biz-details-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

const IL_IBAN = 'IL720125320000000284417'; // Hapoalim 12, branch 532, account 284417
const PRINTED = { kind: 'BANK', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: IL_IBAN, onDocuments: true };

function harness(businessDetails = true) {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-12-09T09:00:00Z'),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
    businessDetails,
  });
  return { app, store, logs };
}
type Harness = ReturnType<typeof harness>;

async function member(h: Harness, organizationId: string, displayName: string) {
  const email = `bd${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName, organizationId, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const cookie = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  return { userId: created.user.id as string, cookie, as: { ...cookie, 'x-mutaba3a-profile': organizationId } };
}
type Member = Awaited<ReturnType<typeof member>>;

/** A firm: Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER. */
async function setup(businessDetails = true) {
  const h = harness(businessDetails);
  const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const rana = await member(h, firm.id, 'Rana Saleh');
  const lina = await member(h, firm.id, 'Lina Odeh');
  const omar = await member(h, firm.id, 'Omar Haddad');
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${lina.userId}/role`, json({ role: 'BOOKKEEPER' }, admin, 'PUT'))).status).toBe(200);
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
  const add = (who: Member, body: Record<string, unknown>) => h.app.request('/v1/payment-accounts', json(body, { ...who.as, ...idem() }));
  const patch = (who: Member, a: { id: string; version: number }, body: Record<string, unknown>) => h.app.request(`/v1/payment-accounts/${a.id}`, json(body, { ...who.as, 'if-match': String(a.version) }, 'PATCH'));
  const get = async (who: Member, id: string) => read(await h.app.request(`/v1/payment-accounts/${id}`, { headers: who.as }));
  const remove = (who: Member, id: string) => h.app.request(`/v1/payment-accounts/${id}`, { method: 'DELETE', headers: who.as });
  return { h, firm, rana, lina, omar, add, patch, get, remove };
}

const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });

describe('MUT-1606: the printed account on /v1/payment-accounts', () => {
  it('AC1: an owner adds the printed account with its full details; the tail comes from the number', async () => {
    const { rana, add, get } = await setup();
    const res = await add(rana, { ...PRINTED, branchCode: '53-2', accountNumber: '28 44 17', iban: 'il72 0125 3200 0000 0284 417' });
    expect(res.status).toBe(201);
    const a = await read(res);
    expect(a).toMatchObject({ kind: 'BANK', tail: '4417', bankCode: '12', bankName: null, branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: IL_IBAN, onDocuments: true, isDefault: true });
    expect(await get(rana, a.id)).toMatchObject({ accountNumber: '284417', onDocuments: true });
  });

  it('AC1: one printed account per profile: marking another clears the first one’s full details', async () => {
    const { rana, add, get } = await setup();
    const first = await read(await add(rana, PRINTED));
    const second = await read(await add(rana, { kind: 'BANK', bankName: 'Bank of Palestine', accountNumber: '12345678901234', iban: 'PS14PALS000000000123456789012', onDocuments: true }));
    expect(second).toMatchObject({ tail: '1234', bankCode: null, bankName: 'Bank of Palestine', onDocuments: true });
    expect(await get(rana, first.id)).toMatchObject({ onDocuments: false, branchCode: null, accountNumber: null, holderName: null, iban: null, tail: '4417', bankCode: '12' });
  });

  it('AC1: unmarking or archiving the printed account clears its full details; it can be marked again with them', async () => {
    const { rana, add, patch, get, remove } = await setup();
    const a = await read(await add(rana, PRINTED));
    const unmarked = await read(await patch(rana, a, { onDocuments: false }));
    expect(unmarked).toMatchObject({ onDocuments: false, accountNumber: null, iban: null, holderName: null, branchCode: null });
    const again = await patch(rana, unmarked, { onDocuments: true, branchCode: '532', accountNumber: '284417' });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ onDocuments: true, accountNumber: '284417', iban: null });
    expect((await remove(rana, a.id)).status).toBe(204);
    expect(await get(rana, a.id)).toMatchObject({ archived: true, onDocuments: false, accountNumber: null, branchCode: null });
  });

  it('AC1: the printed account’s details change in place (If-Match); a holder alone is enough', async () => {
    const { rana, add, patch } = await setup();
    const a = await read(await add(rana, PRINTED));
    const changed = await read(await patch(rana, a, { holderName: 'Rana Saleh Design', iban: null }));
    expect(changed).toMatchObject({ holderName: 'Rana Saleh Design', iban: null, accountNumber: '284417', version: 2 });
    expect((await patch(rana, a, { holderName: 'Stale' })).status).toBe(409);
  });

  it.each([
    ['a card with details', { kind: 'CARD', tail: '4417', bankName: 'Isracard' }, 'TRANSFER_BANK_ONLY'],
    ['an Israeli branch of 4 digits', { ...PRINTED, branchCode: '5320', iban: null }, 'BANK_DETAILS_INVALID'],
    ['an Israeli account of 10 digits', { ...PRINTED, accountNumber: '1234567890', iban: null }, 'BANK_DETAILS_INVALID'],
    ['an IBAN with a wrong checksum', { ...PRINTED, iban: 'IL730125320000000284417' }, 'IBAN_INVALID'],
    ['an IL IBAN naming another account', { ...PRINTED, accountNumber: '284418', tail: '4418' }, 'IBAN_MISMATCH'],
    ['a tail that is not the number’s end', { ...PRINTED, tail: '9999' }, 'TAIL_MISMATCH'],
    ['full details on an account not printed', { ...PRINTED, onDocuments: false }, 'NOT_ON_DOCUMENTS'],
    ['the mark without a number', { kind: 'BANK', tail: '4417', bankCode: '12', onDocuments: true }, 'TRANSFER_DETAILS_REQUIRED'],
    ['the mark without a bank', { kind: 'BANK', accountNumber: '284417', onDocuments: true }, 'TRANSFER_DETAILS_REQUIRED'],
  ])('AC2: refuses %s (422 %s)', async (_why, body, reason) => {
    const { rana, add } = await setup();
    expect(await reasonOf(await add(rana, body))).toEqual({ status: 422, reason });
  });

  it('AC2: an account number on PATCH must end with the account’s tail', async () => {
    const { rana, add, patch } = await setup();
    const a = await read(await add(rana, PRINTED));
    expect(await reasonOf(await patch(rana, a, { accountNumber: '284418', iban: null }))).toEqual({ status: 422, reason: 'TAIL_MISMATCH' });
  });

  it('AC2: the label check stays (LOOKS_LIKE_ACCOUNT_NUMBER)', async () => {
    const { rana, add } = await setup();
    expect(await reasonOf(await add(rana, { ...PRINTED, label: 'Acct 284417' }))).toEqual({ status: 422, reason: 'LOOKS_LIKE_ACCOUNT_NUMBER' });
  });
});

describe('MUT-1606: who writes and who reads (AC3, Q8)', () => {
  it('a bookkeeper reads the full details and keeps MUT-1472’s rights, but never writes the details, the mark, or removes the printed account', async () => {
    const { rana, lina, add, patch, get, remove } = await setup();
    const a = await read(await add(rana, PRINTED));
    expect(await get(lina, a.id)).toMatchObject({ accountNumber: '284417', iban: IL_IBAN, onDocuments: true });
    expect(await reasonOf(await add(lina, { kind: 'BANK', bankCode: '10', accountNumber: '123456', onDocuments: true }))).toEqual({ status: 403, reason: undefined });
    expect((await add(lina, { kind: 'BANK', bankCode: '10', accountNumber: '123456', onDocuments: true })).status).toBe(403);
    expect((await patch(lina, a, { holderName: 'Lina' })).status).toBe(403);
    expect((await patch(lina, a, { onDocuments: false })).status).toBe(403);
    expect((await remove(lina, a.id)).status).toBe(403);
    const labelled = await patch(lina, a, { label: 'Main' });
    expect(labelled.status).toBe(200);
    expect((await add(lina, { kind: 'CARD', tail: '9901' })).status).toBe(201);
    const refusal = await read(await patch(lina, await read(labelled), { holderName: 'Lina' }));
    expect(refusal.error).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { action: 'paymentAccounts.transferDetails' } });
  });

  it('a firm submitter sees the bank’s name and the mark, never the branch, number, holder or IBAN', async () => {
    const { rana, omar, add, get } = await setup();
    const a = await read(await add(rana, PRINTED));
    const seen = await get(omar, a.id);
    expect(seen).toMatchObject({ tail: '4417', bankCode: '12', bankName: null, onDocuments: true });
    for (const key of ['branchCode', 'accountNumber', 'holderName', 'iban']) expect(seen).not.toHaveProperty(key);
  });

  it('an accountant reads {kind, tail, label, bankCode, bankName, onDocuments} and no full detail; cannot write', async () => {
    const h = accountantHarness({ businessDetails: true });
    const owner = await accountantPerson(h);
    const profile = await businessOf(h, owner);
    const created = await h.app.request('/v1/payment-accounts', json(PRINTED, { ...owner.on(profile), ...idem() }));
    expect(created.status).toBe(201);
    const accountant = await shared(h, owner, profile);
    const [seen] = (await read(await h.app.request('/v1/payment-accounts', { headers: accountant.on(profile) }))).items as Loose[];
    expect(seen).toMatchObject({ kind: 'BANK', tail: '4417', label: null, bankCode: '12', bankName: null, onDocuments: true });
    expect(JSON.stringify(seen)).not.toMatch(/284417|(?<![\w-])532(?![\w-])|Rana Saleh|IL72/);
    const write = await h.app.request('/v1/payment-accounts', json({ ...PRINTED, bankCode: '10', iban: null }, { ...accountant.on(profile), ...idem() }));
    expect(write.status).toBe(403);
  });
});

describe('MUT-1606: customers pay by transfer on the profile (AC4)', () => {
  async function owner(h: Harness) {
    const email = `bdo${++seq}@studio.ps`;
    const created = await provisionUser(h.app, { email, displayName: 'Rana Saleh', locale: 'en', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
    const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
    return { userId: created.user.id as string, cookie: { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN } };
  }
  const create = (h: Harness, who: { cookie: Record<string, string> }, body: Record<string, unknown>) =>
    h.app.request('/v1/profiles', json({ name: 'Saleh Design', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...body }, { ...who.cookie, ...idem() }));

  it('a new business answers Yes with its printed account, made in the same write; /v1/me and the profile carry the answer', async () => {
    const h = harness();
    const rana = await owner(h);
    const res = await create(h, rana, { customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh' } });
    expect(res.status).toBe(201);
    const profile = await read(res);
    expect(profile.customersPayByTransfer).toBe(true);
    const items = (await read(await h.app.request('/v1/payment-accounts', { headers: { ...rana.cookie, 'x-mutaba3a-profile': profile.id } }))).items as Loose[];
    expect(items).toEqual([expect.objectContaining({ kind: 'BANK', tail: '4417', bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', onDocuments: true, isDefault: true })]);
    const me = await read(await h.app.request('/v1/me', { headers: rana.cookie }));
    expect(me.user.features).toContain('business_details');
    expect(me.profiles.find((p: Loose) => p.id === profile.id)).toMatchObject({ customersPayByTransfer: true });
    expect(me.profiles.find((p: Loose) => p.type === 'PERSONAL')).toMatchObject({ customersPayByTransfer: null });
  });

  it('a refused transfer account makes no profile', async () => {
    const h = harness();
    const rana = await owner(h);
    expect(await reasonOf(await create(h, rana, { customersPayByTransfer: true, transferAccount: { bankCode: '12', accountNumber: '1234567890' } }))).toEqual({ status: 422, reason: 'BANK_DETAILS_INVALID' });
    expect(await reasonOf(await create(h, rana, { transferAccount: { bankCode: '12' } }))).toEqual({ status: 422, reason: 'TRANSFER_DETAILS_REQUIRED' });
    const me = await read(await h.app.request('/v1/me', { headers: rana.cookie }));
    expect(me.profiles).toHaveLength(1);
  });

  it('Later is null; PATCH answers, goes back to null, and a change to PERSONAL clears it; a personal profile is refused', async () => {
    const h = harness();
    const rana = await owner(h);
    const created = await read(await create(h, rana, {}));
    expect(created.customersPayByTransfer).toBeNull();
    const update = (p: { id: string; version: number }, body: Record<string, unknown>) => h.app.request(`/v1/profiles/${p.id}`, json(body, { ...rana.cookie, 'if-match': String(p.version) }, 'PATCH'));
    const no = (await read(await update(created, { customersPayByTransfer: false }))).profile;
    expect(no.customersPayByTransfer).toBe(false);
    const later = (await read(await update(no, { customersPayByTransfer: null }))).profile;
    expect(later.customersPayByTransfer).toBeNull();
    const yes = (await read(await update(later, { customersPayByTransfer: true }))).profile;
    const personal = (await read(await update(yes, { type: 'PERSONAL' }))).profile;
    expect(personal).toMatchObject({ type: 'PERSONAL', customersPayByTransfer: null });
    expect(await reasonOf(await update(personal, { customersPayByTransfer: true }))).toEqual({ status: 409, reason: 'NOT_BUSINESS' });
    expect((await create(h, rana, { type: 'PERSONAL', customersPayByTransfer: true })).status).toBe(422);
  });
});

describe('MUT-1606: BUSINESS_DETAILS off (AC6)', () => {
  it('the new fields are refused (422 FEATURE_OFF) and never returned; everything else is MUT-1472 exactly', async () => {
    const { h, rana, add, patch } = await setup(false);
    expect(await reasonOf(await add(rana, PRINTED))).toEqual({ status: 422, reason: 'FEATURE_OFF' });
    const a = await read(await add(rana, { kind: 'BANK', tail: '0042', bankCode: '12' }));
    for (const key of ['bankName', 'onDocuments', 'branchCode', 'accountNumber', 'holderName', 'iban']) expect(a).not.toHaveProperty(key);
    expect(await reasonOf(await patch(rana, a, { onDocuments: true }))).toEqual({ status: 422, reason: 'FEATURE_OFF' });
    expect((await patch(rana, a, { label: 'Main' })).status).toBe(200);
    const me = await read(await h.app.request('/v1/me', { headers: rana.cookie }));
    expect(me.user.features).not.toContain('business_details');
    for (const p of me.profiles) expect(p).not.toHaveProperty('customersPayByTransfer');
    const res = await h.app.request('/v1/profiles', json({ name: 'Off', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', customersPayByTransfer: true }, { ...rana.cookie, ...idem() }));
    expect(await reasonOf(res)).toEqual({ status: 422, reason: 'FEATURE_OFF' });
  });
});

describe('MUT-1606: the full details never reach a log, an audit event or Sentry (AC5)', () => {
  it('a full number, holder and IBAN appear nowhere in the log stream or audit metadata', async () => {
    const { h, rana, lina, add, patch } = await setup();
    const a = await read(await add(rana, { ...PRINTED, holderName: 'Quokka Holder' }));
    await patch(rana, a, { holderName: 'Wombat Holder' });
    await add(rana, { ...PRINTED, iban: 'IL730125320000000284417' });
    await add(lina, { ...PRINTED, bankCode: '10', iban: null });
    const all = h.logs.join('\n');
    expect(all).not.toMatch(/284417|IL72|IL73|Quokka|Wombat/);
    const metadata = JSON.stringify((h.store as Loose).events);
    expect(metadata).toMatch(/payment_account\.(created|updated)/);
    expect(metadata).toMatch(/accountNumber/);
    expect(metadata).not.toMatch(/284417|IL72|Quokka|Wombat/);
  });

  it('a logged object holding them is redacted, and Sentry’s scrub drops their keys', async () => {
    const lines: string[] = [];
    const { createLogger } = await import('../logger.js');
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    logger.info({ body: { accountNumber: '284417', iban: IL_IBAN, holderName: 'Quokka', branchCode: '532', transferAccount: { accountNumber: '284417' } } }, 'oops');
    expect(lines.join('\n')).not.toMatch(/284417|IL72|Quokka|"532"/);
    const event = scrubEvent({ extra: { accountNumber: '284417', iban: IL_IBAN, holderName: 'Quokka', bankName: 'Hapoalim' } } as Loose, 'api') as Loose;
    expect(JSON.stringify(event ?? {})).not.toMatch(/284417|IL72|Quokka|Hapoalim/);
  });
});
