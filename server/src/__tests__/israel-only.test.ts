import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { profileIdVault } from '../pii/sealed-id.js';
import type * as PlanOf from '../usage/plan-of.js';
import { PEPPER } from './helpers/payroll.js';
import { DAY, JOB, ORIGIN, businessOf, idem, issuingHarness, json, person, read, shared } from './helpers/accountants.js';

/**
 * MUT-2754 (ADR-785): what only Israel's layer brings is refused, or left out, for a business whose confirmed billing
 * country has no layer. One table: every case makes the same calls. An unconfirmed business works as Israel's.
 */
vi.mock('../usage/plan-of.js', async (original) => ({ ...(await original<typeof PlanOf>()), payerPlanOf: vi.fn(async () => 'solo') }));

const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const CASES = [
  { name: 'Palestine', country: 'PS', israeli: false },
  { name: 'Jordan', country: 'JO', israeli: false },
  { name: 'a country without a layer', country: 'GB', israeli: false },
  { name: 'Israel, confirmed', country: 'IL', israeli: true },
  { name: 'not confirmed', country: null, israeli: true },
] as const;

beforeEach(() => void vi.useRealTimers());
afterEach(() => void vi.clearAllMocks());

async function world(country: string | null) {
  const client = new FakeTaxAuthority();
  const h = issuingHarness({
    invoicingForAll: true,
    businessHome: true,
    invoicingJurisdictions: ['IL', 'CORE'],
    withholdingTax: true,
    businessPapers: true,
    accountantWrite: true,
    attachments: new MemoryAttachmentStorage(),
    clientIdentity: { vault: profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER) },
    taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 },
  });
  const owner = await person(h);
  const id = await businessOf(h, owner);
  const on = owner.on(id);
  const get = (path: string, headers = on) => h.app.request(path, { headers });
  const post = (path: string, body: unknown) => h.app.request(path, json(body, { ...on, ...idem(), origin: ORIGIN }));
  const confirm = async () => {
    if (!country) return;
    const res = await h.app.request(`/v1/profiles/${id}/billing-details`, json({ legalName: 'Olive', line1: 'Main St 1', city: 'City', postalCode: null, country, taxNumber: null }, owner.auth, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
  };
  /** A connection made before the country was confirmed, its consent ending in five days. */
  const connected = () =>
    h.store.issuing.putTaxConnection({ organizationId: id, environment: client.environment, accessTokenSealed: box.seal('access'), accessExpiresAt: new Date(h.now().getTime() + DAY), refreshTokenSealed: box.seal('refresh'), refreshExpiresAt: new Date(h.now().getTime() + 5 * DAY), connectedByUserId: owner.userId, connectedAt: h.now() } as never);
  return { h, client, owner, id, on, get, post, confirm, connected };
}
const reasonOf = async (res: Response) => ({ status: res.status, reason: (await read(res)).error?.details?.reason });
const OFF = { status: 404, reason: 'TAX_AUTHORITY_OFF' };

describe.each(CASES)('$name', ({ country, israeli }) => {
  it('the Tax Authority: status, connect, holds, decisions, checks and sends', async () => {
    const w = await world(country);
    await w.confirm();
    const calls: Array<[string, Response]> = [
      ['status', await w.get('/v1/issuing/tax-authority')],
      ['connect', await w.post('/v1/issuing/tax-authority/connect', {})],
      ['holds', await w.get('/v1/issuing/allocation-holds')],
      ['decision', await w.post('/v1/issuing/allocation-decisions', { heldKey: 'held-key-1', choice: 'CANCEL' })],
      ['check', await w.post('/v1/allocation-numbers/check', { allocationNumber: '123456789' })],
      ['sends', await w.get('/v1/issuing/uniform-file/transmissions')],
    ];
    for (const [name, res] of calls) {
      const got = await reasonOf(res);
      if (israeli) expect(got, name).not.toEqual(OFF);
      else expect(got, name).toEqual(OFF);
    }
  });

  it('Home suggests the missing client tax numbers only in Israel', async () => {
    const w = await world(country);
    await w.confirm();
    expect((await w.post('/v1/customers', { name: 'Amal' })).status).toBe(201);
    const home = await read(await w.get(`/v1/profiles/${w.id}/home`));
    expect(home.needsYou.status).toBe('ok');
    expect(home.needsYou.cards.some((c: { type: string }) => c.type === 'clients_no_tax_id')).toBe(israeli);
  });

  it('a connect started before the country was confirmed stores nothing outside Israel; disconnecting always works', async () => {
    const w = await world(country);
    const { authorizeUrl } = await read(await w.post('/v1/issuing/tax-authority/connect', {}));
    await w.confirm();
    const back = await w.h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(new URL(authorizeUrl).searchParams.get('state')!)}`);
    expect(back.headers.get('location')).toContain(israeli ? 'taxAuthority=connected' : 'taxAuthority=failed');
    expect((await w.h.store.issuing.getTaxConnection(w.id)) !== null).toBe(israeli);
    await w.connected();
    expect((await w.h.app.request('/v1/issuing/tax-authority', { method: 'DELETE', headers: w.on })).status).toBe(204);
    expect(await w.h.store.issuing.getTaxConnection(w.id)).toBeNull();
  });

  it('the accountant sees no holds outside Israel', async () => {
    const w = await world(country);
    await w.confirm();
    const accountant = await shared(w.h, w.owner, w.id);
    const got = await reasonOf(await w.get(`/v1/clients/${w.id}/allocation-holds`, accountant.auth as never));
    expect(got).toEqual(israeli ? { status: 200, reason: undefined } : OFF);
  });

  it('no reconnect mail outside Israel, and a kept connection reads as none in the setup', async () => {
    const w = await world(country);
    await w.connected();
    await w.confirm();
    const sent = await read(await w.h.app.request('/jobs/v1/issuing/tax-authority-reminders', { method: 'POST', headers: JOB }));
    expect(sent.sent).toBe(israeli ? 1 : 0);
  });

  it('get started', async () => {
    const w = await world(country);
    await w.confirm();
    const ids = ((await read(await w.get('/v1/me/get-started', w.owner.auth as never))).steps as Array<{ id: string }>).map((s) => s.id);
    expect(ids).toContain('invoicing');
    expect(ids.includes('tax_authority')).toBe(israeli);
  });

  it('withholding on a payment, and its summary', async () => {
    const w = await world(country);
    await w.confirm();
    const customer = (await read(await w.post('/v1/customers', { name: 'Rami' }))).id as string;
    const owed = await read(await w.post('/v1/income', { kind: 'owed', amount: '100.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: customer }));
    const held = await reasonOf(await w.post(`/v1/receivables/${owed.id}/settle`, { method: 'BANK', withholding: { percent: '5' } }));
    expect(held).toEqual(israeli ? { status: 201, reason: undefined } : { status: 422, reason: 'WITHHOLDING_UNAVAILABLE' });
    expect((await w.get('/v1/summaries/withholding')).status).toBe(israeli ? 200 : 404);
    if (!israeli) expect((await w.post(`/v1/receivables/${owed.id}/settle`, { method: 'BANK' })).status).toBe(201);
  });

  it('the paper kinds', async () => {
    const w = await world(country);
    await w.confirm();
    const kinds = ((await read(await w.get('/v1/business-papers'))).items as Array<{ kind: string }>).map((r) => r.kind);
    const everywhere = ['incorporation_certificate', 'owner_id', 'bank_account_approval', 'business_licence'];
    expect(kinds).toEqual(israeli ? ['books_approval', 'withholding_certificate', ...everywhere] : everywhere);
    const file = { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
    expect((await w.post('/v1/business-papers/books_approval/upload', file)).status).toBe(israeli ? 201 : 404);
    expect((await w.post('/v1/business-papers/owner_id/upload', file)).status).toBe(201);
  });
});

it('someone with a business in each country: each answers for itself, and get started still offers Israel’s', async () => {
  const w = await world('JO');
  await w.confirm();
  const other = await businessOf(w.h, w.owner, 'Nour Studio');
  expect((await w.get('/v1/issuing/tax-authority')).status).toBe(404);
  expect((await w.get('/v1/issuing/tax-authority', w.owner.on(other) as never)).status).toBe(200);
  const ids = ((await read(await w.get('/v1/me/get-started', w.owner.auth as never))).steps as Array<{ id: string }>).map((s) => s.id);
  expect(ids).toContain('tax_authority');
});
