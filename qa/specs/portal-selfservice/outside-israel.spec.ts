import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { address, appCode, chooseLanguage, declineMarketingAsk, enableTwoFactor, grantFeature, grantPlan, liveState, mailTo, operatorAccount, reachHome, setupLinkIn, skipSetupPasskey, submitSignup } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-2420 (ADR-785): businesses outside Israel, on the live API. Needs the API started with CORE_INVOICING on and no
 * BILLING_DETAILS_DUE (support/selfservice-live.mjs). Owners sign in with the second step, as the issuing gate asks.
 */
const PASSWORD = 'Qa-outside-israel-2026!';
const ISRAELI_WORDING = /tax invoice|allocation number|dealer|shekel|₪/i;
/** Home's suggestion of the Israeli layer, in either wording: "tax ID" in Israel, "tax number" in the words outside it. */
const NO_TAX_NUMBER = /without a tax (ID|number)/i;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });

interface Owner {
  page: Page;
  origin: string;
}

async function signedIn(page: Page, label: string, features: readonly string[] = []): Promise<Owner> {
  const { origin } = liveState();
  const email = address(label);
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await grantFeature(id, 'invoicing');
  for (const feature of features) await grantFeature(id, feature);
  await grantPlan(id, 'BUSINESS');
  const { secret } = await enableTwoFactor(email, PASSWORD, 'totp');
  const headers = { 'content-type': 'application/json', origin };
  const first = await fetch(`${origin}/v1/sessions`, { method: 'POST', headers, body: JSON.stringify({ email, password: PASSWORD }) });
  const { error } = (await first.json()) as { error: { details: { challengeToken: string } } };
  const second = await fetch(`${origin}/v1/sessions/two-factor`, { method: 'POST', headers, body: JSON.stringify({ challengeToken: error.details.challengeToken, code: appCode(secret!, 1) }) });
  expect(second.status, await second.clone().text()).toBe(201);
  const value = /mut_session=([^;]+)/.exec(second.headers.get('set-cookie') ?? '')![1]!;
  await page.context().addCookies([{ name: 'mut_session', value, url: origin }]);
  return { page, origin };
}

const headersOf = (o: Owner, profileId?: string) => ({ origin: o.origin, 'idempotency-key': randomUUID(), ...(profileId ? { 'x-mutaba3a-profile': profileId } : {}) });

async function post<T = { id: string }>(o: Owner, path: string, data: unknown, profileId?: string): Promise<T> {
  const res = await o.page.request.post(`${o.origin}${path}`, { headers: headersOf(o, profileId), data });
  expect(res.status(), `${path} ${await res.text()}`).toBe(201);
  return (await res.json()) as T;
}
async function put(o: Owner, path: string, data: unknown, profileId?: string): Promise<void> {
  const res = await o.page.request.put(`${o.origin}${path}`, { headers: headersOf(o, profileId), data });
  expect(res.status(), `${path} ${await res.text()}`).toBe(200);
}
const business = async (o: Owner, name: string) => (await post(o, '/v1/profiles', { name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
/** An amount owed by a client who gets the invoice right away, so it waits in To issue (the default waits for the payment). */
async function owed(o: Owner, profileId: string, amount: string, currency: string, client: object): Promise<void> {
  const customer = await post<{ id: string; version: number }>(o, '/v1/customers', client, profileId);
  const res = await o.page.request.patch(`${o.origin}/v1/customers/${customer.id}`, { headers: { ...headersOf(o, profileId), 'if-match': String(customer.version) }, data: { documentsPreference: 'TAX_INVOICE_FIRST' } });
  expect(res.status(), await res.text()).toBe(200);
  await post(o, '/v1/income', { kind: 'owed', amount, currency, occurredOn: today(), customerId: customer.id, title: 'Website work' }, profileId);
}

async function home(page: Page, profileId: string) {
  await page.goto(`/p/${profileId}`);
  await page.getByRole('navigation', { name: 'Sections', exact: true }).waitFor();
  const usage = page.getByRole('button', { name: "Don't share" });
  if (await usage.isVisible()) await usage.click();
}

/** New business through the drawer: the billing address, then the business. Returns its id. */
async function addBusiness(page: Page, from: string, b: { country: string; name: string; street: string; city: string; currency: string }): Promise<string> {
  await page.goto(`/p/${from}?newProfile=true`);
  await page.getByRole('radio', { name: /^Business/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Add a business' });
  await expect(drawer.getByRole('button', { name: 'Next' })).toBeDisabled();
  await drawer.getByRole('combobox', { name: /Country/ }).selectOption(b.country);
  await expect(drawer.getByTestId('country-brings')).toContainText('Your own tax rate');
  await drawer.getByLabel(/Legal name/).fill(b.name);
  await drawer.getByLabel(/^Address/).fill(b.street);
  await drawer.getByLabel(/City/).fill(b.city);
  await drawer.getByRole('button', { name: 'Next' }).click();
  await expect(drawer.getByLabel('Name', { exact: true })).toHaveValue(b.name);
  await drawer.getByRole('combobox', { name: 'Currency' }).selectOption(b.currency);
  const made = page.waitForResponse((r) => r.url().endsWith('/v1/profiles') && r.request().method() === 'POST');
  await drawer.getByRole('button', { name: 'Add the business' }).click();
  const res = await made;
  expect(res.status(), await res.text()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  await expect(page).toHaveURL(new RegExp(`/p/${id}`));
  return id;
}

/** Step 1 of the invoicing setup with the business's own tax; the numbering is saved through the API. */
async function setUpInvoicing(o: Owner, profileId: string, tax: { name: string; rate: string }) {
  const { page } = o;
  await page.goto(`/p/${profileId}/you/invoicing`);
  const start = page.getByRole('button', { name: 'Begin setup' });
  await expect(start.or(page.getByLabel(/Legal name/)).first()).toBeVisible();
  if (await start.isVisible()) await start.click();
  await expect(page.getByRole('combobox', { name: /Country/ })).toHaveCount(0);
  await page.getByLabel(/^Email/).fill('hello@business.example');
  await page.getByText('Add tax', { exact: true }).click();
  await page.getByLabel(/Tax name/).fill(tax.name);
  await page.getByLabel(/^Rate %/).fill(tax.rate);
  const saved = page.waitForResponse((r) => r.url().endsWith('/v1/issuer') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  expect((await saved).status()).toBe(200);
  await put(o, '/v1/issuing/numbering', { alreadyIssuing: false }, profileId);
}

async function openIssue(page: Page, profileId: string) {
  await page.goto(`/p/${profileId}/documents/to-issue`);
  await page.getByTestId(/^due-issue-(?!all-)/).first().click();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  await expect(drawer.getByTestId('issue-totals')).toBeVisible();
  return drawer;
}
async function issue(page: Page) {
  const issued = page.waitForResponse((r) => r.url().endsWith('/v1/issued-documents') && r.request().method() === 'POST');
  await page.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  const res = await issued;
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Record<string, unknown>;
}

test.beforeEach(async ({ page }) => {
  await stubTurnstile(page, 'pass');
  await chooseLanguage(page, 'en');
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('A business in the United Kingdom issues an invoice with its own 20% tax, beside an Israeli one on the same billing account', { tag: '@portal-selfservice.outside-israel.uk-invoice' }, async ({ page, step }) => {
  const o = await signedIn(page, 'uk', ['team_access']); // the VAT report is on the Team page
  const israeli = await business(o, 'Nour Studio');
  await put(o, `/v1/profiles/${israeli}/billing-details`, { country: 'IL', legalName: 'Nour Studio', line1: 'Main St 1', city: 'Nazareth' });
  let uk = '';
  await step('Add a business: the United Kingdom, its address, then its name and currency', async () => {
    uk = await addBusiness(page, israeli, { country: 'GB', name: 'Northwind Ltd', street: '1 High St', city: 'London', currency: 'EUR' });
  });
  await step('Set up invoicing: no country asked, VAT at 20%', async () => {
    await setUpInvoicing(o, uk, { name: 'VAT', rate: '20' });
  });
  await step('Open the 1,200.00 owed in To issue: VAT 20% in the totals and no Israeli wording', async () => {
    await owed(o, uk, '1200.00', 'EUR', { name: 'Harbour Books', kind: 'BUSINESS' });
    const drawer = await openIssue(page, uk);
    await expect(drawer.getByTestId('issue-tax-2000')).toContainText(/VAT\u2069? 20%/);
    await expect(drawer.getByTestId('issue-country-stays')).toContainText('United Kingdom');
    expect(await drawer.innerText()).not.toMatch(ISRAELI_WORDING);
    await attachScreenshot(page, 'outside-israel-uk-issue');
  });
  await step('Issue the invoice', async () => {
    expect(await issue(page)).toMatchObject({ docType: 'TAX_INVOICE', currency: 'EUR', vatRateBasisPoints: 2000, jurisdiction: 'GB', allocationNumber: null });
  });
  await step('Reports in the United Kingdom have no VAT periods; in the Israeli business they do', async () => {
    await page.goto(`/p/${uk}/reports`);
    await page.getByRole('navigation', { name: 'Sections', exact: true }).waitFor();
    await expect(page.getByRole('main')).not.toContainText(ISRAELI_WORDING);
    await page.goto(`/p/${uk}/firm/vat`);
    await expect(page).not.toHaveURL(/\/firm\/vat/);
    await page.goto(`/p/${israeli}/firm/vat`);
    await expect(page).toHaveURL(new RegExp(`/p/${israeli}/firm/vat`));
  });
  await step('Billing lists both addresses under one billing account', async () => {
    await page.goto(`/p/${uk}?billing=true`);
    const billing = page.getByRole('dialog', { name: /Billing/ });
    await expect(billing).toContainText('Northwind Ltd');
    await expect(billing).toContainText('Nour Studio');
    await attachScreenshot(page, 'outside-israel-billing');
  });
});

test('A business in Estonia invoices in euros with one line at 0%', { tag: '@portal-selfservice.outside-israel.estonia-zero-line' }, async ({ page, step }) => {
  const o = await signedIn(page, 'ee');
  const first = await business(o, 'Nour Studio');
  let ee = '';
  await step('Add a business in Estonia, in euros, with its tax KM at 24%', async () => {
    ee = await addBusiness(page, first, { country: 'EE', name: 'Studio OÜ', street: 'Pikk 1', city: 'Tallinn', currency: 'EUR' });
    await setUpInvoicing(o, ee, { name: 'KM', rate: '24' });
  });
  await step('Start an invoice for a client: one line at 24%, one at 0%', async () => {
    await post(o, '/v1/customers', { name: 'Harbour Books', kind: 'BUSINESS' }, ee);
    await page.goto(`/p/${ee}`);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menu', { name: 'New' }).getByRole('menuitem', { name: 'Invoice or receipt' }).click();
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByLabel('Client', { exact: true }).fill('Harbour');
    await drawer.getByRole('listbox').getByRole('option', { name: 'Harbour Books', exact: true }).click();
    const invoice = drawer.getByRole('radio', { name: /^(Invoice|Tax invoice)(,|$)/ });
    await invoice.check({ force: true });
    const first = drawer.getByTestId('issue-line-0');
    await first.getByLabel(/^Description/).fill('Website work');
    await first.getByLabel(/^Price/).fill('100');
    await drawer.getByRole('button', { name: 'Add a line' }).click();
    const line = drawer.getByTestId('issue-line-1');
    await line.getByLabel(/^Description/).fill('Export hosting');
    await line.getByLabel(/^Price/).fill('50');
    await line.getByRole('button', { name: 'Line options' }).click();
    await line.getByLabel(/^Rate %/).fill('0');
    await expect(drawer.getByTestId('issue-tax-2400')).toContainText(/KM\u2069? 24%/);
    await expect(drawer.getByTestId('issue-tax-0')).toContainText(/KM\u2069? 0%/);
    await attachScreenshot(page, 'outside-israel-estonia-issue');
  });
  await step('Issue the invoice: two rates on one document', async () => {
    const doc = await issue(page);
    expect(doc).toMatchObject({ currency: 'EUR', jurisdiction: 'EE' });
    expect((doc.lines as Array<{ vatRateBasisPoints: number }>).map((l) => l.vatRateBasisPoints)).toEqual([2400, 0]);
  });
});

test('An Israeli business issues its tax invoice as before', { tag: '@portal-selfservice.outside-israel.israel-unchanged' }, async ({ page, step }) => {
  const o = await signedIn(page, 'il');
  const il = await business(o, 'Nour Studio');
  await step('An Israeli business with its billing address confirmed and its invoicing set up', async () => {
    await put(o, `/v1/profiles/${il}/billing-details`, { country: 'IL', legalName: 'Nour Studio Ltd.', line1: 'Main St 1', city: 'Nazareth' });
    await put(o, '/v1/issuer', { legalName: 'Nour Studio Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, il);
    await put(o, '/v1/issuing/numbering', { alreadyIssuing: false }, il);
    await owed(o, il, '1180.00', 'ILS', { name: 'Haddad Trading', kind: 'BUSINESS', taxId: '516667276' });
  });
  await step('Open the invoice: a tax invoice with Israeli VAT and no rate field', async () => {
    const drawer = await openIssue(page, il);
    await expect(drawer.getByRole('radio', { name: 'Tax invoice', exact: true })).toBeVisible();
    await expect(drawer.getByTestId('issue-totals')).toContainText('18%');
    await expect(drawer.getByTestId('issue-tax-1800')).toHaveCount(0);
    await attachScreenshot(page, 'outside-israel-israel-issue');
  });
  await step('Issue the tax invoice', async () => {
    expect(await issue(page)).toMatchObject({ docType: 'TAX_INVOICE', currency: 'ILS', vatRateBasisPoints: 1800, jurisdiction: 'IL' });
  });
});

test('An Israeli business that never confirmed its billing details still issues a tax invoice, a receipt and a credit note', { tag: '@portal-selfservice.outside-israel.israel-not-confirmed' }, async ({ page, step }) => {
  const o = await signedIn(page, 'il-open');
  const il = await business(o, 'Nour Studio');
  await put(o, '/v1/issuer', { legalName: 'Nour Studio Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, il);
  await put(o, '/v1/issuing/numbering', { alreadyIssuing: false }, il);
  await owed(o, il, '1180.00', 'ILS', { name: 'Haddad Trading', kind: 'BUSINESS', taxId: '516667276' });
  const title = page.getByTestId('issued-doc-title');
  const action = async (name: string) => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name }).click();
  };
  let invoice = '';
  await step('Open Home: it asks to confirm the billing details', async () => {
    await home(page, il);
    await expect(page.getByTestId('billing-address-notice')).toContainText('Confirm billing details');
    await attachScreenshot(page, 'outside-israel-not-confirmed-home');
  });
  await step('Issue the tax invoice, without confirming', async () => {
    await openIssue(page, il);
    const doc = await issue(page);
    expect(doc).toMatchObject({ docType: 'TAX_INVOICE', currency: 'ILS', vatRateBasisPoints: 1800, jurisdiction: 'IL' });
    invoice = `/p/${il}/documents/issued/${String(doc.id)}`;
    await page.goto(invoice);
    await expect(title).toContainText('Tax invoice 1');
  });
  await step('Record a payment of 590.00: a receipt is issued', async () => {
    await action('Record payment');
    const pay = page.getByRole('dialog', { name: /Record payment/ });
    await pay.getByLabel('Amount (ILS)').fill('590');
    await pay.getByRole('radio', { name: 'Bank transfer' }).click();
    await pay.getByRole('button', { name: 'Record payment' }).click();
    await expect(pay).toContainText('Document 1 issued.');
    await pay.getByRole('button', { name: 'Show' }).click();
    await expect(title).toContainText('Receipt 1');
  });
  await step('Issue a credit note for 118.00 from the tax invoice', async () => {
    await page.goto(invoice);
    await action('Issue a credit note');
    const drawer = page.getByRole('dialog', { name: 'Issue a document' });
    await drawer.getByRole('textbox', { name: 'Price', exact: true }).fill('118');
    expect(await issue(page)).toMatchObject({ docType: 'CREDIT_NOTE', jurisdiction: 'IL' });
    await expect(title).toContainText('Credit note 1');
    await attachScreenshot(page, 'outside-israel-not-confirmed-credit-note');
  });
  await step('Open Home again: it still asks', async () => {
    await home(page, il);
    await expect(page.getByTestId('billing-address-notice')).toContainText('Confirm billing details');
  });
});

test('A business that never confirmed its billing address is asked on Home until its owner does', { tag: '@portal-selfservice.outside-israel.confirm-prompt' }, async ({ page, step }) => {
  const o = await signedIn(page, 'confirm');
  const id = await business(o, 'Nour Studio');
  await post(o, '/v1/customers', { name: 'Harbour Books' }, id);
  await step('Open Home: billing details to confirm, with no last day, everything else as before', async () => {
    await home(page, id);
    await expect(page.getByRole('main')).toContainText(NO_TAX_NUMBER);
    await expect(page.getByTestId('billing-address-notice')).toContainText('Confirm billing details');
    await expect(page.getByTestId('billing-address-notice')).not.toContainText('Confirm billing details by');
    await attachScreenshot(page, 'outside-israel-confirm-prompt');
  });
  await step('Choose Confirm: no country is chosen for you', async () => {
    await page.getByTestId('billing-address-notice').getByRole('button', { name: 'Confirm' }).click();
    const drawer = page.getByRole('dialog', { name: 'Confirm billing details' });
    await expect(drawer.getByRole('combobox', { name: /Country/ })).toHaveValue('');
    await drawer.getByRole('combobox', { name: /Country/ }).selectOption('IL');
    await drawer.getByLabel(/Legal name/).fill('Nour Studio Ltd.');
    await drawer.getByLabel(/^Address/).fill('Main St 1');
    await drawer.getByLabel(/City/).fill('Nazareth');
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer).toHaveCount(0);
  });
  await step('The prompt is gone, also after opening Home again; the client without a tax number still waits', async () => {
    await expect(page.getByTestId('billing-address-notice')).toHaveCount(0);
    await home(page, id);
    await expect(page.getByRole('main')).toContainText(NO_TAX_NUMBER);
    await expect(page.getByTestId('billing-address-notice')).toHaveCount(0);
  });
});

test('A business outside Israel confirms its billing address from Home and is no longer asked for tax numbers', { tag: '@portal-selfservice.outside-israel.confirm-prompt-abroad' }, async ({ page, step }) => {
  const o = await signedIn(page, 'confirm-abroad');
  const id = await business(o, 'Nour Studio');
  await post(o, '/v1/customers', { name: 'Harbour Books' }, id);
  await step('Open Home: billing details to confirm, and a client without a tax number waits', async () => {
    await home(page, id);
    await expect(page.getByTestId('billing-address-notice')).toContainText('Confirm billing details');
    await expect(page.getByRole('main')).toContainText(NO_TAX_NUMBER);
  });
  await step('Confirm the billing address in Palestine', async () => {
    await page.getByTestId('billing-address-notice').getByRole('button', { name: 'Confirm' }).click();
    const drawer = page.getByRole('dialog', { name: 'Confirm billing details' });
    await drawer.getByRole('combobox', { name: /Country/ }).selectOption('PS');
    await drawer.getByLabel(/Legal name/).fill('Nour Studio Ltd.');
    await drawer.getByLabel(/^Address/).fill('Main St 1');
    await drawer.getByLabel(/City/).fill('Ramallah');
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer).toHaveCount(0);
  });
  await step('Home again: no prompt, and nothing about tax numbers', async () => {
    await expect(page.getByTestId('billing-address-notice')).toHaveCount(0);
    await home(page, id);
    await expect(page.getByTestId('billing-address-notice')).toHaveCount(0);
    // The client is on Home before the absence is read, so the count had its chance to show.
    await expect(page.getByRole('main')).toContainText('Harbour Books');
    await expect(page.getByRole('main')).not.toContainText(NO_TAX_NUMBER);
    await attachScreenshot(page, 'outside-israel-confirmed-abroad-home');
  });
});

/** MUT-2773: the currencies a business works with, outside Israel. */
const currenciesOf = async (page: Page, profileId: string) => {
  const me = (await (await page.request.get('/v1/me')).json()) as { profiles: Array<{ id: string; defaultCurrency: string; currencies: string[] }> };
  const p = me.profiles.find((x) => x.id === profileId)!;
  return { defaultCurrency: p.defaultCurrency, currencies: [...p.currencies].sort() };
};
const choiceCard = (page: Page) => page.getByRole('region', { name: 'Choose your currencies' });

/** An existing business whose billing address is in Palestine and that was never asked for its currencies. */
async function neverAsked(page: Page, label: string) {
  const o = await signedIn(page, label);
  const id = await business(o, 'Nour Studio');
  await put(o, `/v1/profiles/${id}/billing-details`, { country: 'PS', legalName: 'Nour Studio Ltd.', line1: 'Main St 1', city: 'Ramallah' });
  return { o, id };
}

/** Answer the next saves of a profile with an error the QA server can't be put in: the books' lock needs open books. */
async function refuseSave(page: Page, status: number, code: string) {
  await page.route(/\/v1\/profiles\/[^/?]+$/, (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code, message: code } }) })
      : route.fallback(),
  );
}

test('A new business outside Israel chooses its currencies at sign-up', { tag: '@portal-selfservice.outside-israel.currencies-signup' }, async ({ page, step }) => {
  const email = address('currencies-signup');
  await step('Sign up for a business and set a password', async () => {
    await page.goto('/signup');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await submitSignup(page, 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
    await page.goto(setupLinkIn(await mailTo(email, 'finish-signup')));
    await page.getByRole('button', { name: 'For a business' }).click();
    await page.getByLabel('New password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await skipSetupPasskey(page, 'en');
    await declineMarketingAsk(page, 'en');
  });
  await step('Your business: a billing address in Jordan, default JOD, also USD', async () => {
    await page.getByLabel('Business name').fill('Petra Studio');
    await page.getByRole('combobox', { name: /Country/ }).selectOption('JO');
    await page.getByLabel(/Legal name/).fill('Petra Studio');
    await page.getByLabel(/^Address/).fill('Rainbow St 1');
    await page.getByLabel(/City/).fill('Amman');
    await page.getByLabel('Default currency').selectOption('JOD');
    await page.getByRole('group', { name: 'Also use' }).getByRole('button', { name: 'USD' }).click();
    await attachScreenshot(page, 'currencies-signup');
  });
  let id = '';
  await step('Continue: the business is created with the two currencies', async () => {
    const made = page.waitForResponse((r) => r.url().endsWith('/v1/profiles') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Continue' }).click();
    const later = page.getByRole('button', { name: 'Later' });
    if (await later.isVisible()) await later.click();
    const res = await made;
    expect(res.status(), await res.text()).toBe(201);
    id = ((await res.json()) as { id: string }).id;
    await reachHome(page);
    expect(await currenciesOf(page, id)).toEqual({ defaultCurrency: 'JOD', currencies: ['JOD', 'USD'] });
    await expect(choiceCard(page)).toHaveCount(0);
  });
  await step('A new expense offers only those two', async () => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menu', { name: 'New' }).getByRole('menuitem', { name: /^Expense/ }).click();
    const currency = page.getByRole('dialog').getByRole('combobox', { name: /Currency/ });
    await expect(currency).toHaveValue('JOD');
    await expect(currency.locator('option')).toHaveText(['USD', 'JOD']);
    await attachScreenshot(page, 'currencies-picker');
  });
});

test('An existing business outside Israel is asked once which currencies it works with', { tag: '@portal-selfservice.outside-israel.currencies-existing' }, async ({ page, step }) => {
  const { id } = await neverAsked(page, 'currencies-existing');
  await step('Open Home: it asks, with nothing chosen', async () => {
    await home(page, id);
    await expect(choiceCard(page).getByLabel('Default currency')).toHaveValue('');
    await expect(choiceCard(page).getByRole('button', { name: 'Save' })).toBeDisabled();
    await attachScreenshot(page, 'currencies-ask');
  });
  await step('Choose JOD and also ILS, then Save', async () => {
    await choiceCard(page).getByLabel('Default currency').selectOption('JOD');
    await choiceCard(page).getByRole('button', { name: 'ILS' }).click();
    await choiceCard(page).getByRole('button', { name: 'Save' }).click();
    await expect(choiceCard(page)).toHaveCount(0);
    expect(await currenciesOf(page, id)).toEqual({ defaultCurrency: 'JOD', currencies: ['ILS', 'JOD'] });
  });
  await step('Home again does not ask; the business settings show the choice and can change it', async () => {
    await home(page, id);
    await expect(choiceCard(page)).toHaveCount(0);
    await page.goto(`/p/${id}/profiles/${id}`);
    await expect(page.getByLabel('Default currency')).toHaveValue('JOD');
    await expect(page.getByRole('group', { name: 'Also use' }).getByRole('button', { name: 'ILS' })).toHaveAttribute('aria-pressed', 'true');
    await attachScreenshot(page, 'currencies-settings');
  });
});

test('The default currency stays while accounting books are open', { tag: '@portal-selfservice.outside-israel.currencies-locked' }, async ({ page, step }) => {
  const { id } = await neverAsked(page, 'currencies-locked');
  await refuseSave(page, 409, 'LEDGER_CURRENCY_LOCKED');
  await step('Choose another default and Save: it goes back, with the reason', async () => {
    await home(page, id);
    await choiceCard(page).getByLabel('Default currency').selectOption('JOD');
    await choiceCard(page).getByRole('button', { name: 'Save' }).click();
    await expect(choiceCard(page)).toContainText('The default currency is fixed while accounting books are open.');
    await expect(choiceCard(page).getByLabel('Default currency')).toHaveValue('ILS');
    await attachScreenshot(page, 'currencies-locked');
  });
});

test('A choice that does not save says so and can be saved again', { tag: '@portal-selfservice.outside-israel.currencies-not-saved' }, async ({ page, step }) => {
  const { id } = await neverAsked(page, 'currencies-not-saved');
  await refuseSave(page, 500, 'INTERNAL');
  await step('Save while the server fails', async () => {
    await home(page, id);
    await choiceCard(page).getByLabel('Default currency').selectOption('USD');
    await choiceCard(page).getByRole('button', { name: 'Save' }).click();
    await expect(choiceCard(page)).toContainText('Not saved. Try again.');
    await attachScreenshot(page, 'currencies-not-saved');
  });
  await step('Save again', async () => {
    await page.unrouteAll();
    await choiceCard(page).getByRole('button', { name: 'Save' }).click();
    await expect(choiceCard(page)).toHaveCount(0);
    expect(await currenciesOf(page, id)).toEqual({ defaultCurrency: 'USD', currencies: ['USD'] });
  });
});
