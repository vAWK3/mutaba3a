import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { RequestsStub } from '../../support/requestsStub';
import { PROFILE as VAT_PROFILE, VatAtRiskApi } from '../../support/vatAtRiskApi';
import { REVIEW, ReviewApi } from '../../support/reviewApi';
import { FakeApi, category, currencyBlock, expense, libraryReceipt, payment, todayInJerusalem, type FakeApiSeed } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Home (MUT-657, "Two lanes"): the bare /p/:id, where every signed-in visit and profile switch lands. Receipts &
 * to-dos (an Add lane beside a Waiting lane, no totals) and In & out (this month, per currency) behind a switch. Every
 * /v1 call is answered by the in-memory API in qa/support/portalApi.ts.
 */

const HOME = `/p/${OFFICE_A}`;
const THIS_MONTH = todayInJerusalem().slice(0, 7);
const C1 = customer(0).id;
const C2 = customer(1).id;
const C3 = customer(2).id;
const food = category(1, 'Food');
const rent = category(2, 'Rent');

function world(seed: Partial<FakeApiSeed> = {}) {
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 3,
    categories: [food, rent],
    receipts: [libraryReceipt(1, { filename: 'shufersal.pdf', mimeType: 'application/pdf' }), libraryReceipt(2, { filename: 'cab.pdf', mimeType: 'application/pdf' })],
    summary: [
      currencyBlock('ILS', {
        outstanding: '4500.00',
        overdue: '2400.00',
        customers: [
          { customerId: C1, outstanding: '1200.00', overdue: '1200.00', status: 'OVERDUE', daysOverdue: 5 },
          { customerId: C2, outstanding: '1200.00', overdue: '1200.00', status: 'OVERDUE', daysOverdue: 12 },
          { customerId: C3, outstanding: '2100.00', overdue: '0.00', status: 'OUTSTANDING' },
        ],
      }),
      currencyBlock('USD', { outstanding: '950.00', overdue: '0.00', customers: [{ customerId: C3, outstanding: '950.00', overdue: '0.00', status: 'OUTSTANDING' }] }),
    ],
    ...seed,
  });
}

const addLane = (page: Page) => page.getByRole('region', { name: 'Add' });
const toReview = (page: Page) => page.getByRole('region', { name: 'To review' });
const overdue = (page: Page) => page.getByRole('region', { name: 'Customers overdue' });

test('signed in, the portal opens on home: an Add lane beside what is waiting, and no totals', { tag: '@portal.home.waiting' }, async ({ page, step }) => {
  const api = world();
  const nav = page.getByRole('navigation', { name: 'Sections' });

  await step('Sign in and open the portal at /', async () => {
    await api.open(page, '/');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
    await expect(nav.getByRole('link')).toHaveText(['Home', 'Income', 'Expenses', 'Customers']);
    await expect(nav.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  await step('The Add lane: drop zone, Choose file and Add income', async () => {
    await expect(addLane(page).getByText('Drop documents here')).toBeVisible();
    await expect(addLane(page).getByRole('button', { name: 'Choose file' })).toBeVisible();
    await expect(addLane(page).getByRole('button', { name: 'Add income' })).toBeVisible();
    // A desktop has a fine pointer: no camera button
    await expect(addLane(page).getByRole('button', { name: 'Take a photo' })).toBeHidden();
  });

  await step('At a phone’s width the drop zone gives way to the buttons', async () => {
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(addLane(page).getByText('Drop documents here')).toBeHidden();
    await expect(addLane(page).getByRole('button', { name: 'Choose file' })).toBeVisible();
    if (desktop) await page.setViewportSize(desktop);
    await expect(addLane(page).getByText('Drop documents here')).toBeVisible();
  });

  await step('The Waiting lane: receipts to review as cards, overdue clients by name, most late first', async () => {
    await expect(toReview(page).getByRole('listitem')).toHaveCount(2);
    await expect(toReview(page).getByText('2 documents to review')).toBeAttached();
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.get('limit')).toBe('8');
    const people = overdue(page).getByRole('listitem');
    await expect(people).toHaveCount(2);
    await expect(people.nth(0)).toHaveText(/Client 2\s*12 days late/);
    await expect(people.nth(1)).toHaveText(/Client 1\s*5 days late/);
    await expect(overdue(page).getByRole('button', { name: /Remind/ })).toHaveCount(0);
  });

  await step('No amount shows anywhere on home', async () => {
    await expect(page.getByRole('main').locator('.hp-amount')).toHaveCount(0);
  });

  await step('Open a receipt to review, then come back with Home', async () => {
    await toReview(page).getByRole('link', { name: 'Open shufersal.pdf' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/expenses/receipts/`));
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible();
  });

  await step('Open the most late client, then come back and choose Show all under Customers overdue', async () => {
    await overdue(page).getByRole('link', { name: 'Client 2' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/clients/${C2}`));
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await overdue(page).getByRole('link', { name: 'Show all customers overdue' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
  });
});

test('with nothing waiting, home says one calm sentence; the old ?currency= address opens Owed', { tag: '@portal.home.clear' }, async ({ page, step }) => {
  // Every client has a tax number: a missing one is itself something waiting (MUT-1899).
  const api = world({ receipts: [], clientTaxIds: ['511111111', '522222222', '533333333'], summary: [currencyBlock('ILS', { outstanding: '2100.00', overdue: '0.00', customers: [{ customerId: C3, outstanding: '2100.00', overdue: '0.00', status: 'OUTSTANDING' }] }), currencyBlock('USD', { outstanding: '950.00', overdue: '0.00', customers: [{ customerId: C3, outstanding: '950.00', overdue: '0.00', status: 'OUTSTANDING' }] })] });

  await step('Open home with no receipts to review and nobody overdue', async () => {
    await api.open(page, HOME);
    await expect(page.getByText('Nothing needs you right now.')).toBeVisible();
    await expect(toReview(page)).toHaveCount(0);
    await expect(overdue(page)).toHaveCount(0);
  });

  await step('Open the old Owed address with ?currency=USD', async () => {
    await page.goto(`${HOME}?currency=USD`);
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/owed\\?currency=USD$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Income' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'USD' })).toContainText('950.00');
  });
});

test('drop or pick receipts on home: they land in To review with the gallery’s rules', { tag: '@portal.home.upload' }, async ({ page, step }) => {
  const api = world({ receipts: [libraryReceipt(1, { filename: 'shufersal.pdf', mimeType: 'application/pdf' })], summary: [] });

  await step('Open home on a profile with one receipt to review', async () => {
    await api.open(page, HOME);
    await expect(toReview(page).getByRole('listitem')).toHaveCount(1);
  });

  await step('Add receipt: a text file is refused before anything is sent', async () => {
    await page.getByTestId('home-receipt-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByRole('alert').filter({ hasText: 'notes.txt: documents must be a PDF, JPEG or PNG file.' })).toBeVisible();
    expect(api.calls('POST', /^\/v1\/receipts\/uploads$/)).toHaveLength(0);
  });

  await step('Add receipt: a PNG is started, PUT to the bucket and completed, and lands in To review', async () => {
    await page.getByTestId('home-receipt-input').setInputFiles({ name: 'taxi.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await expect(page.getByText('1 document added to To review')).toBeVisible();
    expect(api.last('POST', /^\/v1\/receipts\/uploads$/)?.body).toMatchObject({ filename: 'taxi.png', mimeType: 'image/png' });
    expect(api.storage.some((r) => r.method === 'PUT' && r.url.includes('/upload/'))).toBe(true);
    await expect(toReview(page).getByText('2 documents to review')).toBeAttached();
  });

  await step('Drop a PDF on the drop zone: it lands too', async () => {
    const files = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['%PDF-1.4'], 'hotel.pdf', { type: 'application/pdf' }));
      return data;
    });
    const zone = addLane(page).getByText('Drop documents here');
    await zone.dispatchEvent('dragover', { dataTransfer: files });
    await zone.dispatchEvent('drop', { dataTransfer: files });
    await expect(toReview(page).getByText('3 documents to review')).toBeAttached();
    expect(api.calls('POST', /^\/v1\/receipts\/uploads$/)).toHaveLength(2);
  });
});

test('home’s In & out: this month in and out per currency, with the ways to Owed, Spent and Reports', { tag: '@portal.home.in-out' }, async ({ page, step }) => {
  const api = world({
    payments: [payment(1, { customerId: C1, amount: '1500.00', receivedOn: `${THIS_MONTH}-01` }), payment(2, { customerId: C3, amount: '640.00', currency: 'USD', receivedOn: `${THIS_MONTH}-01` })],
    expenses: [expense(1, { amount: '400.00', categoryId: food.id, occurredOn: `${THIS_MONTH}-01` }), expense(2, { amount: '1200.00', categoryId: rent.id, occurredOn: `${THIS_MONTH}-01` })],
  });
  const moneyIn = page.getByRole('region', { name: 'Money in' });
  const moneyOut = page.getByRole('region', { name: 'Money out' });
  const nav = page.getByRole('navigation', { name: 'Sections' });

  await step('Open home and choose In & out', async () => {
    await api.open(page, HOME);
    await page.getByRole('button', { name: 'In & out' }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?view=in-out$`));
    await expect(page.getByRole('button', { name: 'In & out' })).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Money in: received this month, owed and overdue now; Money out: spent, by category', async () => {
    await expect(moneyIn).toContainText('1,500.00');
    await expect(moneyIn).toContainText('4,500.00');
    await expect(moneyIn).toContainText('2,400.00');
    await expect(moneyOut).toContainText('1,600.00');
    await expect(moneyOut.getByRole('listitem').nth(0)).toContainText('Rent');
    await expect(moneyOut.getByRole('listitem').nth(1)).toContainText('Food');
  });

  await step('Switch the currency to USD: the address keeps no currency', async () => {
    await page.getByRole('tab', { name: 'USD' }).click();
    await expect(moneyIn).toContainText('640.00');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?view=in-out$`));
  });

  await step('Leave for Received and come back with Home: Receipts & to-dos opens', async () => {
    await nav.getByRole('link', { name: 'Income', exact: true }).click();
    await page.getByRole('tablist', { name: 'Income sections' }).getByRole('tab', { name: 'Received' }).click();
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    await expect(page.getByRole('button', { name: 'Documents & to-dos' })).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Open the monthly summary mail’s link: In & out, with the ways on', async () => {
    await page.goto(`${HOME}?view=in-out`);
    await expect(moneyIn).toBeVisible();
    await expect(moneyIn.getByRole('link', { name: 'Open Owed' })).toHaveAttribute('href', `/p/${OFFICE_A}/owed`);
    await expect(moneyOut.getByRole('link', { name: 'Open Spent' })).toHaveAttribute('href', `/p/${OFFICE_A}/expenses`);
    await expect(page.getByRole('link', { name: 'Compare months in Reports' })).toHaveAttribute('href', `/p/${OFFICE_A}/reports`);
  });
});

test('Home offers the daily check-in by email once, calmly: Turn on, or Not now (MUT-1004)', { tag: '@portal.home.checkin-offer' }, async ({ page, step }) => {
  const api = world({ dailyCheckin: { offerDue: true, timesShown: 1 }, mailPrefs: {} });

  await step('Open home when the server says the offer is due: one calm card, no totals', async () => {
    await api.open(page, HOME);
    const card = page.getByRole('region', { name: 'A daily check-in by email?' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Anything to log from today?');
    await expect(card.getByRole('button', { name: 'Turn on' })).toBeVisible();
  });

  await step('Turn on: the email goes on at the default time, the ask is answered, the card is gone', async () => {
    await page.getByRole('region', { name: 'A daily check-in by email?' }).getByRole('button', { name: 'Turn on' }).click();
    await expect(page.getByRole('region', { name: 'A daily check-in by email?' })).toHaveCount(0);
    expect(api.calls('PUT', /^\/v1\/me\/reminders\/daily-checkin$/).map((c) => c.body)).toEqual([{ email: true }]);
    expect(api.last('POST', /^\/v1\/me\/prompts\/dailyCheckin\/answer$/)?.body).toEqual({ answer: 'accept' });
  });
});

test('Not now hides the check-in offer; it is not asked for at all when it is not due (MUT-1004)', { tag: '@portal.home.checkin-not-now' }, async ({ page, step }) => {
  await step('Press Not now: the ask is answered later and no setting changes', async () => {
    const api = world({ dailyCheckin: { offerDue: true }, mailPrefs: {} });
    await api.open(page, HOME);
    await page.getByRole('region', { name: 'A daily check-in by email?' }).getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('region', { name: 'A daily check-in by email?' })).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/me\/prompts\/dailyCheckin\/answer$/)?.body).toEqual({ answer: 'later' });
    expect(api.calls('PUT', /^\/v1\/me\/reminders\/daily-checkin$/)).toHaveLength(0);
  });

  await step('Not due (already on, or too early): no card', async () => {
    await world({ dailyCheckin: { offerDue: false } }).open(page, HOME);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('region', { name: 'A daily check-in by email?' })).toHaveCount(0);
  });
});


/**
 * MUT-1248 (epic MUT-1222, "Inside the pause"): the tip as a card right after a save, the grown notice on idle Home, Fewer
 * like this with its Undo, and Tips Off. The server's choosing and budget are route-tested; this is what the portal draws.
 * Five expenses without a receipt make the scan tip due.
 */
const TIP = 'Keep the receipt with the expense';
/** Past the idle wait (1.5 s) and the second a tip must be on screen (1 s). */
const SETTLE_MS = 3000;
const tipWorld = (seed: Partial<FakeApiSeed> = {}) =>
  world({ moments: true, featurePrompt: { guideId: null }, expenses: [1, 2, 3, 4, 5].map((n) => expense(n, { amount: `${n * 10}.00`, occurredOn: '2026-11-01' })), ...seed });

test('Save an expense: the scan tip arrives as a card after Done, not a dialog, never closes by itself, and Esc from inside closes it', { tag: '@portal.home.moment-slot' }, async ({ page, step }) => {
  const api = tipWorld({ tipSlot: 'after_save' });
  const card = page.getByRole('region', { name: TIP });

  await step('Open Home, then Spent through the pill, and choose Record expense', async () => {
    await api.open(page, HOME);
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Expenses' }).click();
    await page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: 'Documents' }).click(); // it opens on To review while receipts wait
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toBeVisible();
  });

  await step('Fill an amount and a category, then save', async () => {
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await drawer.getByLabel('Amount').fill('12.50');
    await pickCategory(drawer.getByLabel('Category'), 'Food');
    await drawer.getByRole('button', { name: 'Save' }).click();
  });

  await step('After Done the card rises at the bottom: art, title, body, Not now, Fewer like this and a close button; no dialog', async () => {
    await expect(card).toBeVisible({ timeout: 10_000 });
    await expect(card).toContainText('Scan reads the amount and date from a photo');
    await expect(card.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Fewer like this' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Close' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card).not.toContainText('Undo');
  });

  await step('It is counted shown after a second, and it is still there seconds later', async () => {
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'tip.scan' && e.kind === 'shown').length).toBe(1);
    expect(api.momentEvents.find((e) => e.kind === 'shown')).toMatchObject({ meta: { slot: 'after_save' } });
    await page.waitForTimeout(SETTLE_MS);
    await expect(card).toBeVisible();
  });

  await step('Esc outside the card does nothing; Esc from a card button closes it unanswered', async () => {
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Not now' }).focus();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.kind === 'answered').map((e) => e.answer)).toEqual(['ignored']);
  });
});

test('Fewer like this on Home’s tip: it closes with no dialog, a toast offers Undo, and Undo brings the tip back', { tag: '@portal.home.moment-fewer-like-this' }, async ({ page, step }) => {
  const api = tipWorld();
  const notice = page.getByRole('region', { name: TIP });

  await step('Open Home: the tip is a notice with art, a line, Show me how is absent without a guide, Not now and Fewer like this', async () => {
    await api.open(page, HOME);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Scan reads the amount and date from a photo');
    await expect(notice.getByRole('button', { name: 'Fewer like this' })).toBeVisible();
  });

  await step('Press Fewer like this: the notice closes, nothing asks to confirm, and a toast offers Undo', async () => {
    await notice.getByRole('button', { name: 'Fewer like this' }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toContainText('Fewer like this from now on');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect.poll(() => api.momentEvents.filter((e) => e.kind === 'answered').map((e) => e.answer)).toEqual(['fewer_like_this']);
  });

  await step('Press Undo: the answer is taken back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.momentEvents.filter((e) => e.kind === 'answered').map((e) => e.answer)).toEqual(['fewer_like_this', 'undo']);
  });
});

/** MUT-1209: a catalog tip with a guide (the co-owner tip) draws in the scan tip's place; the server's triggers are route-tested. */
test('A catalog tip with a guide: the co-owner tip on Home shows its line, and Show me how opens its guide', { tag: '@portal.home.moment-catalog-tip' }, async ({ page, step }) => {
  const api = tipWorld({ featurePrompt: { guideId: 'add-a-co-owner', momentId: 'tip.co_owners', key: 'feature.co-owners' } });
  const notice = page.getByRole('region', { name: 'Add a co-owner to this profile' });

  await step('Open Home: the co-owner tip is a notice with its title, its line, Show me how, Not now and Fewer like this', async () => {
    await api.open(page, HOME);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('A partner sees it and manages it with you');
    await expect(notice.getByRole('button', { name: 'Show me how' })).toBeVisible();
    await expect(notice.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(notice.getByRole('button', { name: 'Fewer like this' })).toBeVisible();
  });

  await step('Press Show me how: the Add a co-owner guide opens and the tip is answered accept', async () => {
    await notice.getByRole('button', { name: 'Show me how' }).click();
    await expect(page.getByRole('dialog', { name: 'Add a co-owner' })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect.poll(() => api.momentEvents.filter((e) => e.momentId === 'tip.co_owners' && e.kind === 'answered').map((e) => e.answer)).toEqual(['accept']);
  });
});

test('Tips Off: no tip shows, and an ask that is not a tip (the usage consent) still does', { tag: '@portal.home.moment-tips-off' }, async ({ page, step }) => {
  const api = tipWorld({ usageConsent: {}, reminders: { rhythm: { kind: 'BIMONTHLY', recordsDueDay: 15, setBy: 'OWNER' }, tipsLevel: 'off' } });

  await step('Open Home with the tip due and Tips set to Off: the usage ask shows', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('complementary', { name: 'Share usage counts?' })).toBeVisible();
  });

  await step("Answer Don't share and wait: no tip follows", async () => {
    await page.getByRole('complementary', { name: 'Share usage counts?' }).getByRole('button', { name: "Don't share" }).click();
    await expect(page.getByRole('complementary', { name: 'Share usage counts?' })).toHaveCount(0);
    await page.waitForTimeout(SETTLE_MS);
    await expect(page.getByRole('region', { name: TIP })).toHaveCount(0);
    expect(api.momentEvents.filter((e) => e.momentId === 'tip.scan')).toEqual([]);
  });
});

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): an accountant's connection request, from the client's side, over
 * qa/support/requestsStub.ts. One card at the top of Home; View opens the accept drawer over Home.
 */
test("A client sees an accountant's request at the top of Home and accepts it for the profile they tick", { tag: '@portal.home.accept-request' }, async ({ page, step }) => {
  const requests = new RequestsStub({
    received: [{ id: '99999999-9999-4999-8999-999999999999', accountant: { name: 'Nassar Accounting', email: 'rana@nassar.ps' }, note: 'Hello, this is our office.', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString() }],
  });
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 0, categories: [], extraFeatures: ['accountant_requests'], requests });

  await step('Open Home with a connection request waiting: one card at the top names who asks', async () => {
    await api.open(page, HOME);
    const card = page.getByTestId('accountant-request-card');
    await expect(card).toContainText('Nassar Accounting');
    await expect(card).toContainText('rana@nassar.ps');
    await expect(card).toContainText('Ends');
  });

  await step("Press View: the drawer opens over Home with the note and the person's profile", async () => {
    await page.getByTestId('accountant-request-card').getByRole('button', { name: 'View' }).click();
    const dialog = page.getByRole('dialog', { name: /Connection request from/ });
    await expect(dialog).toContainText('Hello, this is our office.');
    await expect(dialog.getByRole('checkbox', { name: /Nour Studio/ })).toBeChecked();
  });

  await step('Press Accept: the request is accepted for that profile, a toast says so and the card is gone', async () => {
    await page.getByRole('dialog', { name: /Connection request from/ }).getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByText(/is shared with/)).toBeVisible();
    await expect(page.getByTestId('accountant-request-card')).toHaveCount(0);
    expect(requests.accepted).toEqual([{ id: '99999999-9999-4999-8999-999999999999', profileIds: [OFFICE_A] }]);
  });
});

test('Home never shows the VAT that might be missed', { tag: '@portal.home.no-vat-at-risk' }, async ({ page, step }) => {
  // MUT-1796: the same seven expenses as Needs receipt's VAT line; Home keeps to counts and names (no totals on Home).
  const api = new VatAtRiskApi();
  await step('Open Home', async () => {
    await api.open(page, `/p/${VAT_PROFILE}`);
    await expect(page.getByRole('region', { name: 'Needs receipt' })).toBeVisible();
  });
  await step('No VAT figure and no R17 text anywhere', async () => {
    await expect(page.getByText(/might miss/i)).toHaveCount(0);
    await expect(page.getByTestId('vat-at-risk-line')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('₪779');
  });
});

// MUT-2135 (epic MUT-2085): written, not yet run (sprint 2026-12-17; one QA pass runs before the release).
test('Home\'s To review is four groups by what the row is, each with its newest rows and no amount', { tag: '@portal.home.review-groups' }, async ({ page, step }) => {
  const api = new ReviewApi({ statement: true });
  await step('Open Home', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('region', { name: 'Expenses to review' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Income or expense?' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Statements to review' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Income to review' })).toHaveCount(0);
  });
  await step('Read the rows: a name, the first missing word, the day, no amount', async () => {
    const expenses = page.getByRole('region', { name: 'Expenses to review' });
    await expect(expenses.getByRole('listitem')).toHaveCount(2);
    await expect(page.getByRole('region', { name: 'Statements to review' }).getByText(/12 rows/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Expenses to review' })).not.toContainText('₪');
  });
  await step('Show all under Income or expense? opens To review on that tab', async () => {
    await page.getByRole('region', { name: 'Income or expense?' }).getByRole('link', { name: 'Income or expense?' }).click();
    await expect(page).toHaveURL(new RegExp(`${REVIEW}\\?view=unknown`));
    await expect(page.getByRole('tab', { name: /Income or expense\?/, selected: true })).toBeVisible();
  });
  await step('A statement row opens To review on Statements to review', async () => {
    await page.goto(HOME);
    await page.getByRole('region', { name: 'Statements to review' }).getByRole('link', { name: 'Isracard •••• 4821' }).click();
    await expect(page).toHaveURL(/view=statements/);
    await expect(page.getByRole('tab', { name: /Statements to review/, selected: true })).toBeVisible();
  });
});

// MUT-2145 (epic MUT-2131, layout A): the business Home. Written, not yet run (sprint 2026-12-17; one QA pass runs before the release).
const BUSINESS_WORLD = {
  profiles: [office(OFFICE_A, 'Nour Studio')],
  invoicing: 'ready' as const,
  clients: 2,
  clientNames: ['Northwind Labs', 'Orchard Co'],
  extraFeatures: ['issue_first'],
};
const DOC = 'd0000001-0000-4000-8000-000000000000';

test('A business owner issues from Home, sees what needs them, and opens a recent document or customer', { tag: '@portal.home.business' }, async ({ page, step }) => {
  const api = new FakeApi({
    ...BUSINESS_WORLD,
    home: {
      documents: [{ id: DOC, kind: 'TAX_INVOICE', number: 'INV-1', customerName: 'Northwind Labs', issuedOn: '2026-12-10' }],
      received: [{ id: 'e0000001-0000-4000-8000-000000000000', kind: 'BILL', party: 'Feed Supply', receivedOn: '2026-12-09' }],
      customers: [{ id: C1, name: 'Northwind Labs', lastActivityOn: '2026-12-10' }],
    },
  });

  await step('Open Home on a business that issues here', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('button', { name: 'Issue document' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record without document' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add income' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'View' })).toHaveCount(0);
  });

  await step('Read Recent documents and Recent customers', async () => {
    const documents = page.getByRole('region', { name: 'Recent documents' });
    await expect(documents.getByRole('link')).toHaveCount(2);
    await expect(documents).toContainText('From a supplier');
    await expect(page.getByRole('region', { name: 'Recent customers' }).getByRole('link', { name: /Northwind Labs/ })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText('₪');
  });

  await step('Open the issued document, then come back with Home and open the customer', async () => {
    await page.getByRole('region', { name: 'Recent documents' }).getByRole('link', { name: /Northwind Labs/ }).click();
    await expect(page).toHaveURL(new RegExp(`/documents/issued/${DOC}`));
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Home', exact: true }).click();
    await page.getByRole('region', { name: 'Recent customers' }).getByRole('link', { name: /Northwind Labs/ }).click();
    await expect(page).toHaveURL(new RegExp(`/clients/${C1}`));
  });

  await step('Choose Issue document', async () => {
    await page.goto(HOME);
    await page.getByRole('button', { name: 'Issue document' }).click();
    await expect(page.getByRole('dialog', { name: 'Issue a document' })).toBeVisible();
  });
});

test('In Hebrew the business Home names start on the page side and its headings use the body face', { tag: '@portal.home.business-rtl' }, async ({ page, step }) => {
  const api = new FakeApi({
    ...BUSINESS_WORLD,
    home: { documents: [{ id: DOC, kind: 'TAX_INVOICE', number: 'INV-1', customerName: 'Northwind Labs', issuedOn: '2026-12-10' }], customers: [{ id: C1, name: 'Northwind Labs', lastActivityOn: '2026-12-10' }] },
  });
  await step('Open Home in Hebrew', async () => {
    await api.open(page, HOME, 'he');
    await expect(page.locator('.hp-home-recent-name').first()).toBeVisible();
  });
  await step('Read how the names and headings are set', async () => {
    const names = await page.locator('.hp-home-recent-name').evaluateAll((els) => els.map((e) => getComputedStyle(e).direction));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((d) => d === 'rtl')).toBe(true);
    const body = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    const headings = await page.locator('.hp-home-section-title').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontFamily));
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.every((f) => f === body)).toBe(true);
  });
});

test('A new business sees the actions and Needs you, with no empty box', { tag: '@portal.home.business-new' }, async ({ page, step }) => {
  const api = new FakeApi({ ...BUSINESS_WORLD, home: {} });
  await step('Open Home on a business with nothing yet', async () => {
    await api.open(page, HOME);
    await expect(page.getByRole('button', { name: 'Issue document' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Needs you' }).getByText('Nothing needs you right now.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recent documents' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Recent customers' })).toHaveCount(0);
  });
});

test('A section that fails is one row with Try again, and the rest of Home stays', { tag: '@portal.home.section-error' }, async ({ page, step }) => {
  const api = new FakeApi({ ...BUSINESS_WORLD, home: { errorIn: ['documents'], customers: [{ id: C1, name: 'Northwind Labs', lastActivityOn: '2026-12-10' }] } });
  await step('Open Home when the documents read fails', async () => {
    await api.open(page, HOME);
    const documents = page.getByRole('region', { name: 'Recent documents' });
    await expect(documents.getByText("Couldn't load")).toBeVisible();
    await expect(documents.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recent customers' }).getByRole('link', { name: /Northwind Labs/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Issue document' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Needs you' })).toBeVisible();
  });
});

test('A business owner reveals this month on Home, hides it, and finds it hidden when Home opens again', { tag: '@portal.home.figures-reveal' }, async ({ page, step }) => {
  const api = new FakeApi({
    ...BUSINESS_WORLD,
    home: { documents: [{ id: DOC, kind: 'TAX_INVOICE', number: 'INV-1', customerName: 'Northwind Labs', issuedOn: '2026-12-10' }] },
    reports: {
      [OFFICE_A]: {
        payments: [payment(1, { customerId: C1, amount: '1500.00', receivedOn: `${THIS_MONTH}-01` }), payment(2, { customerId: C1, amount: '640.00', currency: 'USD', receivedOn: `${THIS_MONTH}-01` })],
        expenses: [expense(1, { amount: '400.00', occurredOn: `${THIS_MONTH}-01` })],
      },
    },
  });
  const block = page.getByRole('region', { name: 'This month' });

  await step('Open Home: This month is covered, with no digit in it', async () => {
    await api.open(page, HOME);
    await expect(block).toBeVisible();
    await expect(block.getByText("Hidden so people near you don't see it")).toBeVisible();
    await expect(block).not.toContainText(/\d/);
  });

  await step('Show: income and expenses, per currency, never added', async () => {
    await block.getByRole('button', { name: /Show/ }).click();
    await expect(block.getByRole('group', { name: 'Income' }).getByRole('link')).toHaveText([/₪1,500\.00/, /\$640\.00/]);
    await expect(block.getByRole('group', { name: 'Expenses' }).getByRole('link')).toHaveText([/₪400\.00/]);
  });

  await step('Hide, then Show and Escape: the figures leave the page each time', async () => {
    await block.getByRole('button', { name: /Hide/ }).click();
    await expect(block).not.toContainText(/\d/);
    await block.getByRole('button', { name: /Show/ }).click();
    await expect(block.getByRole('group', { name: 'Income' }).getByRole('link').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(block).not.toContainText(/\d/);
    await expect(block.getByText("Hidden so people near you don't see it")).toBeVisible();
  });

  await step('Show, leave for Expenses and come back with Home: hidden again', async () => {
    await block.getByRole('button', { name: /Show/ }).click();
    await expect(block.getByRole('group', { name: 'Expenses' }).getByRole('link')).toBeVisible();
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Expenses' }).click();
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Home', exact: true }).click();
    await expect(block).not.toContainText(/\d/);
  });
});

// MUT-2090 (epic MUT-2085): the statements card in the Add lane. Written, run once on the dev server (sprint 2026-12-18).
const DAY_MS = 86_400_000;
const daysFromToday = (n: number) => new Date(Date.parse(`${todayInJerusalem()}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const A_LATE = 'f0000001-0000-4000-8000-000000000001';
const A_DUE = 'f0000001-0000-4000-8000-000000000002';
const A_NEXT = 'f0000001-0000-4000-8000-000000000003';

test('Home asks for a statement the day it is due, marks it Late only when the server says so, and takes it with the account already chosen', { tag: '@portal.home.statements-due' }, async ({ page, step }) => {
  const api = new FakeApi({
    ...BUSINESS_WORLD,
    receipts: [libraryReceipt(1, { filename: 'shufersal.pdf', mimeType: 'application/pdf' })],
    home: {
      statements: [
        { id: A_LATE, kind: 'CARD', label: 'Isracard', tail: '4821', state: 'LATE', dueOn: daysFromToday(-6), expectedDay: 1, source: 'LEARNED' },
        { id: A_DUE, kind: 'BANK', label: 'Hapoalim', tail: '1290', state: 'DUE', dueOn: daysFromToday(-5), expectedDay: 2, source: 'DEFAULT' },
        { id: A_NEXT, kind: 'CARD', label: 'Max', tail: '7733', state: 'ADDED', dueOn: daysFromToday(20), expectedDay: 12, source: 'DEFAULT', lastAddedOn: daysFromToday(-9) },
      ],
    },
  });
  const card = () => page.getByTestId('home-add-statement');
  const row = (name: RegExp) => card().getByTestId('home-statement-row').filter({ has: page.getByRole('button', { name }) });

  await step('Open Home on a business with statements due', async () => {
    await api.open(page, HOME);
    await expect(card().getByRole('heading', { name: 'Add statement' })).toBeVisible();
    await expect(card().getByTestId('home-statement-row')).toHaveCount(3);
  });

  await step('The sixth day after is Late, the fifth is only Due, and an account added last week has no button', async () => {
    await expect(row(/Isracard •••• 4821/).getByText('Late', { exact: true })).toBeVisible();
    await expect(row(/Hapoalim •••• 1290/).getByText('Late', { exact: true })).toHaveCount(0);
    await expect(row(/Hapoalim •••• 1290/).getByRole('button', { name: /^Add statement, Hapoalim/ })).toBeVisible();
    await expect(row(/Max •••• 7733/).getByRole('button', { name: /^Add statement, Max/ })).toHaveCount(0);
    await expect(row(/Max •••• 7733/)).toContainText('Added');
  });

  await step('Choose the day a statement comes: one press saves it', async () => {
    await row(/Max •••• 7733/).getByRole('button', { name: /^Max •••• 7733/ }).click();
    await card().getByRole('group', { name: 'Statement day of the month' }).getByRole('button', { name: '15', exact: true }).click();
    await expect.poll(() => api.calls('PATCH', /^\/v1\/payment-accounts\//).length).toBe(1);
    expect(api.last('PATCH', /^\/v1\/payment-accounts\//)?.body).toMatchObject({ statementDay: 15 });
  });

  await step('Add a statement for the late account: it is sent for that account', async () => {
    const chooser = page.waitForEvent('filechooser');
    await row(/Isracard •••• 4821/).getByRole('button', { name: /^Add statement, Isracard/ }).click();
    await (await chooser).setFiles({ name: 'isracard.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect.poll(() => api.calls('POST', /^\/v1\/bank-statements\/reads$/).length).toBe(1);
    expect(api.last('POST', /^\/v1\/bank-statements\/reads$/)?.query.get('paymentAccountId')).toBe(A_LATE);
  });
});
