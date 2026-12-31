import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../../support/qa';
import { api, daytimeZone, makePerson } from '../../support/accountantMessagesApi';
import { SIGNUP_PASSWORD, chooseLanguage, grantCoverage, liveState, qaBillingDetails, signInThroughForm } from '../../support/selfService';

/** MUT-1799 on the live dev API: a supplier's credit note filed on an expense is not proof of payment. */
const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'server', 'ocr', 'tests', 'fixtures', 'syn-025-en-photo.jpg');

test('A credit note attached to an expense never clears its Needs receipt', { tag: '@portal-selfservice.review.credit-note-not-proof' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const owner = await makePerson('credit', 'Nour Haddad', 'en', zone);
  await grantCoverage(owner.id);
  const book = (await api<{ id: string }>(owner, 'POST', '/v1/profiles', { name: 'Haddad Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: zone, billingDetails: qaBillingDetails('Haddad Studio') })).id;
  /** A call in the business profile, as the portal makes it. */
  const call = async (method: string, url: string, body?: unknown, extra: Record<string, string> = {}) => {
    const res = await fetch(`${liveState().origin}${url}`, {
      method,
      headers: { cookie: owner.cookie, origin: liveState().origin, 'x-mutaba3a-profile': book, 'idempotency-key': crypto.randomUUID(), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    expect([200, 201], `${method} ${url} -> ${res.status} ${text}`).toContain(res.status);
    return JSON.parse(text) as Record<string, any>;
  };
  const today = new Date().toISOString().slice(0, 10);
  const noted = await call('POST', '/v1/expenses', { occurredOn: today, amount: '240.00', currency: 'ILS', vendor: 'North Station', title: 'Fuel' });
  const receipted = await call('POST', '/v1/expenses', { occurredOn: today, amount: '90.00', currency: 'ILS', vendor: 'Paper House', title: 'Paper' });

  /** Upload a file and say what it is, then file it on the expense. */
  const fileAs = async (filename: string, documentKind: string, expenseId: string) => {
    const bytes = fs.readFileSync(FIXTURE);
    const started = await call('POST', '/v1/receipts/uploads', { filename, mimeType: 'image/jpeg', sizeBytes: bytes.length });
    const put = await fetch(started.upload.url, { method: 'PUT', headers: started.upload.headers, body: bytes });
    expect(put.ok, `upload ${put.status}`).toBe(true);
    const done = await call('POST', `/v1/receipts/${started.receipt.id}/complete`, {});
    const receipt = done.receipt ?? done;
    await call('PATCH', `/v1/receipts/${started.receipt.id}`, { documentKind }, { 'if-match': String(receipt.version) });
    await call('POST', `/v1/receipts/${started.receipt.id}/file`, { expenseId });
  };
  const needs = page.getByRole('link', { name: /^Needs receipt/ });

  await step('Two expenses with no receipt are in Needs receipt', async () => {
    await chooseLanguage(page, 'en');
    await signInThroughForm(page, owner.email, SIGNUP_PASSWORD, 'en');
    await expect(page).toHaveURL(/\/p\//);
    await page.goto(`/p/${book}/expenses`);
    await expect(needs).toHaveText(/2$/);
  });
  await step('File a credit note on one expense, and a receipt on the other', async () => {
    await fileAs('credit-note-5001.jpg', 'CREDIT_NOTE', noted.expense?.id ?? noted.id);
    await fileAs('receipt-5002.jpg', 'RECEIPT', receipted.expense?.id ?? receipted.id);
  });
  await step('Open Needs receipt: the expense with the credit note is still there, the one with a receipt is not', async () => {
    await page.reload();
    await expect(needs).toHaveText(/1$/);
    await needs.click();
    const rows = page.getByRole('list', { name: 'Entries from statements' }).getByRole('listitem');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Fuel');
    await expect(rows.first()).toContainText('240.00');
  });
});
