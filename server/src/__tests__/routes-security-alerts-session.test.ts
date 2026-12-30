import { describe, expect, it } from 'vitest';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TaxAuthorityError } from '../jurisdictions/il/tax-authority/client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { ADMIN, ORIGIN, accountantHarness, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/** MUT-1151 (ADR-420): security alerts raised by a signed-in person's own request reach the right people, and only them. */
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '777777715', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

class RefusingRefresh extends FakeTaxAuthority {
  refusal: Error | null = null;
  override async refresh(token: string) {
    if (this.refusal) throw this.refusal;
    return super.refresh(token);
  }
}

function harness() {
  const client = new RefusingRefresh();
  return { client, h: issuingHarness({ taxAuthority: { client, box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } }) };
}

/** An owner with an issuing business connected to the Tax Authority; the alerts and mails so far are cleared. */
async function connected(h: AccountantHarness, name: string, known?: Person) {
  const owner = known ?? (await person(h));
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, name);
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.', taxId: '516123452' }, { ...on, ...idem() })));
  const started = await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...on, origin: ORIGIN } }));
  const state = new URL(started.authorizeUrl).searchParams.get('state')!;
  await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`);
  expect(await read(await h.app.request('/v1/issuing/tax-authority', { headers: on }))).toMatchObject({ state: 'connected' });
  return { owner, profileId, on, customerId: customer.id as string };
}

const alertsOf = async (h: AccountantHarness, p: Person) => (await h.store.security.unseenAlerts(p.userId, 20)).map((a) => ({ kind: a.kind, profileId: a.profileId }));
const alertMails = (h: AccountantHarness, p: Person) => h.transport.list({ to: p.email }).filter((m) => m.template === 'security-alert');

async function cleared(h: AccountantHarness, ...people: Person[]) {
  for (const p of people) await h.store.security.markSeen(p.userId, h.now(), h.now());
  h.transport.clear();
}

const bigInvoice = (h: AccountantHarness, w: { on: Record<string, string>; customerId: string }) =>
  h.app.request(
    '/v1/issued-documents',
    json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: w.customerId, lines: [{ description: 'פיתוח', kind: 'SERVICE', quantity: '1', unitPrice: '6000.00' }] }, { ...w.on, ...idem() }),
  );

describe('security alerts raised inside a session (MUT-1151)', () => {
  it('two-step sign-in turned off: an in-app alert to that person, no second mail', async () => {
    const h = accountantHarness();
    const p = await person(h);
    const other = await person(h);
    const started = await read(await h.app.request('/v1/me/two-factor/enrolment', json({ method: 'email', currentPassword: p.password }, p.auth)));
    const code = h.transport.list({ to: p.email }).at(-1)!.text.match(/^\d{6}$/m)![0];
    const { recoveryCodes } = await read(await h.app.request('/v1/me/two-factor/enrolment/confirm', json({ enrolmentToken: started.enrolmentToken, code }, p.auth)));
    await cleared(h, p, other);
    const { challengeToken } = await read(await h.app.request('/v1/me/two-factor/challenge', json({}, p.auth)));
    const off = await h.app.request('/v1/me/two-factor', json({ currentPassword: p.password, challengeToken, recoveryCode: recoveryCodes[0] }, p.auth, 'DELETE'));
    expect(off.status, await off.clone().text()).toBe(204);

    expect(await alertsOf(h, p)).toEqual([{ kind: 'two_factor_off', profileId: null }]);
    expect((await read(await h.app.request('/v1/me', { headers: p.auth }))).securityAlerts).toEqual([expect.objectContaining({ kind: 'two_factor_off' })]);
    expect(alertMails(h, p)).toHaveLength(0);
    expect(await alertsOf(h, other)).toEqual([]);
  });

  it('the Tax Authority connection removed: mail and alert to that business’s owner, nobody else', async () => {
    const { h } = harness();
    const mine = await connected(h, 'Barmajiyat');
    const theirs = await connected(h, 'Haddad Studio');
    const accountant = await shared(h, mine.owner, mine.profileId);
    await cleared(h, mine.owner, theirs.owner, accountant);
    expect((await h.app.request('/v1/issuing/tax-authority', { method: 'DELETE', headers: mine.on })).status).toBe(204);

    expect(await alertsOf(h, mine.owner)).toEqual([{ kind: 'tax_authority_disconnected', profileId: mine.profileId }]);
    expect(alertMails(h, mine.owner)).toHaveLength(1);
    expect(alertMails(h, mine.owner)[0]!.text).toContain('Barmajiyat');
    for (const p of [theirs.owner, accountant]) {
      expect(await alertsOf(h, p)).toEqual([]);
      expect(alertMails(h, p)).toHaveLength(0);
    }
  });

  it('a refused refresh during the owner’s request: mail, alert and one high incident for that business', async () => {
    const { h, client } = harness();
    const mine = await connected(h, 'Barmajiyat');
    const theirs = await connected(h, 'Haddad Studio');
    await cleared(h, mine.owner, theirs.owner);
    client.refusal = new TaxAuthorityError('refused', 400, 'invalid_grant');
    h.setNow(new Date(h.now().getTime() + 3_600_000));
    expect((await bigInvoice(h, mine)).status).toBeGreaterThanOrEqual(400);

    expect(await alertsOf(h, mine.owner)).toEqual([{ kind: 'tax_authority_refresh_refused', profileId: mine.profileId }]);
    expect(alertMails(h, mine.owner)).toHaveLength(1);
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toEqual([
      expect.objectContaining({ kind: 'tax_authority_refresh_refused', severity: 'high', profileId: mine.profileId }),
    ]);
    expect(await alertsOf(h, theirs.owner)).toEqual([]);
    expect(alertMails(h, theirs.owner)).toHaveLength(0);
  });

  it('an outage at the Tax Authority tells nobody', async () => {
    const { h, client } = harness();
    const mine = await connected(h, 'Barmajiyat');
    await cleared(h, mine.owner);
    h.setNow(new Date(h.now().getTime() + 3_600_000));
    for (const outage of [new TaxAuthorityError('no answer', null), new TaxAuthorityError('down', 503), new Error('boom')]) {
      client.refusal = outage;
      await bigInvoice(h, mine);
    }
    expect(await alertsOf(h, mine.owner)).toEqual([]);
    expect(alertMails(h, mine.owner)).toHaveLength(0);
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toEqual([]);
  });

  it('a refusal is told once, however often it is tried, and again only after the connection worked', async () => {
    const { h, client } = harness();
    const mine = await connected(h, 'Barmajiyat');
    await cleared(h, mine.owner);
    const later = (hours: number) => h.setNow(new Date(h.now().getTime() + hours * 3_600_000));
    const refused = new TaxAuthorityError('refused', 400, 'invalid_grant');
    client.refusal = refused;
    for (let i = 0; i < 4; i++) {
      later(2);
      await bigInvoice(h, mine);
    }
    expect(await alertsOf(h, mine.owner)).toHaveLength(1);
    expect(alertMails(h, mine.owner)).toHaveLength(1);

    client.refusal = null;
    later(2);
    await bigInvoice(h, mine);
    client.refusal = refused;
    later(2);
    await bigInvoice(h, mine);
    expect(await alertsOf(h, mine.owner)).toHaveLength(2);
    expect(alertMails(h, mine.owner)).toHaveLength(2);
  });

  it.each(['the owner lookup', 'the alert write'] as const)('%s fails at the first refusal: the next one tells the owner, once', async (what) => {
    const { h, client } = harness();
    const mine = await connected(h, 'Barmajiyat');
    await cleared(h, mine.owner);
    const { security, memberships } = h.store;
    const kept = { addAlert: security.addAlert, listOwnersOf: memberships.listOwnersOf };
    let failures = 0;
    const down = async () => {
      failures += 1;
      throw new Error('database down');
    };
    if (what === 'the alert write') security.addAlert = down;
    else memberships.listOwnersOf = down;
    client.refusal = new TaxAuthorityError('refused', 400, 'invalid_grant');
    const later = (hours: number) => h.setNow(new Date(h.now().getTime() + hours * 3_600_000));
    later(2);
    await bigInvoice(h, mine);
    expect(failures).toBeGreaterThan(0);
    Object.assign(security, { addAlert: kept.addAlert });
    Object.assign(memberships, { listOwnersOf: kept.listOwnersOf });
    expect(await alertsOf(h, mine.owner)).toEqual([]);

    for (let i = 0; i < 4; i++) {
      later(2);
      await bigInvoice(h, mine);
    }
    expect(await alertsOf(h, mine.owner)).toHaveLength(1);
    expect(alertMails(h, mine.owner)).toHaveLength(1);
    expect(await h.store.security.listIncidents({ open: true, limit: 10 })).toHaveLength(1);
  });

  it('two businesses of one owner refused in the same hour: a mail for each', async () => {
    const { h, client } = harness();
    const first = await connected(h, 'Barmajiyat');
    const second = await connected(h, 'Haddad Studio', first.owner);
    await cleared(h, first.owner);
    client.refusal = new TaxAuthorityError('refused', 400, 'invalid_grant');
    h.setNow(new Date(h.now().getTime() + 3_600_000));
    await bigInvoice(h, first);
    await bigInvoice(h, second);
    const mails = alertMails(h, first.owner).map((m) => m.text);
    expect(mails).toHaveLength(2);
    expect(mails.filter((m) => m.includes('Barmajiyat'))).not.toHaveLength(0);
    expect(mails.filter((m) => m.includes('Haddad Studio'))).toHaveLength(1);
  });
});
