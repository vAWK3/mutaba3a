import { test, expect } from '../../support/qa';
import { ClientBooksApi, RANA, STUDIO } from '../../support/clientBooksApi';
import { waitingBody, waitingItem } from '../../support/waitingStub';
import { arrived, DocumentRequestsStub, MAKHZAN_CODE, MAKHZAN_LINK, MAKHZAN_PLAN, type StubRequest } from '../../support/documentRequestsStub';

/** MUT-1850: the accountant's side of document requests, with a stand-in for Makhzan behind the in-memory API. */
type Page = import('@playwright/test').Page;

async function world(page: Page, seeded: StubRequest[] = []) {
  const requests = new DocumentRequestsStub(STUDIO, seeded);
  const api = new ClientBooksApi({ clients: [{ ...RANA, canWrite: true }], extend: requests.handle });
  await page.route('https://files.example.test/**', (route) => route.fulfill({ contentType: 'text/plain', body: 'qa file' }));
  return { api, requests };
}
const drawer = (page: Page) => page.getByRole('dialog');

test('Ask by email with a saved and a new document', { tag: '@portal.document-requests.ask-email' }, async ({ page, step }) => {
  const { api } = await world(page);
  await step("Open the client's Documents tab and press Request documents", async () => {
    await api.open(page, `/client-books/${STUDIO}?view=documents`);
    await page.getByTestId('request-ask').click();
  });
  await step('Tick a document, then type a saved one and a new one', async () => {
    await drawer(page).getByRole('checkbox', { name: "Owner's ID" }).check();
    await page.getByTestId('request-other').fill('lease');
    await page.getByTestId('request-other').press('Enter');
    await expect(drawer(page).getByRole('checkbox', { name: 'Lease' })).toBeChecked();
    await page.getByTestId('request-other').fill('Power of attorney');
    await page.getByTestId('request-other').press('Enter');
  });
  await step('Send', async () => {
    await page.getByTestId('request-send').click();
    await expect(drawer(page).getByTestId('requested-document')).toHaveCount(3);
    await expect(drawer(page).getByText('Requested')).toHaveCount(3);
  });
});

test('Ask by link and code', { tag: '@portal.document-requests.ask-link' }, async ({ page, step, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.route('https://wa.me/**', (route) => route.fulfill({ contentType: 'text/plain', body: 'WhatsApp' }));
  const { api } = await world(page);
  await step('Create a link and code', async () => {
    await api.open(page, `/client-books/${STUDIO}?view=documents&docRequest=new`);
    await drawer(page).getByRole('checkbox', { name: "Owner's ID" }).check();
    await drawer(page).getByRole('radio', { name: 'Link and code' }).click();
    await page.getByTestId('request-send').click();
    await expect(page.getByTestId('request-code')).toHaveText('482 913');
    expect(page.url()).not.toContain(MAKHZAN_CODE);
    expect(page.url()).not.toContain('qa-link');
  });
  await step('Copy the link and send it on WhatsApp', async () => {
    await drawer(page).getByRole('button', { name: 'Copy link' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MAKHZAN_LINK);
    const opened = context.waitForEvent('page');
    await drawer(page).getByRole('button', { name: 'Send on WhatsApp' }).click();
    const url = new URL((await opened).url());
    expect(url.pathname).toBe('/972521234567');
    expect(url.searchParams.get('text')).toContain(MAKHZAN_LINK);
    expect(url.searchParams.get('text')).not.toContain(MAKHZAN_CODE);
  });
});

test('Follow what arrived: send back, add all, replace', { tag: '@portal.document-requests.follow' }, async ({ page, step }) => {
  const request = arrived();
  const { api } = await world(page, [request]);
  const rows = () => drawer(page).getByTestId('requested-document');
  await step('Open the request', async () => {
    await api.open(page, `/client-books/${STUDIO}?view=documents`);
    await page.getByTestId('request-row').click();
    await expect(rows()).toHaveCount(4);
  });
  await step('Send the bank confirmation back with a reason', async () => {
    await rows().nth(3).getByRole('button', { name: 'Send back' }).click();
    await page.getByTestId('return-reason').fill('Not readable');
    await page.getByTestId('return-reason').press('Enter');
    await expect(rows().nth(3)).toContainText('Sent back');
  });
  await step('Add the one with an empty place', async () => {
    await rows().nth(0).getByRole('button', { name: 'Add to business papers' }).click();
    await expect(rows().nth(0)).toContainText('In business papers');
  });
  await step('Replace the taken one after the warning', async () => {
    await rows().nth(1).getByRole('button', { name: 'Add to business papers' }).click();
    await expect(page.getByTestId('replace-current')).toContainText('2025');
    await expect(page.getByTestId('replace-next')).toContainText('2026');
    await page.getByTestId('replace-confirm').click();
    await expect(rows().nth(1)).toContainText('In business papers');
  });
});

test('The desk counts requests and asks from the row', { tag: '@portal.document-requests.desk' }, async ({ page, step }) => {
  const { api } = await world(page, [{ ...arrived(), overdue: true }]);
  await step('Open Client books', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByTestId('desk-requests')).toContainText('Open: 1');
    await expect(page.getByTestId('desk-requests')).toContainText('Late: 1');
  });
  await step('Press Request documents on the row', async () => {
    await page.getByRole('link', { name: /^Request documents from/ }).click();
    await expect(page.getByRole('dialog', { name: 'Request documents' })).toBeVisible();
  });
});

test('The monthly limit: what is left, refused while sending, a bigger plan, sent', { tag: '@portal.document-requests.monthly-limit' }, async ({ page, step, context }) => {
  await context.route('https://makhzan.example.test/**', (route) => route.fulfill({ contentType: 'text/plain', body: 'Makhzan' }));
  const { api, requests } = await world(page);
  requests.month = { used: 19, limit: 20, mayChange: true };
  await step('Open Request documents with one request left and fill it in', async () => {
    await api.open(page, `/client-books/${STUDIO}?view=documents&docRequest=new`);
    await expect(page.getByTestId('request-month-left')).toHaveText('Requests left this month: 1');
    await drawer(page).getByRole('checkbox', { name: "Owner's ID" }).check();
  });
  await step('A colleague uses the last one; press Send', async () => {
    requests.month!.used = 20;
    await page.getByTestId('request-send').click();
    await expect(page.getByTestId('request-month-refused')).toContainText('Request not sent');
    await expect(page.getByTestId('request-month-refused')).toContainText('Next month starts');
    await expect(drawer(page).getByRole('checkbox', { name: "Owner's ID" })).toBeChecked();
  });
  await step('Open the plan page in a new tab, buy, come back and send', async () => {
    const opened = context.waitForEvent('page');
    await page.getByTestId('request-bigger-plan').click();
    const plan = await opened;
    expect(plan.url()).toBe(MAKHZAN_PLAN);
    requests.month!.limit = 40;
    await plan.close();
    await page.bringToFront();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await expect(page.getByTestId('request-month-left')).toHaveText('Requests left this month: 20');
    await page.getByTestId('request-send').click();
    await expect(drawer(page).getByTestId('requested-document')).toHaveCount(1);
  });
});

test('Used up: the day, and no way to buy for somebody who is not the owner', { tag: '@portal.document-requests.monthly-limit-colleague' }, async ({ page, step }) => {
  const { api, requests } = await world(page, [arrived()]);
  requests.month = { used: 20, limit: 20, mayChange: false };
  await step('Press Request documents', async () => {
    await api.open(page, `/client-books/${STUDIO}?view=documents&docRequest=new`);
    await expect(page.getByTestId('request-month-used-up')).toContainText('Next month starts');
    await expect(page.getByTestId('request-bigger-plan')).toHaveCount(0);
    await expect(page.getByTestId('request-send')).toHaveCount(0);
  });
  await step('Close it and open an earlier request', async () => {
    await page.keyboard.press('Escape');
    await page.getByTestId('request-row').click();
    await expect(drawer(page).getByTestId('requested-document')).toHaveCount(4);
  });
});

/** MUT-2694. */
test('Waiting for you names the client whose documents arrived and opens the request', { tag: '@portal.document-requests.waiting' }, async ({ page, step }) => {
  const request = arrived();
  const requests = new DocumentRequestsStub(STUDIO, [request]);
  const row = waitingItem('document_request', request.id, { action: 'CHECK', opens: { kind: 'DOCUMENT_REQUEST', id: request.id, params: { reason: 'TO_REVIEW' } }, client: { profileId: STUDIO, name: 'Studio' }, count: 4, at: '2026-12-24T10:00:00.000Z' });
  const waiting = { status: 200, contentType: 'application/json', body: JSON.stringify(waitingBody([{ source: 'document_request', filter: 'DOCUMENTS', items: [row] }])) };
  const api = new ClientBooksApi({ features: ['portal_nav'], clients: [{ ...RANA, canWrite: true }], extend: (method, path, url, body) => (method === 'GET' && path === '/v1/clients/waiting' ? waiting : requests.handle(method, path, url, body)) });
  const link = page.getByRole('link', { name: /Studio/ }).filter({ hasText: 'Received: 4' });
  await step('Open Waiting for you: the client and how many arrived', async () => {
    await api.open(page, '/client-books/waiting');
    await expect(link).toBeVisible();
    await expect(link).not.toContainText('Lease');
  });
  await step('Press the row: the request opens on the client’s page', async () => {
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}\\?view=documents&docRequest=${request.id}`));
    await expect(drawer(page).getByTestId('requested-document')).toHaveCount(4);
  });
});
