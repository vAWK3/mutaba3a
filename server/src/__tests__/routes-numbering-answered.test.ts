import { describe, expect, it } from 'vitest';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { asPartnerFromMalafat, brandFromPortal, FIRM_ISSUER, registerStepUpKey } from './helpers/malafat-issuing.js';
import { json, read, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-2601: Malafat's Numbering card saves through PUT /v1/issuing/starting-numbers/{docType} (delegated token + step-up),
 * never PUT /v1/issuing/numbering. That save is the firm's numbering answer, with a changed number or the same one.
 */

/** A managed firm set up from Malafat in everything but the numbering. */
async function firmWithoutNumbering() {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const conn = await connectDelegated(h, partner, firm);
  const key = await registerStepUpKey(h, firm);
  const fromMalafat = () => asPartnerFromMalafat(h, firm, partner, conn, key);
  const session = (p: Person = partner) => ({ ...p.cookie, 'x-mutaba3a-profile': firm.organizationId });
  expect((await h.app.request('/v1/issuer', json(FIRM_ISSUER, await fromMalafat(), 'PUT'))).status).toBe(200);
  await brandFromPortal(h, firm, partner);
  const setup = async () => read(await h.app.request('/v1/issuing/setup', { headers: session() }));
  const save = async (docType: string, start: number) => h.app.request(`/v1/issuing/starting-numbers/${docType}`, json({ start }, await fromMalafat(), 'PUT'));
  return { h, firm, setup, save, fromMalafat };
}

describe('a number saved from Malafat answers the numbering question (MUT-2601)', () => {
  it('clears "numbering missing" and the next document takes the saved number', async () => {
    const f = await firmWithoutNumbering();
    expect(await f.setup()).toMatchObject({ canIssue: false, missing: ['NUMBERING'], steps: { numbering: 'todo' } });

    const res = await f.save('PAYMENT_REQUEST', 41);
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await f.setup();
    expect(after).toMatchObject({ canIssue: true, missing: [], steps: { numbering: 'done' } });
    expect((after.missingItems as Array<{ item: string }>).map((i) => i.item)).not.toContain('numbering');

    const customer = await f.h.app.request('/v1/customers', json({ name: 'Haddad' }, { authorization: `Bearer ${f.firm.orgKey}`, 'idempotency-key': 'mut2601-customer' }));
    expect(customer.status, await customer.clone().text()).toBe(201);
    const customerId = (await read(customer)).id;
    const matter = await f.h.app.request('/v1/projects', json({ customerId, name: 'Haddad v. State', currency: 'ILS' }, { authorization: `Bearer ${f.firm.orgKey}`, 'idempotency-key': 'mut2601-matter' }));
    expect(matter.status, await matter.clone().text()).toBe(201);
    const document = { docType: 'PAYMENT_REQUEST', customerId, projectId: (await read(matter)).id, currency: 'ILS', language: 'en', documentDate: f.h.now().toISOString().slice(0, 10), lines: [{ description: 'Consultation', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] };
    const issued = await f.h.app.request('/v1/issued-documents', json(document, { ...(await f.fromMalafat()), 'idempotency-key': 'mut2601-issue' }));
    expect(issued.status, await issued.clone().text()).toBe(201);
    expect(await read(issued)).toMatchObject({ number: 41 });
  });

  it('the same number sent again is an answer: nothing is renumbered', async () => {
    const f = await firmWithoutNumbering();
    const res = await f.save('TAX_INVOICE', 1);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toMatchObject({ start: 1, next: 1 });
    expect(await f.setup()).toMatchObject({ canIssue: true, missing: [] });
    expect((await f.h.store.issuing.counters(f.firm.organizationId)).map((c) => [c.docType, c.start, c.next])).toEqual([['TAX_INVOICE', 1, 1]]);
  });

  it('a refused number answers nothing', async () => {
    const f = await firmWithoutNumbering();
    expect((await f.save('TAX_INVOICE', 0)).status).toBe(422);
    expect(await f.setup()).toMatchObject({ canIssue: false, missing: ['NUMBERING'] });
  });
});
