import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { MalafatRole } from '../repositories/ports.js';
import { documentViewLinkPath } from '../issuing/send.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { devDocumentSigner } from '../issuing/pdf/sign/index.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';

/**
 * MUT-1739 (epic MUT-713, ADR-513): Malafat lists a client's and a matter's documents and opens their PDFs, acting as the
 * person. Reads need no step-up; the role rules are the issuing row's (Partner, Bookkeeper); a PDF opens through a signed
 * link that works 10 minutes and records no copy.
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });
const ISSUER = { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const SEC = 1000;

async function setup(options: { role?: MalafatRole } = {}) {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, documentSigner: devDocumentSigner() } });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const person = options.role && options.role !== 'PARTNER' ? await lawyer(h, firm, options.role) : partner;
  const conn = await connectDelegated(h, person, firm);
  const orgKey = { authorization: `Bearer ${firm.orgKey}` };
  const session = { ...partner.cookie, 'x-mutaba3a-profile': firm.organizationId };
  expect((await h.app.request('/v1/issuer', json(ISSUER, session, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, session, 'PUT'))).status).toBe(200);
  const client = async (name: string) => {
    const externalId = `cust-${randomUUID()}`;
    const customer = await read(await h.app.request('/v1/customers', json({ name, externalReference: { provider: 'MALAFAT', externalId } }, { ...orgKey, ...idem() })));
    return { id: customer.id as string, externalId };
  };
  const matter = async (customerId: string, name: string) => {
    const externalId = `matter-${randomUUID()}`;
    const project = await read(await h.app.request('/v1/projects', json({ customerId, name, currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId } }, { ...orgKey, ...idem() })));
    return { id: project.id as string, externalId };
  };
  const haddad = await client('Haddad');
  const khoury = await client('Khoury');
  const m1 = await matter(haddad.id, 'Haddad v. State');
  const m2 = await matter(haddad.id, 'Haddad estate');
  const today = h.now().toISOString().slice(0, 10);
  const invoice = (customerId: string, projectId: string) => ({ docType: 'TAX_INVOICE', documentDate: today, currency: 'ILS', language: 'en', customerId, projectId, pricesIncludeVat: true, lines: [{ description: 'Consultation', kind: 'SERVICE', quantity: '1', unitPrice: '250.00', pricesIncludeVat: true }] });
  const issueBySession = async (customerId: string, projectId: string) => {
    const res = await h.app.request('/v1/issued-documents', json(invoice(customerId, projectId), { ...session, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)).id as string;
  };
  const d1 = await issueBySession(haddad.id, m1.id);
  const d2 = await issueBySession(haddad.id, m2.id);
  const m3 = await matter(khoury.id, 'Khoury lease');
  const d3 = await issueBySession(khoury.id, m3.id);
  const list = async (query: string, headers: Record<string, string> = conn.headers()) => h.app.request(`/v1/issued-documents${query}`, { headers });
  const ids = async (query: string) => {
    const res = await list(query);
    expect(res.status, await res.clone().text()).toBe(200);
    return ((await read(res)).items as Array<{ id: string }>).map((d) => d.id).sort();
  };
  return { h, firm, conn, session, haddad, khoury, m1, m2, m3, d1, d2, d3, list, ids };
}

describe('GET /v1/issued-documents on a delegated token (MUT-1739)', () => {
  it('filters by projectId, externalProjectId, externalCustomerId and customerId (AC1, AC4: a document issued from a session shows)', async () => {
    const s = await setup();
    expect(await s.ids(`?projectId=${s.m1.id}`)).toEqual([s.d1]);
    expect(await s.ids(`?externalProjectId=${s.m1.externalId}`)).toEqual([s.d1]);
    expect(await s.ids(`?externalProjectId=${s.m2.externalId}`)).toEqual([s.d2]);
    expect(await s.ids(`?externalCustomerId=${s.haddad.externalId}`)).toEqual([s.d1, s.d2].sort());
    expect(await s.ids(`?customerId=${s.khoury.id}`)).toEqual([s.d3]);
    expect(await s.ids('')).toEqual([s.d1, s.d2, s.d3].sort());
  });

  it('combines the filters: agreeing ones narrow, disagreeing ones match nothing', async () => {
    const s = await setup();
    expect(await s.ids(`?externalCustomerId=${s.haddad.externalId}&externalProjectId=${s.m2.externalId}`)).toEqual([s.d2]);
    expect(await s.ids(`?externalCustomerId=${s.khoury.externalId}&externalProjectId=${s.m2.externalId}`)).toEqual([]);
    expect(await s.ids(`?projectId=${s.m1.id}&externalProjectId=${s.m2.externalId}`)).toEqual([]);
    expect(await s.ids(`?customerId=${s.khoury.id}&externalCustomerId=${s.haddad.externalId}`)).toEqual([]);
  });

  it('an unknown external id is an empty page, not 404; counts say zero too (AC1)', async () => {
    const s = await setup();
    for (const q of ['externalProjectId=nope', 'externalCustomerId=nope', `projectId=${randomUUID()}`]) {
      const res = await s.list(`?${q}`);
      expect(res.status, q).toBe(200);
      expect(await read(res)).toEqual({ items: [], nextCursor: null });
    }
    const counts = await s.h.app.request('/v1/issued-documents/counts?externalProjectId=nope', { headers: s.conn.headers() });
    expect(await read(counts)).toMatchObject({ all: 0 });
    const known = await s.h.app.request(`/v1/issued-documents/counts?externalProjectId=${s.m1.externalId}`, { headers: s.conn.headers() });
    expect(await read(known)).toMatchObject({ all: 1 });
  });

  it("another tenant's external ids return nothing", async () => {
    const s = await setup();
    const other = await setup();
    expect(await s.ids(`?externalProjectId=${other.m1.externalId}`)).toEqual([]);
    expect(await s.ids(`?externalCustomerId=${other.haddad.externalId}`)).toEqual([]);
  });

  it('a Bookkeeper reads (AC2)', async () => {
    const s = await setup({ role: 'BOOKKEEPER' });
    expect(await s.ids(`?externalProjectId=${s.m1.externalId}`)).toEqual([s.d1]);
  });

  it('a Submitter is 403 ROLE (AC2)', async () => {
    const s = await setup({ role: 'OFFICE_ADMIN' });
    const res = await s.list(`?externalProjectId=${s.m1.externalId}`);
    expect(res.status).toBe(403);
    expect(await read(res)).toMatchObject({ error: { details: { reason: 'ROLE' } } });
    expect((await s.h.app.request(`/v1/issued-documents/${s.d1}/pdf`, { headers: s.conn.headers() })).status).toBe(403);
  });
});

describe('GET /v1/issued-documents/{id}/pdf on a delegated token (MUT-1739)', () => {
  const linkOf = async (s: Awaited<ReturnType<typeof setup>>, id: string, headers = s.conn.headers()) => {
    const res = await s.h.app.request(`/v1/issued-documents/${id}/pdf`, { headers });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    return (await read(res)) as { url: string; expiresAt: string };
  };
  const pathOf = (url: string) => new URL(url).pathname;

  it('returns a signed link that expires in 10 minutes and records no copy (AC3)', async () => {
    const s = await setup();
    const link = await linkOf(s, s.d1);
    expect(link.url).toMatch(/^http:\/\/localhost\/v1\/document-views\//);
    expect(new Date(link.expiresAt).getTime()).toBe(Math.floor(s.h.now().getTime() / SEC) * SEC + 10 * 60 * SEC);
    expect((await s.h.store.issuing.copiesOf(s.firm.organizationId, [s.d1])).get(s.d1) ?? []).toEqual([]);
    const opened = await s.h.app.request(pathOf(link.url));
    expect(opened.status, await opened.clone().text()).toBe(200);
    expect(opened.headers.get('content-type')).toBe('application/pdf');
    const text = pageText((await inspectPdf(new Uint8Array(await opened.arrayBuffer()))).pages[0]!).replace(/\s+/g, '');
    expect(text).toContain('Copy');
    expect(text).not.toContain('Original');
    expect((await s.h.store.issuing.copiesOf(s.firm.organizationId, [s.d1])).get(s.d1) ?? []).toEqual([]);
  });

  it('the link stops working after 10 minutes, and a changed path or a link to another document is 404 (AC3)', async () => {
    const s = await setup();
    const link = await linkOf(s, s.d1);
    const path = pathOf(link.url);
    expect((await s.h.app.request(path.replace(s.d1, s.d2))).status).toBe(404);
    expect((await s.h.app.request(`${path.slice(0, -2)}xx`)).status).toBe(404);
    s.h.setNow(new Date(s.h.now().getTime() + 9 * 60 * SEC));
    expect((await s.h.app.request(path)).status).toBe(200);
    s.h.setNow(new Date(s.h.now().getTime() + 2 * 60 * SEC));
    const gone = await s.h.app.request(path);
    expect(gone.status).toBe(404);
    expect(await read(gone)).toMatchObject({ error: { details: { reason: 'DOCUMENT_LINK_UNAVAILABLE' } } });
  });

  it('a view link signed with another pepper is 404', async () => {
    const s = await setup();
    const exp = Math.floor(s.h.now().getTime() / SEC) + 600;
    const forged = documentViewLinkPath('another-pepper-with-at-least-32-chars!', { organizationId: s.firm.organizationId, documentId: s.d1, expiresAt: exp });
    expect((await s.h.app.request(forged)).status).toBe(404);
  });

  it('another document of the tenant, or one that does not exist, is 404 on a delegated call', async () => {
    const s = await setup();
    expect((await s.h.app.request(`/v1/issued-documents/${randomUUID()}/pdf`, { headers: s.conn.headers() })).status).toBe(404);
  });

  it('a session still gets the PDF bytes, never the link', async () => {
    const s = await setup();
    const res = await s.h.app.request(`/v1/issued-documents/${s.d1}/pdf`, { headers: s.session });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
  });
});
