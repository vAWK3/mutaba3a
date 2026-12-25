import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A } from '../../support/portal';
import { CAFE, CARD_PROFILE, ClientBooksApi, STUDIO, type StubClient, type StubVat } from '../../support/clientBooksApi';
import { MessagesStub } from '../../support/messagesStub';
import { ConversationsStub } from '../../support/conversationsStub';
import { waitingBody, waitingItem } from '../../support/waitingStub';

/** MUT-2543 (portal_nav on): an accountant's round over their clients, on the in-memory API. */
const KEY = '2026-B5';
const PHONE = { width: 375, height: 812 };
const client = (profileId: string, name: string): StubClient => ({ profileId, name, ownerName: `${name} Owner`, status: 'active', entriesThisMonth: 4, lastActivityAt: new Date().toISOString(), ownerEmail: 'owner@client.example' });
const CLIENTS = [client(CAFE, 'Cafe'), client(CARD_PROFILE, 'Bakery'), client(STUDIO, 'Studio')];
const vat = (state: 'OPEN' | 'CLIENT_DONE'): StubVat => ({
  chosenKind: null,
  period: { periodKey: KEY, kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due: '2099-11-15', state, note: null, announcedAt: new Date().toISOString(), doneAt: null },
});
const world = (over: ConstructorParameters<typeof ClientBooksApi>[0] = {}) =>
  new ClientBooksApi({ features: ['portal_nav'], clients: CLIENTS, vat: { [CAFE]: vat('CLIENT_DONE'), [CARD_PROFILE]: vat('OPEN'), [STUDIO]: vat('CLIENT_DONE') }, ...over });
type Page = import('@playwright/test').Page;
const table = (page: Page) => page.getByRole('table', { name: 'Client books' });
const ready = (page: Page) => page.getByRole('group', { name: 'Status' }).getByRole('button', { name: /Ready/ });
const strip = (page: Page) => page.getByTestId('client-period-strip');

test("one press confirms a client in their book and opens the next", { tag: '@portal.client-books.round' }, async ({ page, step }) => {
  const api = world();
  await step('Open the desk and choose Ready', async () => {
    await api.open(page, '/client-books');
    await ready(page).click();
    await expect(table(page).getByRole('link', { name: /^Open / })).toHaveCount(2);
  });
  await step('Open the first client', async () => {
    await table(page).getByRole('link', { name: 'Open Cafe' }).click();
    await expect(strip(page)).toContainText('Sep – Oct 2026');
    await expect(strip(page)).toContainText('Ready');
    await expect(page.getByRole('button', { name: 'Contact' })).toBeVisible();
    await attachScreenshot(page, 'client-book-vat-period');
  });
  await step('Press Confirm and next client', async () => {
    await strip(page).getByRole('button', { name: 'Confirm and next client' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Studio');
    expect(api.calls('POST', `/v1/clients/${CAFE}/vat-periods/${KEY}/review`)[0]?.body).toEqual({ decision: 'CONFIRMED' });
  });
  await step('Press Confirm on the last one', async () => {
    await strip(page).getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(strip(page)).toContainText('Filed');
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}`));
  });
  await step('Ask for missing receipts, in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = world();
    await arabic.open(page, `/client-books/${CARD_PROFILE}`, 'ar');
    await expectNoHorizontalOverflow(page, 'Client book with its VAT period, Arabic, 375');
    await strip(page).getByRole('button', { name: 'طلب ما ينقص' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'اطلب الإيصالات الناقصة' }).click();
    await expect.poll(() => arabic.calls('POST', `/v1/clients/${CARD_PROFILE}/vat-periods/${KEY}/review`).length).toBe(1);
  });
});

test('the desk keeps its place', { tag: '@portal.client-books.keeps-place' }, async ({ page, step }) => {
  await step('Choose Ready, open a client and go back', async () => {
    await world().open(page, '/client-books');
    await ready(page).click();
    await table(page).getByRole('link', { name: 'Open Studio' }).click();
    await page.getByRole('link', { name: 'Clients, as you left them' }).click();
    await expect(ready(page)).toHaveAttribute('aria-pressed', 'true');
  });
  await step('Open and close Contact, then reload', async () => {
    await table(page).getByRole('button', { name: /Contact Cafe/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(ready(page)).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(ready(page)).toHaveAttribute('aria-pressed', 'true');
  });
  await step('Open Clients from the sidebar', async () => {
    await table(page).getByRole('link', { name: 'Open Cafe' }).click();
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Clients' }).click();
    await expect(ready(page)).toHaveAttribute('aria-pressed', 'true');
  });
});

test('a row has its setup, its held invoices and the same actions on a narrow screen', { tag: '@portal.client-books.row-actions' }, async ({ page, step }) => {
  const held = waitingBody([{ source: 'allocation_hold', filter: 'DOCUMENTS', items: [waitingItem('allocation_hold', 'h1', { action: 'DECIDE', opens: { kind: 'ALLOCATION_HOLD', id: 'h1' }, client: { profileId: STUDIO, name: 'Studio' } })] }]);
  const api = world({
    customers: [{ userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', profileId: CAFE, name: 'Cafe', email: 'cafe@client.example', displayName: 'Samer Haddad', state: 'awaiting_claim', paid: true }],
    extend: (method, path) => (method === 'GET' && path === '/v1/clients/waiting' ? { status: 200, contentType: 'application/json', body: JSON.stringify(held) } : null),
  });
  await step('Open the desk', async () => {
    await api.open(page, '/client-books');
    await expect(table(page).getByRole('row').filter({ hasText: 'Studio' })).toContainText('Held invoices: 1');
  });
  await step('Press Resend link on the client', async () => {
    await page.getByRole('button', { name: 'Resend link: Cafe' }).click();
    for (const name of ['Resend link', 'New code', 'Change email']) await expect(page.getByRole('dialog').getByRole('button', { name })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  });
  await step('Open the desk at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('button', { name: 'Resend link: Cafe' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Download the Excel report/ })).toHaveCount(3);
    await expect(page.getByText('Held invoices: 1')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Client books with every action, 375');
    await attachScreenshot(page, 'client-books-narrow-actions');
  });
});

test('a new conversation starts from Conversations', { tag: '@portal.client-books.new-conversation' }, async ({ page, step }) => {
  const conversations = new ConversationsStub({ [OFFICE_A]: 'Sami Khoury' });
  const api = world({ features: ['portal_nav', 'accountant_messages', 'accountant_threads'], conversations, messages: new MessagesStub() });
  await step('Open Conversations and press New message', async () => {
    await api.open(page, '/client-books?view=messages&tab=conversations');
    await page.getByRole('button', { name: 'New message' }).click();
    await expect(page.getByRole('dialog', { name: 'New message' }).getByRole('button', { name: /Bakery/ })).toBeVisible();
  });
  await step('Search a client and choose them', async () => {
    await page.getByRole('textbox', { name: 'Search clients' }).fill('stu');
    await page.getByRole('dialog').getByRole('button', { name: /Studio/ }).click();
    await expect(page).toHaveURL(new RegExp(`talk=${STUDIO}`));
  });
});
