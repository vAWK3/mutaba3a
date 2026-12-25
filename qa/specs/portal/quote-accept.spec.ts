import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid } from '../../support/portalApi';

/** MUT-2214: the quote's public page and the owner's side. Written with the build, not run yet (sprint mode, no QA). The quote-link routes are stubbed on the page. */
const C1 = customer(0).id;
const QUOTE = uid(0xd0, 500);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const publicQuote = (over: Record<string, unknown> = {}) => ({
  state: 'open',
  language: 'en',
  business: { name: 'Nour Studio', logo: null },
  number: 'QT-0007',
  date: daysAgo(4),
  validUntil: '2027-01-09',
  customer: { name: 'Al-Nour Development' },
  currency: 'ILS',
  lines: [{ description: 'Brand identity', quantity: '1', unitPrice: '4,000.00', discount: '', net: '4,000.00' }],
  totals: { net: '4,000.00', vat: '720.00', gross: '4,720.00', discount: '' },
  acceptance: null,
  pdf: false,
  ...over,
});

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

test('The customer accepts a quote from its link', { tag: '@portal.quote-accept.accept-from-link' }, async ({ page, step }) => {
  const sent: unknown[] = [];
  await page.route('**/v1/me', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }));
  await page.route('**/v1/quote-links/view', (route) => route.fulfill({ json: publicQuote() }));
  await page.route('**/v1/quote-links/accept', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: publicQuote({ state: 'accepted', acceptance: { name: 'Dana Levi', on: daysAgo(0), at: '2026-12-06T19:40:00.000Z', source: 'CUSTOMER' } }) });
  });
  await page.setViewportSize({ width: 390, height: 800 });

  await step('Open the quote link', async () => {
    await page.goto('/q#qa-token');
    await expect(page.getByText('Nour Studio')).toBeVisible();
    await expect(page.getByText('Not a tax document')).toHaveCount(0);
  });

  await step('Type a full name and press Accept quote', async () => {
    await page.getByLabel('Your name').fill('D');
    await page.getByRole('button', { name: 'Accept quote' }).click();
    await expect(page.getByText('Type your full name')).toBeVisible();
    await page.getByLabel('Your name').fill('Dana Levi');
    await page.getByRole('button', { name: 'Accept quote' }).click();
    await expect(page.getByTestId('quote-link-accepted')).toContainText('Accepted · Dana Levi');
    // the accepted time: the day and the 24-hour time, no am/pm
    await expect(page.getByTestId('quote-link-accepted')).toContainText(/6 December 2026, \d{2}:\d{2}/);
    await expect(page.getByTestId('quote-link-accepted')).not.toContainText(/[AP]M/);
    await expect(page.getByRole('button', { name: 'Accept quote' })).toHaveCount(0);
  });

  expect(sent).toEqual([{ token: 'qa-token', name: 'Dana Levi', seen: 'QT-0007' }]);
});

test('An expired quote says so and has no Accept button', { tag: '@portal.quote-accept.expired' }, async ({ page, step }) => {
  await page.route('**/v1/me', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }));
  await page.route('**/v1/quote-links/view', (route) => route.fulfill({ json: publicQuote({ state: 'expired', validUntil: daysAgo(3) }) }));

  await step('Open the link of the expired quote', async () => {
    await page.goto('/q#qa-token');
    await expect(page.getByTestId('quote-link-expired')).toContainText('This quote expired on');
    await expect(page.getByRole('button', { name: 'Accept quote' })).toHaveCount(0);
  });
});

test('The owner shares the link and marks the quote accepted', { tag: '@portal.quote-accept.owner-sees-accepted' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['quotes', 'quote_accept'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(4), lines: [{ description: 'Brand identity', unitPrice: '4000.00' }] }] },
  });
  let acceptance: Record<string, unknown> | null = null;
  await api.stub('**/accept-link', (route) => route.fulfill({ status: 201, json: { id: 'l1', url: 'https://app.example.test/q#qa-token', createdAt: new Date().toISOString(), openCount: 0, lastOpenedAt: null } }));
  await api.stub('**/acceptance', (route) => {
    acceptance = { name: 'Dana Levi', at: new Date().toISOString(), on: daysAgo(0), source: 'OWNER' };
    return route.fulfill({ status: 201, json: acceptance });
  });
  api.patchAnswer(`**/v1/issued-documents/${QUOTE}`, (body) => ({ ...body, acceptance }));

  await step('Open the quote and press Share link', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${QUOTE}`);
    await page.getByTestId('quote-share-link').click();
    await expect(page.getByText('https://app.example.test/q#qa-token')).toBeVisible();
    await expect(page.getByTestId('quote-share-whatsapp')).toBeVisible();
  });

  await step('Press Mark as accepted, type a name and save', async () => {
    await page.getByTestId('quote-mark-accepted').click();
    await page.getByLabel('Name').fill('Dana Levi');
    await page.getByTestId('quote-mark-save').click();
    await expect(page.getByTestId('quote-accepted-chip')).toHaveText('Confirmed');
    await expect(page.getByTestId('quote-accepted')).toContainText('Dana Levi');
    await expect(page.getByTestId('quote-accepted')).toContainText(/\d{2}:\d{2}/);
    await expect(page.getByTestId('quote-unmark')).toBeVisible();
  });
});

const ACCEPTED_AT = /\d{1,2} [A-Z][a-z]+ \d{4}, \d{2}:\d{2}$/;

test('The customer sees the day and 24-hour time of their acceptance', { tag: '@portal.quote-accept.accepted-time-customer' }, async ({ page, step }) => {
  const at = '2026-12-17T12:00:00.000Z';
  await page.route('**/v1/me', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }));
  await page.route('**/v1/quote-links/view', (route) => route.fulfill({ json: publicQuote() }));
  await page.route('**/v1/quote-links/accept', (route) => route.fulfill({ json: publicQuote({ state: 'accepted', acceptance: { name: 'Dana Levi', on: '2026-12-17', at, source: 'CUSTOMER' } }) }));
  await page.setViewportSize({ width: 390, height: 800 });

  await step('Open the quote link, type a full name and press Accept quote', async () => {
    await page.goto('/q#qa-token');
    await page.getByLabel('Your name').fill('Dana Levi');
    await page.getByRole('button', { name: 'Accept quote' }).click();
  });

  await step('Read the accepted line', async () => {
    const line = page.getByTestId('quote-link-accepted');
    await expect(line).toContainText('Accepted · Dana Levi');
    await expect(line).toHaveText(ACCEPTED_AT);
    await expect(line).not.toContainText(/\b(am|pm)\b/i);
  });
});

test('The owner sees the time of a customer acceptance, and only the day of one marked for an earlier day', { tag: '@portal.quote-accept.accepted-time-owner' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['quotes', 'quote_accept'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(6), lines: [{ description: 'Brand identity', unitPrice: '4000.00' }] }] },
  });
  let acceptance: Record<string, unknown> | null = null;
  await api.stub('**/acceptance', async (route) => {
    const sent = route.request().postDataJSON() as { name: string; acceptedOn: string };
    acceptance = { name: sent.name, at: new Date().toISOString(), on: sent.acceptedOn, source: 'OWNER' };
    return route.fulfill({ status: 201, json: acceptance });
  });
  api.patchAnswer(`**/v1/issued-documents/${QUOTE}`, (body) => ({ ...body, acceptance }));
  const earlier = daysAgo(3);

  await step('Open the quote, press Mark as accepted, pick an earlier day and save', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${QUOTE}`);
    await page.getByTestId('quote-mark-accepted').click();
    await page.getByLabel('Name').fill('Dana Levi');
    await page.locator('#hp-quote-mark-day').fill(earlier);
    await page.getByTestId('quote-mark-save').click();
    await expect(page.getByTestId('quote-accepted')).toContainText('Dana Levi');
  });

  await step('Read the Accepted line: the day only, no time', async () => {
    const line = page.getByTestId('quote-accepted');
    await expect(line).toContainText(String(Number(earlier.slice(8))));
    await expect(line).not.toContainText(/\d{2}:\d{2}/);
  });

  await step('Reopen the quote after the customer accepted it on the link: the day and 24-hour time', async () => {
    acceptance = { name: 'Dana Levi', at: '2026-12-17T12:00:00.000Z', on: '2026-12-17', source: 'CUSTOMER' };
    await page.reload();
    const line = page.getByTestId('quote-accepted');
    await expect(line).toContainText(/December 17, 2026, \d{2}:\d{2}/);
    await expect(page.getByTestId('quote-unmark')).toHaveCount(0);
  });
});
