import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { JURISDICTION_CAPABILITIES } from '../jurisdictions/index.js';
import { detailsDeadlineOf } from '../billing-details/deadline.js';
import { T0, accountantHarness, idem, json, person, read } from './helpers/accountants.js';

/** MUT-2420 (ADR-785): what the clients read of a business's country, a business made with its billing details, and the date an unconfirmed one turns read-only. */
const UK = { legalName: 'Olive Ltd', line1: '1 High St', city: 'Leeds', postalCode: 'LS1 1AA', country: 'GB', taxNumber: null };
const NEW = { name: 'Olive', type: 'BUSINESS', defaultCurrency: 'USD', timezone: 'Europe/London' };

async function setup(overrides: Partial<AppDependencies> = {}, due: Date | null = null) {
  const h = accountantHarness({ store: new MemoryLedgerStore({ billingDetailsDue: due }), invoicingJurisdictions: ['IL', 'CORE'], ...overrides });
  const owner = await person(h);
  // The gate needs a plan or a trial: this owner's trial has just started.
  if (overrides.billingGate) await h.store.billing.setTrialStart(owner.userId, T0);
  const create = (body: Record<string, unknown>) => h.app.request('/v1/profiles', json({ ...NEW, ...body }, { ...owner.auth, ...idem() }));
  const me = async () => read(await h.app.request('/v1/me', { headers: owner.auth }));
  const profile = async (id: string) => (await me()).profiles.find((p: { id: string }) => p.id === id);
  return { h, owner, create, me, profile };
}

describe('a business’s country in /v1/me', () => {
  it('says what each business’s own rules offer, side by side', async () => {
    const { create, me } = await setup();
    const ids = [];
    for (const billingDetails of [UK, { ...UK, country: 'IL' }, undefined]) ids.push((await read(await create({ billingDetails }))).id);
    const { user, profiles, countryLayers } = await me();
    expect(countryLayers).toEqual([{ country: 'IL', currency: 'ILS', capabilities: [...JURISDICTION_CAPABILITIES] }]);
    expect(user.features).toContain('core_invoicing');
    const of = (id: string) => profiles.find((p: { id: string }) => p.id === id).jurisdiction;
    expect(of(ids[0])).toEqual({ country: 'GB', confirmed: true, confirmBy: null, capabilities: [] });
    expect(of(ids[1])).toEqual({ country: 'IL', confirmed: true, confirmBy: null, capabilities: [...JURISDICTION_CAPABILITIES] });
    // Nothing confirmed: as before billing details existed.
    expect(of(ids[2])).toEqual({ country: null, confirmed: false, confirmBy: null, capabilities: [...JURISDICTION_CAPABILITIES] });
    expect(profiles.find((p: { isPersonalDefault: boolean }) => p.isPersonalDefault)).not.toHaveProperty('jurisdiction');
  });

  it('is absent while core invoicing is off', async () => {
    const { create, me } = await setup({ invoicingJurisdictions: ['IL'] });
    const { id } = await read(await create({ billingDetails: { ...UK, country: 'IL' } }));
    const body = await me();
    expect(body.user.features).not.toContain('core_invoicing');
    expect(body).not.toHaveProperty('countryLayers');
    expect(body.profiles.find((p: { id: string }) => p.id === id)).not.toHaveProperty('jurisdiction');
  });
});

describe('a business made with its billing details', () => {
  it('is refused, with nothing made, in a country with no rules of its own while core issuing is off', async () => {
    const { create, me } = await setup({ invoicingJurisdictions: ['IL'] });
    const count = (await me()).profiles.length;
    const refused = await create({ billingDetails: UK });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'JURISDICTION_NOT_LIVE', field: 'country', country: 'GB' });
    expect((await me()).profiles).toHaveLength(count);
    expect((await create({ billingDetails: { ...UK, country: 'IL' } })).status).toBe(201);
  });

  it('has them confirmed, and nothing is made when the country is none or the profile is personal', async () => {
    const { h, owner, create, me } = await setup();
    const made = await read(await create({ billingDetails: UK }));
    expect(await read(await h.app.request(`/v1/profiles/${made.id}/billing-details`, { headers: owner.auth }))).toMatchObject({ ...UK, confirmedAt: expect.any(String), version: 1 });
    const count = (await me()).profiles.length;
    const bad = await create({ billingDetails: { ...UK, country: 'UK' } });
    expect([bad.status, (await read(bad)).error.details.reason]).toEqual([422, 'COUNTRY_INVALID']);
    expect((await create({ type: 'PERSONAL', billingDetails: UK })).status).toBeGreaterThanOrEqual(400);
    expect((await me()).profiles).toHaveLength(count);
  });
});

describe('the date for confirming the billing details', () => {
  const past = new Date('2026-10-01T00:00:00Z');

  it('leaves an unconfirmed business reading and exporting only, until its owner confirms', async () => {
    const { h, owner, create, profile } = await setup({ billingGate: true }, past);
    const { id } = await read(await create({}));
    const write = () => h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'USD', occurredOn: '2026-11-01', title: 'Ink' }, { ...owner.on(id), ...idem() }));
    const refused = await write();
    expect([refused.status, (await read(refused)).error.details]).toEqual([402, expect.objectContaining({ profileId: id, state: 'READ_ONLY', reason: 'BILLING_DETAILS' })]);
    expect((await h.app.request('/v1/expenses', { headers: owner.on(id) })).status).toBe(200);
    expect(await profile(id)).toMatchObject({ billing: { state: 'READ_ONLY', detailsDue: true }, jurisdiction: { confirmed: false, confirmBy: '2026-10-01' } });

    expect((await h.app.request(`/v1/profiles/${id}/billing-details`, json(UK, owner.auth, 'PUT'))).status).toBe(200);
    expect((await write()).status).toBe(201);
    const after = await profile(id);
    expect(after.billing).not.toHaveProperty('detailsDue');
    expect(after.jurisdiction).toMatchObject({ confirmed: true, confirmBy: null });
  });

  it('holds nothing back before the date, on a confirmed business, or on the person’s own profile', async () => {
    const early = await setup({ billingGate: true }, new Date('2027-02-01T00:00:00Z'));
    const { id } = await read(await early.create({}));
    expect(await early.profile(id)).toMatchObject({ billing: { state: 'ACTIVE' }, jurisdiction: { confirmBy: '2027-02-01' } });
    const late = await setup({ billingGate: true }, past);
    const confirmed = await read(await late.create({ billingDetails: UK }));
    expect((await late.profile(confirmed.id)).billing.state).toBe('ACTIVE');
    expect((await late.profile(late.owner.personalId)).billing.state).toBe('ACTIVE');
  });

  it('is a pilot grant’s own end when that is later', () => {
    const end = new Date('2027-03-01T00:00:00Z');
    expect(detailsDeadlineOf(past, { source: 'OPERATOR', until: end })).toEqual(end);
    expect(detailsDeadlineOf(past, { source: 'OPERATOR', until: null })).toEqual(new Date('2026-10-02T00:00:00Z'));
    expect(detailsDeadlineOf(past, { source: 'STRIPE', until: end })).toEqual(new Date('2026-10-02T00:00:00Z'));
    expect(detailsDeadlineOf(null, undefined)).toBeNull();
  });
});
