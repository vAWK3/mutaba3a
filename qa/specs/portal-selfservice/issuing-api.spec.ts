import { randomUUID } from 'node:crypto';
import { test, expect } from '../../support/qa';
import { address, appCode, enableTwoFactor, grantFeature, grantPlan, liveState, qaBillingDetails, operatorAccount } from '../../support/selfService';

/**
 * MUT-1481 (ADR-534): an tax invoice/receipt paid in two lines, read the way the phone and the portal's drawers will send it
 * (MUT-1415, MUT-1480): the issue API on the live dev API, no portal screen. Needs PAYMENT_LINES on the live API
 * (support/selfservice-live.mjs). The owner signs in with the second step, as the issuing gate asks.
 */
const PASSWORD = 'Qa-payment-lines-2026!';

async function owner(): Promise<{ origin: string; cookie: string; profileId: string }> {
  const { origin } = liveState();
  const email = address('payment-lines');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await grantFeature(id, 'invoicing');
  await grantPlan(id, 'BUSINESS');
  const { secret } = await enableTwoFactor(email, PASSWORD, 'totp');
  const headers = { 'content-type': 'application/json', origin };
  const first = await fetch(`${origin}/v1/sessions`, { method: 'POST', headers, body: JSON.stringify({ email, password: PASSWORD }) });
  expect(first.status).toBe(403);
  const { error } = (await first.json()) as { error: { details: { challengeToken: string } } };
  const second = await fetch(`${origin}/v1/sessions/two-factor`, { method: 'POST', headers, body: JSON.stringify({ challengeToken: error.details.challengeToken, code: appCode(secret!, 1) }) });
  expect(second.status, await second.clone().text()).toBe(201);
  const cookie = /mut_session=[^;]+/.exec(second.headers.get('set-cookie') ?? '')![0];
  const profile = await fetch(`${origin}/v1/profiles`, { method: 'POST', headers: { ...headers, cookie, 'idempotency-key': randomUUID() }, body: JSON.stringify({ name: 'Nour Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', billingDetails: qaBillingDetails('Nour Studio') }) });
  expect(profile.status, await profile.clone().text()).toBe(201);
  return { origin, cookie, profileId: ((await profile.json()) as { id: string }).id };
}

test('An tax invoice/receipt paid 700 in cash (750 handed over) and 480 by card: two lines, the change returned, one VAT on the document', { tag: '@portal-selfservice.issuing-api.split-cash-card' }, async ({ page, step }) => {
  const request = page.request;
  let o!: Awaited<ReturnType<typeof owner>>;
  let on: Record<string, string> = {};
  let customerId = '';
  let issued: Record<string, unknown> & { paymentLines: Array<Record<string, unknown>> } = { paymentLines: [] };

  await step('A business owner with invoicing on sets the business details and the numbering, and adds a client', async () => {
    o = await owner();
    on = { cookie: o.cookie, origin: o.origin, 'x-mutaba3a-profile': o.profileId };
    expect((await request.put(`${o.origin}/v1/issuer`, { headers: on, data: { legalName: 'Nour Studio Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' } })).ok()).toBe(true);
    expect((await request.put(`${o.origin}/v1/issuing/numbering`, { headers: on, data: { alreadyIssuing: false } })).ok()).toBe(true);
    const client = await request.post(`${o.origin}/v1/customers`, { headers: { ...on, 'idempotency-key': randomUUID() }, data: { name: 'Haddad Trading', kind: 'BUSINESS', taxId: '516667276' } });
    // MUT-1853 (ADR-541, tax_details_required in production): a business client needs its VAT file or company number.
    expect(client.status(), await client.text()).toBe(201);
    customerId = ((await client.json()) as { id: string }).id;
  });

  await step('Issue an tax invoice/receipt for 1,000.00 + VAT paid as 700.00 cash with 750.00 handed over, and 480.00 by card ending 1234', async () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const res = await request.post(`${o.origin}/v1/issued-documents`, {
      headers: { ...on, 'idempotency-key': randomUUID() },
      data: {
        docType: 'TAX_INVOICE_RECEIPT',
        documentDate: today,
        currency: 'ILS',
        language: 'en',
        customerId,
        lines: [{ description: 'Website work', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }],
        payments: [
          { method: 'CASH', amount: '700.00', receivedOn: today, tendered: '750.00' },
          { method: 'CARD', amount: '480.00', receivedOn: today, cardLast4: '1234', cardIssuer: 'Isracard' },
        ],
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    issued = (await res.json()) as typeof issued;
  });

  await step('Read the document back', async () => {
    const read = await request.get(`${o.origin}/v1/issued-documents/${issued.id as string}`, { headers: on });
    const doc = (await read.json()) as typeof issued;
    expect(doc).toMatchObject({ gross: '1180.00', vat: '180.00', settlement: 'PAID' });
    expect(doc.paymentLines).toEqual([
      expect.objectContaining({ method: 'CASH', amount: '700.00', tendered: '750.00', change: '50.00' }),
      expect.objectContaining({ method: 'CARD', amount: '480.00', cardLast4: '1234', change: null }),
    ]);
  });
});
