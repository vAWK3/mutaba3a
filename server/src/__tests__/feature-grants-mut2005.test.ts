import { describe, expect, it } from 'vitest';
import { GRANTABLE_FEATURES, SERVER_ONLY_GRANTS } from '../feature-grants.js';
import { featureOfOffKey, FEATURES, offKey, type Feature } from '../features.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, SAME_ORIGIN, type AccountantHarness } from './helpers/accountants.js';

/**
 * Epic MUT-2005, shipped dark (Basel, 2026-12-18): each new feature is on when its flag is on, or for one person who holds
 * the operator's grant of the same name (PUT /admin/v1/users/{id}/features/{feature}). Flag off and no grant: off
 * everywhere (/v1/me, the routes, the public quote page). Flag off and a grant: on for that person only, never for a
 * person of another profile. Flag on: on for everyone.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const LINES = [{ description: 'Website', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00' }];
/** The features a client reads in /v1/me (the server-only grants are never named there). */
const CLIENT_FEATURES = GRANTABLE_FEATURES.filter((f) => !(SERVER_ONLY_GRANTS as readonly string[]).includes(f));
const CLIENT_OFF: Feature[] = ['saved_items', 'budget', 'customer_reminders', 'business_papers', 'repeat_documents', 'contact_import', 'list_export', 'how_to_pay', 'quote_accept', 'portal_nav'];
const ALL_ON = { savedItems: true, customerReminders: true, quoteAccept: true, businessPapers: true, repeatDocuments: true, contactImport: true, listExport: true, howToPay: true, budget: true, portalNav: true };

function harness(flagsOn: boolean): AccountantHarness {
  return issuingHarness({ store: new MemoryLedgerStore(), quotes: true, ...(flagsOn ? ALL_ON : {}) });
}

async function owner(h: AccountantHarness, name: string) {
  const p = await person(h);
  expect((await h.app.request(`/admin/v1/users/${p.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, p, name);
  const on = p.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const features = async () => {
    const list = (await read(await h.app.request('/v1/me', { headers: p.auth }))).user.features as string[];
    expect(Array.isArray(list)).toBe(true);
    return list;
  };
  const status = async (method: string, path: string, body?: Record<string, unknown>) =>
    (await h.app.request(path, body ? json(body, { ...on, ...idem() }, method) : { method, headers: on })).status;
  const issueQuote = async () => read(await h.app.request('/v1/issued-documents', json({ docType: 'QUOTE', documentDate: '2026-11-06', currency: 'ILS', language: 'ar', customerId: customer.id, lines: LINES }, { ...on, ...idem() })));
  /** One read or write per feature: 404 means off. */
  const doors = async (): Promise<Record<string, number>> => ({
    saved_items: await status('GET', '/v1/saved-items'),
    budget: await status('GET', '/v1/budgets'),
    customer_reminders: await status('GET', `/v1/customers/${customer.id}/reminders`),
    business_papers: await status('GET', '/v1/business-papers'),
    repeat_documents: await status('GET', '/v1/repeat-schedules'),
    contact_import: await (async () => {
      const form = new FormData();
      form.set('kind', 'customers');
      return (await h.app.request('/v1/contact-imports', { method: 'POST', headers: { ...on, ...idem() }, body: form })).status;
    })(),
    list_export: await status('POST', '/v1/list-exports', { list: 'customers', format: 'csv' }),
    // MUT-2274: ways to pay (the profile owner's grant, as the statement page).
    how_to_pay: await status('GET', '/v1/pay-methods'),
    // MUT-2217 gaps: the order number prefill ships with the price list.
    saved_items_order_ref: await status('GET', `/v1/issuing/order-ref-suggestion?customerId=${customer.id}`),
    // MUT-2219 gaps: a document's own repeat.
    repeat_documents_of_document: await status('GET', `/v1/issued-documents/${(await issueQuote()).id}/repeat`),
  });
  const link = (id: string) => h.app.request(`/v1/issued-documents/${id}/accept-link`, { method: 'POST', headers: on });
  return { userId: p.userId, profileId, on, features, doors, issueQuote, link };
}

const grant = (h: AccountantHarness, userId: string, feature: string, method = 'PUT') => h.app.request(`/admin/v1/users/${userId}/features/${feature}`, { method, headers: ADMIN });
const view = (h: AccountantHarness, url: string) => h.app.request('/v1/quote-links/view', json({ token: url.split('#')[1]! }, SAME_ORIGIN));

describe('epic MUT-2005 features: flag or the person’s grant', () => {
  it('names every grantable feature as an operator feature', () => {
    for (const f of GRANTABLE_FEATURES) expect(FEATURES as readonly string[]).toContain(f);
  });

  it('flag off and no grant: off in /v1/me and on every route', async () => {
    const h = harness(false);
    const a = await owner(h, 'Basel');
    const features = await a.features();
    for (const f of GRANTABLE_FEATURES) expect(features).not.toContain(f);
    for (const [feature, code] of Object.entries(await a.doors())) expect([feature, code]).toEqual([feature, 404]);
    const quote = await a.issueQuote();
    expect((await a.link(quote.id)).status).toBe(404);
  });

  it('flag off and a grant: on for that person only, never for the owner of another profile', async () => {
    const h = harness(false);
    const a = await owner(h, 'Basel');
    const b = await owner(h, 'Other');
    for (const f of [...GRANTABLE_FEATURES, 'iqr_reader']) expect((await grant(h, a.userId, f)).status).toBe(200);
    const featuresA = await a.features();
    for (const f of CLIENT_FEATURES) expect(featuresA).toContain(f);
    for (const f of SERVER_ONLY_GRANTS) expect(featuresA).not.toContain(f);
    for (const [feature, code] of Object.entries(await a.doors())) expect([feature, code === 404]).toEqual([feature, false]);
    const featuresB = await b.features();
    for (const f of GRANTABLE_FEATURES) expect(featuresB).not.toContain(f);
    for (const [feature, code] of Object.entries(await b.doors())) expect([feature, code]).toEqual([feature, 404]);
    // The public quote page follows the profile owner's grant.
    const quote = await a.issueQuote();
    const made = await a.link(quote.id);
    expect(made.status).toBe(201);
    const url = (await read(made)).url as string;
    expect((await view(h, url)).status).toBe(200);
    expect((await grant(h, a.userId, 'quote_accept', 'DELETE')).status).toBe(200);
    expect((await view(h, url)).status).toBe(404);
    expect(await a.features()).not.toContain('quote_accept');
  });

  it('flag on: on for everyone without a grant', async () => {
    const h = harness(true);
    const b = await owner(h, 'Other');
    const features = await b.features();
    for (const f of CLIENT_FEATURES) expect(features).toContain(f);
    for (const [feature, code] of Object.entries(await b.doors())) expect([feature, code === 404]).toEqual([feature, false]);
  });

  // MUT-2621: the operator's off for one person, with every switch on.
  it('turned off for one person: every one of their routes is closed, their data stays, and others keep it', async () => {
    const h = harness(true);
    const a = await owner(h, 'Basel');
    const b = await owner(h, 'Other');
    const saved = await h.app.request('/v1/saved-items', json({ names: { en: 'Website' }, kind: 'SERVICE', unitPrice: '100.00', currency: 'ILS', pricesIncludeVat: true, vatExempt: false }, { ...a.on, ...idem() }));
    expect(saved.status).toBe(201);
    const url = (await read(await a.link((await a.issueQuote()).id))).url as string;
    expect((await view(h, url)).status).toBe(200);
    const off = CLIENT_OFF;
    const turn = (on: boolean, feature: Feature) =>
      on
        ? h.store.features.revoke({ userId: a.userId, feature: offKey(feature), at: new Date(), audit: [] })
        : h.store.features.turnOff({ userId: a.userId, feature: offKey(feature), by: 'operator', reason: 'Test', at: new Date(), audit: [] });
    for (const f of off) await turn(false, f);

    for (const [door, code] of Object.entries(await a.doors())) expect([door, code]).toEqual([door, 404]);
    const features = await a.features();
    for (const f of off) expect(features).not.toContain(f);
    expect(features.filter((f) => featureOfOffKey(f) !== null)).toEqual([]);
    expect((await view(h, url)).status).toBe(404);
    for (const [door, code] of Object.entries(await b.doors())) expect([door, code === 404]).toEqual([door, false]);

    for (const f of off) await turn(true, f);
    for (const [door, code] of Object.entries(await a.doors())) expect([door, code === 404]).toEqual([door, false]);
    expect((await read(await h.app.request('/v1/saved-items', { headers: a.on }))).items).toHaveLength(1);
    expect((await view(h, url)).status).toBe(200);
  });

  it('a quote_accept grant needs QUOTES on', async () => {
    const h = issuingHarness({ store: new MemoryLedgerStore(), quotes: false });
    const a = await owner(h, 'Basel');
    expect((await grant(h, a.userId, 'quote_accept')).status).toBe(200);
    expect(await a.features()).not.toContain('quote_accept');
  });
});
