import type { Page, Route } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { ClientBooksApi, RANA, STUDIO } from '../../support/clientBooksApi';

/**
 * MUT-1952 part 2 (option A, ADR-560): what a refused issue offers. A held allocation number (the owner cancels, asks the
 * accountant, enters a number by hand; issue without a number only after the accountant approved), Ask for help to
 * support and to the accountant, and the held issues on the accountant's desk. The fake API plays the server; the rules are
 * the server's own tests'. Written with the build, not run yet (sprint, Basel 2026-12-14).
 */
const C1 = customer(0).id;
const ENTRY = 'e0000000-0000-4000-8000-000000000043';
const HELD_KEY = 'held-key-1111-2222';
const AUTHORITY_TEXT = 'החשבונית הוחזקה';
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const toIssue = `/p/${OFFICE_A}/documents/to-issue`;
const drawerOf = (page: Page) => page.getByRole('dialog', { name: 'Issue a document' });

const world = (issueRefusal: { status: number; code: string; details?: Record<string, unknown> }, extra: Record<string, unknown> = {}) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Northwind Labs'],
    documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '250.00', currency: 'ILS', date: daysAgo(1) }],
    issueRefusal,
    ...extra,
  });

const held = { status: 409, code: 'CONFLICT', details: { reason: 'ALLOCATION_HELD', heldKey: HELD_KEY, choices: ['CANCEL'], accountantChoices: ['CANCEL', 'CONTINUE', 'FURTHER_OBJECTION'], authorityMessage: AUTHORITY_TEXT } };

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function openDrawerAndRefuse(page: Page, api: FakeApi) {
  await api.open(page, toIssue);
  await page.getByTestId(`due-issue-${ENTRY}`).click();
  const drawer = drawerOf(page);
  await expect(drawer).toBeVisible();
  await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  await expect(drawer.getByTestId('issue-refusal')).toBeVisible();
  return drawer;
}

/** `/v1/me` names the accountant conversations (ACCOUNTANT_THREADS): the page is read again after. */
async function withAccountantThreads(page: Page) {
  await page.route('**/v1/me', async (route) => {
    const response = await route.fetch();
    const me = (await response.json()) as { user: { features: string[] } };
    me.user.features = [...me.user.features, 'accountant_threads'];
    await route.fulfill({ response, json: me });
  });
  await page.reload();
}

test('a held number offers Cancel and a number by hand, never Issue without a number, and the original error is collapsed', { tag: '@portal.issuing.refusal-held-choices' }, async ({ page, step }) => {
  // A held number only comes back on an invoice that asks for one: above the threshold, the Tax Authority on.
  const api = world(held, { taxAuthority: { plan: 'solo', connected: true }, documentsDue: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0043' }, customerId: C1, amount: '12000.00', currency: 'ILS', date: daysAgo(1) }] });
  const decisions: unknown[] = [];
  let drawer = drawerOf(page);

  await step('Open To issue, choose Issue on the owed and issue it: the Tax Authority holds the number', async () => {
    await api.open(page, toIssue);
    await page.route('**/v1/issuing/allocation-holds', (route) => json(route, { holds: [] }));
    await page.route('**/v1/issuing/allocation-decisions', async (route) => {
      decisions.push(route.request().postDataJSON());
      await route.fulfill({ status: 204 });
    });
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    drawer = drawerOf(page);
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByTestId('issue-refusal')).toContainText('The Tax Authority put the allocation number on hold. Nothing was issued.');
  });

  await step('Read the choices and open the original error', async () => {
    await expect(drawer.getByRole('button', { name: 'Cancel the invoice' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Enter a number by hand' })).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Issue without a number' })).toHaveCount(0);
    await expect(drawer.getByTestId('issue-original-text')).toBeHidden();
    await drawer.getByText('Show original error').click();
    await expect(drawer.getByTestId('issue-original-text')).toContainText(AUTHORITY_TEXT);
  });

  await step('Choose Enter a number by hand: the number field shows', async () => {
    await drawer.getByRole('button', { name: 'Enter a number by hand' }).click();
    await expect(drawer.getByTestId('issue-allocation')).toBeVisible();
  });

  await step('Choose Cancel the invoice and confirm it', async () => {
    await drawer.getByRole('button', { name: 'Cancel the invoice' }).click();
    await expect(drawer.getByTestId('issue-refusal-confirm')).toContainText('Cancel the invoice?');
    await drawer.getByTestId('issue-action-cancel_invoice-confirm').click();
    await expect.poll(() => decisions).toEqual([{ heldKey: HELD_KEY, choice: 'CANCEL' }]);
  });
});

test('after the accountant approves, one tap and one confirm send the issue again without a number', { tag: '@portal.issuing.refusal-held-approved' }, async ({ page, step }) => {
  const api = world(held);
  const approved = { heldKey: HELD_KEY, docType: 'TAX_INVOICE', documentDate: daysAgo(0), currency: 'ILS', grossMinor: '29500', customerName: 'Northwind Labs', authorityMessage: AUTHORITY_TEXT, status: 'CONTINUE_APPROVED', decidedVia: 'ACCOUNTANT', decidedAt: new Date().toISOString(), createdAt: new Date().toISOString() };
  const drawer = drawerOf(page);

  await step('Open To issue and issue the owed: held', async () => {
    await api.open(page, toIssue);
    await page.route('**/v1/issuing/allocation-holds', (route) => json(route, { holds: [approved] }));
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
  });

  await step('The line says the accountant approved; Issue without a number asks once', async () => {
    await expect(drawer.getByText('Your accountant approved issuing the held invoice without a number.')).toBeVisible();
    await drawer.getByRole('button', { name: 'Issue without a number' }).click();
    await expect(drawer.getByTestId('issue-refusal-confirm')).toContainText('Issue without a number?');
  });

  await step('Confirm: the issue is sent again with the held key', async () => {
    await drawer.getByTestId('issue-action-issue_without-confirm').click();
    await expect.poll(() => api.log.filter((l) => l.method === 'POST' && l.path === '/v1/issued-documents').map((l) => (l.body as { withoutAllocation?: unknown }).withoutAllocation)).toContainEqual({ heldKey: HELD_KEY });
  });
});

test('Ask for help on a refusal with no accountant opens a support ticket with the code and the reference, only on the tap', { tag: '@portal.issuing.ask-help-support' }, async ({ page, step }) => {
  const api = world({ status: 502, code: 'TAX_AUTHORITY_UNAVAILABLE' }, { support: { threads: [] } });
  let drawer = drawerOf(page);

  await step('Issue the owed while the Tax Authority is down', async () => {
    drawer = await openDrawerAndRefuse(page, api);
    await expect(drawer.getByTestId('issue-refusal')).toContainText("The Tax Authority isn't answering. Nothing was issued.");
    await expect(drawer.getByTestId('issue-reference')).toContainText('req-qa-1952');
  });

  await step('Choose Ask for help: the text is the person’s own, and nothing is sent yet', async () => {
    await drawer.getByRole('button', { name: 'Ask for help' }).click();
    await expect(drawer.getByTestId('issue-help-to-support')).toContainText('To MTB3A support');
    await expect(drawer.getByTestId('issue-help-text')).toHaveValue(/Code: TAX_AUTHORITY_UNAVAILABLE[\s\S]*Reference: req-qa-1952/);
    expect(api.log.filter((l) => l.method === 'POST' && l.path === '/v1/support/threads')).toHaveLength(0);
  });

  await step('Choose Send: one support ticket with the error code and the request id', async () => {
    await drawer.getByTestId('issue-help-send').click();
    await expect(drawer.getByTestId('issue-help-sent')).toBeVisible();
    const sent = api.log.filter((l) => l.method === 'POST' && l.path === '/v1/support/threads');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ category: 'tax_authority', context: { errorCode: 'TAX_AUTHORITY_UNAVAILABLE', requestId: 'req-qa-1952' } });
  });
});

test('Ask the accountant on a held number sends a help message with the code and the request id to the conversation', { tag: '@portal.issuing.ask-help-accountant' }, async ({ page, step }) => {
  const api = world(held, { support: { threads: [] } });
  const posts: { path: string; body: unknown }[] = [];
  let drawer = drawerOf(page);

  await step('Open the drawer, with the accountant conversations on, and issue: held', async () => {
    await api.open(page, toIssue);
    await withAccountantThreads(page);
    await page.route('**/v1/issuing/allocation-holds', (route) => json(route, { holds: [] }));
    await page.route('**/v1/threads**', async (route) => {
      const request = route.request();
      if (request.method() === 'GET') return json(route, { threads: [], nextCursor: null, startable: [{ grantId: 'g-1', accountantName: 'Sami Khoury' }] });
      posts.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
      return json(route, request.url().endsWith('/messages') ? { message: {}, deferredUntil: null } : { id: 't-1', messages: [] });
    });
    await page.getByTestId(`due-issue-${ENTRY}`).click();
    drawer = drawerOf(page);
    await drawer.getByTestId('issue-submit').and(page.locator(':not([aria-disabled="true"])')).click();
    await expect(drawer.getByRole('button', { name: 'Ask the accountant' })).toBeVisible();
  });

  await step('Choose Ask the accountant: the message is editable and nothing is sent yet', async () => {
    await drawer.getByRole('button', { name: 'Ask the accountant' }).click();
    await expect(drawer.getByTestId('issue-help-to-accountant')).toContainText('To your accountant');
    await expect(drawer.getByTestId('issue-help-text')).toHaveValue(/Code: ALLOCATION_HELD/);
    expect(posts).toHaveLength(0);
  });

  await step('Choose Send: the conversation is started and the message carries the help request', async () => {
    await drawer.getByTestId('issue-help-send').click();
    await expect(drawer.getByTestId('issue-help-sent')).toBeVisible();
    expect(posts.map((p) => p.path)).toEqual(['/v1/threads', '/v1/threads/t-1/messages']);
    expect(posts[1]!.body).toMatchObject({ help: { code: 'ALLOCATION_HELD', requestId: 'req-qa-1952' } });
  });
});

test("the accountant's desk lists a client's held issues and sends the choice after one confirm", { tag: '@portal.issuing.held-desk' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [{ ...RANA, canWrite: true }] });
  const decisions: unknown[] = [];
  const hold = { heldKey: HELD_KEY, docType: 'TAX_INVOICE', documentDate: daysAgo(0), currency: 'ILS', grossMinor: '472000', customerName: 'Al-Nada Ltd', authorityMessage: AUTHORITY_TEXT, status: 'HELD', decidedVia: null, decidedAt: null, createdAt: new Date().toISOString() };

  await step("Open the client's book: the held invoice shows with three choices", async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await page.route(`**/v1/clients/${STUDIO}/allocation-holds`, (route) => json(route, { holds: [hold], canWrite: true }));
    await page.route(`**/v1/clients/${STUDIO}/allocation-holds/${HELD_KEY}/decision`, async (route) => {
      decisions.push(route.request().postDataJSON());
      await json(route, { ...hold, status: 'REVIEW_REQUESTED', decidedVia: 'ACCOUNTANT' });
    });
    await page.reload();
    const panel = page.getByTestId('client-holds');
    await expect(panel).toContainText('Al-Nada Ltd');
    for (const name of ['Issue without a number', 'Ask for a review', 'Cancel the invoice']) await expect(panel.getByRole('button', { name })).toBeEnabled();
  });

  await step('Choose Ask for a review and confirm it', async () => {
    const panel = page.getByTestId('client-holds');
    await panel.getByRole('button', { name: 'Ask for a review' }).click();
    await expect(panel.getByTestId('client-hold-confirm')).toContainText('Ask for a review?');
    await panel.getByTestId('client-hold-FURTHER_OBJECTION-confirm').click();
    await expect.poll(() => decisions).toEqual([{ choice: 'FURTHER_OBJECTION' }]);
  });
});
