import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid } from '../../support/portalApi';
import { QuotesStub } from '../../support/quotesStub';
import { waitingBody, waitingItem } from '../../support/waitingStub';

/** MUT-2545 (ADR-764, portal_nav on): the Quotes page, a quote's rounds, a quote kept unsent, and changes asked from the link. Written with the build, not run yet. */
const PAGE = `/p/${OFFICE_A}/quotes`;
const C1 = customer(0).id;
const QUOTE = uid(0xd0, 500);
const FIRST = 'eeee0000-0000-4000-8000-000000000001';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const item = (id: string, customerName: string, state: string, over: Record<string, unknown> = {}) => ({ id, displayNumber: 'QT-0007', state, expired: false, customerId: C1, customerName, title: 'Brand identity', currency: 'ILS', amount: '4000.00', date: daysAgo(4), validUntil: '2027-01-09', round: 1, ...over });
const world = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['quotes', 'quote_accept', 'portal_nav', 'business_terms'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(4), lines: [{ description: 'Brand identity', unitPrice: '4000.00' }] }] },
  });

test('Quotes lists every state with its count, and filters', { tag: '@portal.quotes-place.list' }, async ({ page, step }) => {
  const api = world();
  const stub = new QuotesStub();
  stub.items = [item(QUOTE, 'Al-Nour Development', 'changes_asked', { round: 2 }), item(uid(0xd0, 501), 'Horizon', 'with_customer'), item(uid(0xd0, 502), 'Cedar', 'confirmed'), item(uid(0xd0, 503), 'Olive', 'closed', { expired: true })];
  await stub.install(api);
  await step('Open Quotes', async () => {
    await api.open(page, PAGE);
    await expect(page.getByTestId('quote-row')).toHaveCount(4);
    await expect(page.getByTestId('quote-row').first()).toContainText('Round 2');
    await expect(page.getByTestId('quote-row').first()).toContainText('Changes asked');
    await attachScreenshot(page, 'portal-quotes-list');
  });
  await step('Choose Confirmed', async () => {
    await page.getByRole('tab', { name: /^Confirmed/ }).click();
    await expect(page.getByTestId('quote-row')).toHaveCount(1);
    await expect(page.getByTestId('quote-row')).toContainText('Cedar');
  });
  await step('Search a name in All', async () => {
    await page.getByRole('tab', { name: /^All/ }).click();
    await page.getByPlaceholder('Search quotes').fill('Horizon');
    await expect(page.getByTestId('quote-row')).toHaveCount(1);
  });
  await step('No quotes, in Arabic at 375 px', async () => {
    stub.items = [];
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, PAGE, 'ar');
    await expect(page.getByText('لا توجد عروض أسعار بعد.')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Quotes, Arabic, 375');
  });
});

test('A quote is kept without sending it and opens as it was left', { tag: '@portal.quotes-place.draft' }, async ({ page, step }) => {
  const api = world();
  const stub = new QuotesStub();
  await stub.install(api);
  await step('Press New quote, write a line and press Save draft', async () => {
    await api.open(page, PAGE);
    await page.getByTestId('quotes-new').click();
    await page.getByLabel('Description').fill('Logo');
    await page.getByTestId('quote-draft-save').click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    expect(stub.saved).toHaveLength(1);
  });
  await step('Open it from Drafts', async () => {
    await page.getByRole('tab', { name: /^Drafts/ }).click();
    await page.getByTestId('quote-row').getByRole('button').click();
    await expect(page.getByLabel('Description')).toHaveValue('Logo');
  });
  await step('Press Delete', async () => {
    await page.getByTestId('quote-draft-delete').click();
    await expect(page.getByTestId('quote-row')).toHaveCount(0);
  });
});

/** A quote its customer answered has been sent. */
const sentTo = (body: Record<string, unknown>) => ({ ...(body.delivery as Record<string, unknown>), state: 'SENT', at: new Date().toISOString(), channel: 'EMAIL', to: 'office@al-nour.example', sendCount: 1 });

test('A quote shows its rounds, and the next one starts from the last', { tag: '@portal.quotes-place.rounds' }, async ({ page, step }) => {
  const api = world();
  const stub = new QuotesStub();
  const round = (id: string, n: number, over: Record<string, unknown> = {}) => ({ id, displayNumber: `QT-000${n + 5}`, round: n, date: daysAgo(10 - n), sentAt: new Date().toISOString(), currency: 'ILS', amount: '4000.00', difference: null, added: [], removed: [], requests: [], acceptance: null, ...over });
  stub.rounds = [round(QUOTE, 2, { difference: '-500.00', removed: ['Booking'], requests: [{ note: 'Lower the price', at: new Date().toISOString() }] }), round(FIRST, 1, { amount: '4500.00' })];
  await stub.install(api);
  api.patchAnswer(`**/v1/issued-documents/${QUOTE}`, (body) => ({ ...body, delivery: sentTo(body), quoteRound: { round: 2, rounds: 2, latestId: QUOTE, replacedById: null } }));
  await step('Open the quote: the rounds, newest first, with what changed and what was asked', async () => {
    await api.open(page, `/p/${OFFICE_A}/documents/issued/${QUOTE}`);
    await expect(page.getByTestId('quote-round')).toHaveCount(2);
    await expect(page.getByTestId('quote-round').first()).toContainText('500.00');
    await expect(page.getByTestId('quote-round').first()).toContainText('Lower the price');
    await attachScreenshot(page, 'portal-quote-rounds');
  });
  await step('Press Send a new round: the lines are there and the customer stays', async () => {
    await page.getByRole('button', { name: 'Send a new round' }).click();
    await expect(page.getByTestId('issue-quote-round')).toContainText('Round 3');
    await expect(page.getByLabel('Description')).toHaveValue('Brand identity');
  });
  await step('Issue it: it is sent as the round after this one', async () => {
    const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/v1/issued-documents'));
    await page.getByTestId('issue-submit').click();
    expect((await sent).postDataJSON()).toMatchObject({ docType: 'QUOTE', replacesQuoteId: QUOTE });
  });
});

test('The customer asks for changes from the link', { tag: '@portal.quotes-place.ask-changes' }, async ({ page, step }) => {
  const quote = (over: Record<string, unknown> = {}) => ({
    state: 'open', language: 'en', business: { name: 'Nour Studio', logo: null }, number: 'QT-0007', round: 2, replaces: 'QT-0006', asked: null, canAskChanges: true, date: daysAgo(4), validUntil: '2027-01-09', customer: { name: 'Al-Nour Development' }, currency: 'ILS',
    lines: [{ description: 'Brand identity', quantity: '1', unitPrice: '4,000.00', discount: '', net: '4,000.00' }], totals: { net: '4,000.00', vat: '720.00', gross: '4,720.00', discount: '' }, acceptance: null, pdf: false, ...over,
  });
  await page.route('**/v1/me', (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED' } } }));
  await page.route('**/v1/quote-links/view', (route) => route.fulfill({ json: quote() }));
  await page.route('**/v1/quote-links/request-changes', (route) => route.fulfill({ json: quote({ asked: { note: (route.request().postDataJSON() as { note: string }).note, at: new Date().toISOString() } }) }));
  await page.setViewportSize({ width: 390, height: 800 });
  await step('Open the link: it says which quote it replaces', async () => {
    await page.goto('/q#qa-token');
    await expect(page.getByTestId('quote-link-replaces')).toContainText('QT-0006');
  });
  await step('Press Ask for changes, write a note and send it', async () => {
    await page.getByTestId('quote-link-ask').click();
    await page.getByLabel('What should change?').fill('Without hosting');
    await page.getByTestId('quote-link-changes-send').click();
    await expect(page.getByTestId('quote-link-asked')).toContainText('Without hosting');
    await expect(page.getByRole('button', { name: 'Accept quote' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Quote link, 390');
  });
});

test('A customer’s request for changes waits for the owner, and leads to the next round', { tag: '@portal.quotes-place.asked-waits' }, async ({ page, step }) => {
  const api = world();
  const stub = new QuotesStub();
  const asked = new Date().toISOString();
  stub.rounds = [{ id: QUOTE, displayNumber: 'QT-0007', round: 1, date: daysAgo(4), sentAt: asked, currency: 'ILS', amount: '4000.00', difference: null, added: [], removed: [], requests: [{ note: 'Without hosting', at: asked }], acceptance: null }];
  await stub.install(api);
  api.patchAnswer(`**/v1/issued-documents/${QUOTE}`, (body) => ({ ...body, delivery: sentTo(body), quoteRound: { round: 1, rounds: 1, latestId: QUOTE, replacedById: null } }));
  await api.stub('**/v1/waiting', (route) =>
    route.fulfill({ json: waitingBody([{ source: 'quote_changes_asked', filter: 'DOCUMENTS', items: [waitingItem('quote_changes_asked', QUOTE, { action: 'ANSWER', opens: { kind: 'DOCUMENT', id: QUOTE }, party: 'Al-Nour Development', number: 'QT-0007', amountMinor: '400000', currency: 'ILS', at: asked, note: 'Without hosting' })] }]) }));
  const group = page.getByRole('region', { name: /Quotes with changes asked/ });
  await step('Open Waiting for you: the quote, who asked and what they wrote', async () => {
    await api.open(page, `/p/${OFFICE_A}/waiting`);
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 1' })).toBeVisible();
    await expect(group.getByRole('listitem')).toHaveCount(1);
    for (const text of ['Al-Nour Development', 'QT-0007', 'Without hosting', 'Answer']) await expect(group).toContainText(text);
    await attachScreenshot(page, 'portal-quote-asked-waits');
  });
  await step('Press it: the quote, with the request in its round', async () => {
    await group.getByRole('listitem').getByRole('button').or(group.getByRole('listitem').getByRole('link')).first().click();
    await expect(page).toHaveURL(new RegExp(`/documents/issued/${QUOTE}`));
    await expect(page.getByTestId('quote-round')).toContainText('Without hosting');
  });
  await step('Press Send a new round', async () => {
    await page.getByRole('button', { name: 'Send a new round' }).click();
    await expect(page.getByTestId('issue-quote-round')).toContainText('Round 2');
  });
  await step('In Arabic at 375 px the group fits', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, `/p/${OFFICE_A}/waiting`, 'ar');
    await expect(page.getByRole('region', { name: /عروض أسعار مطلوب تعديلها/ })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Changes asked, Arabic, 375');
  });
});
