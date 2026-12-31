import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { addDaysTo, CAFE_CUSTOMER, CAFE_USER, CARD_CUSTOMER, ClientBooksApi, jerusalemDay, NEW_CODE, RANA, type StubClient, type StubVat } from '../../support/clientBooksApi';
import { PayrollApi, SAMER } from '../../support/payrollApi';
import { QA_USER_ID } from '../../support/portal';

/**
 * MUT-768 (epic MUT-762, accountant channel): the accountant's clients on the Client books desk, over an in-memory
 * API that answers the way MUT-764 to MUT-767's routes do. Add client and its code, the Client drawer (new code,
 * change email), Take card with Stripe as a stub page, and a customer who claims while the drawer is open.
 */

const PHONE = { width: 375, height: 812 };
const spoken = (code: string) => code.split('').join(' ');

test('An approved accountant adds a client and gets the code to say out loud', { tag: '@portal.accountant-desk.add' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], customers: [] });

  await step('Open the desk with no clients', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('heading', { name: 'No clients yet' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add client' }).first()).toBeVisible();
  });

  await step('Add a client with the five fields', async () => {
    await page.getByRole('button', { name: 'Add client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByLabel('Client name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Café Nour');
    await dialog.getByLabel('Email', { exact: true }).fill('Samer@CafeNour.ps');
    await dialog.getByLabel('Language of the mail').selectOption('en');
    await expect(dialog.getByLabel('Country')).toHaveValue('PS');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  });

  await step('Read the code and where the link went, then Done', async () => {
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await expect(dialog.getByText('Link sent to samer@cafenour.ps')).toBeVisible();
    await expect(dialog.getByTestId('claim-code')).toHaveAttribute('aria-label', spoken('481702'));
    const [post] = api.calls('POST', '/v1/accountant/customers');
    expect(post?.body).toMatchObject({ email: 'samer@cafenour.ps', displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
    expect(post?.headers['idempotency-key']).toBeTruthy();
    await dialog.getByRole('button', { name: 'Done' }).click();
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' });
    await expect(row).toContainText('Awaiting claim');
    await expect(row.getByRole('button', { name: /Take card/ })).toBeVisible();
  });

  await step('Open the drawer in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = new ClientBooksApi({ customers: [CAFE_CUSTOMER] });
    await arabic.open(page, '/client-books?newCustomer=true', 'ar');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Add client, Arabic, 375');
  });
});

test('A new code and a changed email, from the Client drawer', { tag: '@portal.accountant-desk.code' }, async ({ page, step }) => {
  // A locked code: the row's one action is New code (an unlocked, unpaid one offers Take card).
  const api = new ClientBooksApi({ customers: [{ ...CAFE_CUSTOMER, state: 'code_locked' }] });
  await api.open(page, '/client-books');

  await step('Open an unclaimed client from its row', async () => {
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' });
    await row.getByRole('button', { name: /New code/ }).click();
    await expect(page).toHaveURL(new RegExp(`customer=${CAFE_USER}`));
    const dialog = page.getByRole('dialog', { name: 'Client' });
    for (const name of ['Resend link', 'New code', 'Change email', 'Take card']) await expect(dialog.getByRole('button', { name })).toBeVisible();
  });

  await step('Make a new code', async () => {
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await dialog.getByRole('button', { name: 'New code' }).click();
    await expect(dialog.getByTestId('claim-code')).toHaveAttribute('aria-label', spoken(NEW_CODE));
    await expect(dialog.getByText('Link sent to samer@cafenour.ps')).toBeVisible();
  });

  await step('Change the email and confirm', async () => {
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await dialog.getByRole('button', { name: 'Change email' }).click();
    await expect(dialog.getByText('Old link and code stop working.')).toBeVisible();
    await dialog.getByLabel('New email').fill('New@CafeNour.ps');
    await dialog.getByRole('button', { name: 'Change', exact: true }).click();
    await expect(dialog.getByText('Link sent to new@cafenour.ps')).toBeVisible();
    expect(api.calls('PUT', `/v1/accountant/customers/${CAFE_USER}/email`)[0]?.body).toEqual({ email: 'new@cafenour.ps' });
  });
});

test('While plans are bought per business, the desk offers no Take card', { tag: '@portal.accountant-desk.no-card-per-business' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER], perBusiness: true });

  await step('Open the desk with a client who has not claimed yet', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' })).toContainText('Awaiting claim');
    await expect(page.getByRole('button', { name: /Take card/ })).toHaveCount(0);
  });

  await step('Open the client: the link, code and email actions, and no Take card', async () => {
    await page.goto(new URL(`/client-books?customer=${CAFE_USER}`, page.url()).toString());
    const dialog = page.getByRole('dialog', { name: 'Client' });
    for (const name of ['Resend link', 'New code', 'Change email']) await expect(dialog.getByRole('button', { name })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Take card' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).first().click();
  });

  await step('Add a client: the code pane offers Done only', async () => {
    await page.getByRole('button', { name: 'Add client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByLabel('Client name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Dar Samer');
    await dialog.getByLabel('Email', { exact: true }).fill('samer@dar.ps');
    await dialog.getByLabel('Language of the mail').selectOption('en');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Take card' })).toHaveCount(0);
  });
});

test('Take card collects the plan and address, leaves for Stripe, and the row turns Active', { tag: '@portal.accountant-desk.take-card' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER, CARD_CUSTOMER], prices: true });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (QA)</title>' }));
  await api.open(page, '/client-books');
  const deskUrl = page.url();
  const rowOf = (name: string) => page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: name });
  const dialog = page.getByRole('dialog', { name: 'Client' });

  await step('Open Take card from a client who has not claimed yet', async () => {
    await expect(rowOf('Dar Al-Salam')).toContainText('Needs card');
    await expect(rowOf('Dar Al-Salam').getByRole('button', { name: /Take card/ })).toHaveCount(0);
    await expect(rowOf('Café Nour')).toContainText('Awaiting claim');
    await rowOf('Café Nour').getByRole('button', { name: /Take card/ }).click();
    await expect(page).toHaveURL(/pane=card/);
  });

  await step('Read the monthly and yearly price of the chosen plan', async () => {
    await dialog.getByLabel('Plan').selectOption('business');
    await dialog.getByLabel('Country').selectOption('IL');
    const prices = dialog.getByTestId('plan-prices');
    await expect(prices).toContainText(/Monthly.*105\.02/);
    await expect(prices).toContainText(/Yearly.*1,050\.20/);
    await expect(prices).toContainText('Includes VAT 18%');
  });

  await step('Fill plan, payment, client type, country and address', async () => {
    await dialog.getByLabel('Payment').selectOption('year');
    await dialog.getByLabel('Client type').selectOption('business');
    await dialog.getByLabel('Country').selectOption('PS');
    await expect(dialog.getByTestId('plan-prices')).toContainText(/Yearly.*270\.00/);
    await dialog.getByLabel('Address').fill('12 Main St');
    await dialog.getByLabel('City').fill('Ramallah');
    await dialog.getByLabel('Postal code').fill('00970');
  });

  await step('Continue to Stripe and come back to the desk', async () => {
    await dialog.getByRole('button', { name: 'Continue to Stripe' }).click();
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    expect(api.calls('POST', `/v1/accountant/customers/${CAFE_USER}/checkout-session`)[0]?.body).toEqual({
      plan: 'business',
      interval: 'year',
      country: 'PS',
      buyer: 'business',
      address: { country: 'PS', line1: '12 Main St', city: 'Ramallah', postalCode: '00970' },
      returnPath: '/client-books',
    });
    await page.goto(deskUrl);
    await expect(rowOf('Café Nour')).toContainText('Activating');
    await expect(page.locator('.hp-activating-status [role="status"]')).toContainText('Café Nour: Active', { timeout: 45_000 });
    await expect(rowOf('Café Nour')).toContainText('Awaiting claim');
  });
});

test('After Add, the accountant takes the card in the same drawer', { tag: '@portal.accountant-desk.add-card' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], customers: [], prices: true });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (QA)</title>' }));
  await api.open(page, '/client-books');
  const dialog = page.getByRole('dialog', { name: 'Add client' });

  await step('Add a client', async () => {
    await page.getByRole('button', { name: 'Add client' }).first().click();
    await dialog.getByLabel('Client name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Café Nour');
    await dialog.getByLabel('Email', { exact: true }).fill('samer@cafenour.ps');
    await dialog.getByLabel('Country').selectOption('IL');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByTestId('claim-code')).toBeVisible();
  });

  await step('Take card, with the code still on screen and the prices for the country given', async () => {
    await dialog.getByRole('button', { name: 'Take card' }).click();
    await expect(dialog.getByTestId('claim-code')).toBeVisible();
    await expect(dialog.getByLabel('Country')).toHaveValue('IL');
    const prices = dialog.getByTestId('plan-prices');
    await expect(prices).toContainText(/Monthly.*46\.02/);
    await expect(prices).toContainText(/Yearly.*460\.20/);
  });

  await step('Fill the address and continue to Stripe', async () => {
    await dialog.getByLabel('Address').fill('1 Herzl St');
    await dialog.getByLabel('City').fill('Haifa');
    await dialog.getByLabel('Postal code').fill('3303001');
    await dialog.getByRole('button', { name: 'Continue to Stripe' }).click();
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    const userId = api.customers![0]!.userId;
    expect(api.calls('POST', `/v1/accountant/customers/${userId}/checkout-session`)[0]?.body).toMatchObject({ plan: 'solo', interval: 'month', country: 'IL', address: { country: 'IL', line1: '1 Herzl St', city: 'Haifa', postalCode: '3303001' } });
  });
});

test('The accountant records that a client agreed to marketing emails, and can change it until the claim', { tag: '@portal.accountant-desk.marketing-consent' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], customers: [] });
  await api.open(page, '/client-books');
  const add = page.getByRole('dialog', { name: 'Add client' });
  const client = page.getByRole('dialog', { name: 'Client' });
  const consent = { name: 'Client agreed to marketing emails' };
  const open = () => api.open(page, `/client-books?customer=${api.customers![0]!.userId}`);

  await step('Add a client with the switch on', async () => {
    await page.getByRole('button', { name: 'Add client' }).first().click();
    await expect(add.getByRole('switch', consent)).not.toBeChecked();
    await add.getByLabel('Client name').fill('Samer Haddad');
    await add.getByLabel('Business name').fill('Café Nour');
    await add.getByLabel('Email', { exact: true }).fill('samer@cafenour.ps');
    await add.getByRole('switch', consent).press('Space');
    await add.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(add.getByTestId('claim-code')).toBeVisible();
    expect(api.calls('POST', '/v1/accountant/customers')[0]?.body).toMatchObject({ marketingEmail: true });
    await add.getByRole('button', { name: 'Done' }).click();
  });

  await step('Reopen the client: still on. Turn it off, reopen: off', async () => {
    await open();
    await expect(client.getByRole('switch', consent)).toBeChecked();
    await client.getByRole('switch', consent).click();
    await expect(client.getByRole('switch', consent)).not.toBeChecked();
    await client.getByRole('button', { name: 'Close' }).click();
    await open();
    await expect(client.getByRole('switch', consent)).not.toBeChecked();
  });

  await step('The client claims the account: the switch is gone', async () => {
    api.customers![0]!.state = 'claimed';
    await client.getByRole('button', { name: 'New code' }).click();
    await expect(client.getByRole('switch', consent)).toHaveCount(0);
  });
});

test("A client who claims while the drawer is open loses the setup actions", { tag: '@portal.accountant-desk.claimed' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER] });
  await api.open(page, `/client-books?customer=${CAFE_USER}`);
  const dialog = page.getByRole('dialog', { name: 'Client' });

  await step("Open an unclaimed client's drawer", async () => {
    await expect(dialog.getByRole('button', { name: 'New code' })).toBeVisible();
  });

  await step('The client claims the account', async () => {
    api.customers![0]!.state = 'claimed';
  });

  await step('Make a new code', async () => {
    await dialog.getByRole('button', { name: 'New code' }).click();
    await expect(dialog.getByRole('note')).toContainText('Claimed');
    await expect(dialog.getByRole('button', { name: 'New code' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Change email' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Take card' })).toHaveCount(0);
  });
});

// ---- MUT-771 (DR-11, DT7): the desk's accessibility, across the four flows above --------------------------------------

test('The desk reads and works by keyboard and screen reader: axe, pane focus, Escape, live regions, 44 px targets', { tag: '@portal.accountant-desk.a11y' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER, CARD_CUSTOMER] });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (QA)</title>' }));
  await api.open(page, '/client-books');
  const deskUrl = page.url();
  const table = page.getByRole('table', { name: 'Client books' });

  await step('The desk with its clients passes axe', async () => {
    await expect(table.getByRole('row').filter({ hasText: 'Café Nour' })).toContainText('Awaiting claim');
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
  });

  await step('Each row’s one action is at least 44 px tall, and a state is a word, not a colour', async () => {
    for (const name of [/Take card/]) {
      const box = await table.getByRole('button', { name }).first().boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(table.getByRole('row').filter({ hasText: 'Dar Al-Salam' })).toContainText('Needs card');
  });

  await step('Add client: the code pane takes focus at its heading and the code is read digit by digit', async () => {
    await page.getByRole('button', { name: 'Add client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByLabel('Client name').fill('Layla Mansour');
    await dialog.getByLabel('Business name').fill('Layla Studio');
    await dialog.getByLabel('Email', { exact: true }).fill('layla@studio.ps');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Added', exact: true })).toBeFocused();
    const code = dialog.getByTestId('claim-code');
    await expect(code).toHaveAttribute('role', 'img');
    await expect(code).toHaveAttribute('dir', 'ltr');
    await expect(code).toHaveAttribute('aria-label', /^\d( \d){5}$/);
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
  });

  await step('Escape closes the drawer', async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Add client' })).toHaveCount(0);
  });

  await step('Back from Stripe, Activating and then Active are said in a polite live region', async () => {
    const row = table.getByRole('row').filter({ hasText: 'Café Nour' });
    await row.getByRole('button', { name: /Take card/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await dialog.getByLabel('Plan').selectOption('business');
    await dialog.getByLabel('Country').selectOption('PS');
    await dialog.getByLabel('Address').fill('12 Main St');
    await dialog.getByLabel('City').fill('Ramallah');
    await dialog.getByLabel('Postal code').fill('00970');
    await dialog.getByRole('button', { name: 'Continue to Stripe' }).click();
    await expect(page).toHaveURL(/checkout\.stripe\.com/);
    await page.goto(deskUrl);
    const live = page.locator('.hp-activating-status [role="status"][aria-live="polite"]');
    await expect(live).toContainText('Café Nour: Activating…');
    await expect(live).toContainText('Café Nour: Active', { timeout: 45_000 });
  });

  await step('At 375 px the desk has no sideways scroll', async () => {
    await page.setViewportSize(PHONE);
    await expectNoHorizontalOverflow(page, 'Client books desk, 375');
  });
});


// ---- MUT-762 (desk v2): the triage table, its filters and the contact column ------------------------------------------

const dayFrom = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const periodOf = (state: 'OPEN' | 'CLIENT_DONE' | 'CONFIRMED', due: string | null, kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' = 'BIMONTHLY'): StubVat => ({
  chosenKind: null,
  period: { periodKey: '2026-B5', kind, year: 2026, firstMonth: 9, lastMonth: 10, startDate: '2026-09-01', endDate: '2026-10-31', due, state, note: null, announcedAt: new Date().toISOString(), doneAt: null },
});
const stubClient = (profileId: string, name: string, over: Partial<StubClient> = {}): StubClient => ({ profileId, name, ownerName: `${name} Owner`, status: 'active', entriesThisMonth: 3, lastActivityAt: null, ...over });
const LATE = 'a1111111-1111-4111-8111-111111111111';
const SOON = 'a2222222-2222-4222-8222-222222222222';
const SENT = 'a3333333-3333-4333-8333-333333333333';
const FILED = 'a4444444-4444-4444-8444-444444444444';
const YEAR = 'a5555555-5555-4555-8555-555555555555';
const triageApi = () =>
  new ClientBooksApi({
    clients: [
      stubClient(FILED, 'Filed Co', { invoicesSince: 2, receiptsSince: 5, lastFiled: { periodKey: '2026-B4', kind: 'BIMONTHLY', year: 2026, firstMonth: 7, lastMonth: 8, endDate: '2026-08-31' } }),
      stubClient(SENT, 'Sent Co', { invoicesSince: 1, receiptsSince: 2, ownerEmail: 'sent@example.ps' }),
      stubClient(SOON, 'Soon Co', { invoicesSince: 3, receiptsSince: 14, receiptsCantClaim: 2, ownerEmail: 'soon@example.ps', contactPhone: '+972 50 765 4321' }),
      stubClient(LATE, 'Late Co', { invoicesSince: 9, receiptsSince: 23, ownerEmail: 'late@example.ps', ownerPhone: '+972 52 111 2222' }),
      stubClient(YEAR, 'Annual Co', { invoicesSince: 0, receiptsSince: 6, ownerEmail: 'annual@example.ps' }),
    ],
    vat: { [FILED]: periodOf('CONFIRMED', null), [SENT]: periodOf('CLIENT_DONE', dayFrom(30)), [SOON]: periodOf('OPEN', dayFrom(3)), [LATE]: periodOf('OPEN', dayFrom(-5)), [YEAR]: periodOf('OPEN', dayFrom(60), 'YEARLY') },
  });
const deskRow = (page: import('@playwright/test').Page, name: string) => page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: name });

test('The desk puts the client who needs the accountant first, with the counts since the last filed period', { tag: '@portal.accountant-desk.triage' }, async ({ page, step }) => {
  const api = triageApi();

  await step('Open the desk with a late, a due-soon, a sent-everything and a filed client', async () => {
    await api.open(page, '/client-books');
    const rows = page.getByRole('table', { name: 'Client books' }).getByRole('row');
    await expect(rows.nth(1)).toContainText('Late Co');
    await expect(rows.nth(2)).toContainText('Soon Co');
    await expect(rows.nth(3)).toContainText('Annual Co');
    await expect(rows.nth(4)).toContainText('Sent Co');
    await expect(rows.nth(5)).toContainText('Filed Co');
    await expect(deskRow(page, 'Late Co')).toHaveClass(/hp-edge-danger/);
    await expect(deskRow(page, 'Soon Co')).toHaveClass(/hp-edge-warning/);
  });

  await step('Read the columns and the order', async () => {
    const table = page.getByRole('table', { name: 'Client books' });
    // MUT-1631: the identity desk is the smaller table; the counts since the last filed period are not on it
    for (const name of ['Client', 'No.', 'Type', 'ID / Company no.', 'Withholding file', 'Phone', 'Status']) await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
    for (const name of ['Contact', 'Last filed', 'Invoices', 'Receipts']) await expect(table.getByRole('columnheader', { name, exact: true })).toHaveCount(0);
    await expect(deskRow(page, 'Late Co')).toContainText('Waiting for documents');
    await expect(deskRow(page, 'Late Co')).toContainText('Late 5d');
    await expect(deskRow(page, 'Soon Co')).toContainText('Due in 3d');
    await expect(deskRow(page, 'Sent Co')).toContainText('Ready');
    await expect(deskRow(page, 'Filed Co')).toContainText('Sep – Oct 2026');
    await expect(deskRow(page, 'Filed Co')).toContainText('Filed');
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = triageApi();
    await arabic.open(page, '/client-books', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const list = page.getByRole('list', { name: /دفاتر العملاء/ });
    await expect(list.getByRole('listitem').first()).toContainText('Late Co');
    await expectNoHorizontalOverflow(page, 'Desk triage, Arabic, 375');
  });
});

test('Filter the desk by how a client files and by status', { tag: '@portal.accountant-desk.filing-filter' }, async ({ page, step }) => {
  const api = triageApi();
  await api.open(page, '/client-books');
  const files = page.getByRole('group', { name: 'Files' });
  const status = page.getByRole('group', { name: 'Status' });

  await step('Pick Bi-monthly in the Files chips', async () => {
    await expect(files.getByRole('button', { name: /^Bi-monthly/ })).toContainText('4');
    await expect(files.getByRole('button', { name: /^Annual/ })).toContainText('1');
    await files.getByRole('button', { name: /^Bi-monthly/ }).click();
    await expect(deskRow(page, 'Annual Co')).toHaveCount(0);
    await expect(deskRow(page, 'Late Co')).toBeVisible();
  });

  await step('Add the Filed status chip', async () => {
    await status.getByRole('button', { name: /^Filed/ }).click();
    await expect(deskRow(page, 'Filed Co')).toBeVisible();
    await expect(deskRow(page, 'Late Co')).toHaveCount(0);
  });

  await step('Pick a filing period nobody has', async () => {
    await files.getByRole('button', { name: /^Monthly/ }).click();
    await expect(page.getByText('No clients match.')).toBeVisible();
  });
});

test('Contact shows the email and phone, and the accountant adds a phone note for a client', { tag: '@portal.accountant-desk.contact' }, async ({ page, step }) => {
  const api = triageApi();
  await api.open(page, '/client-books');

  await step('Read the Phone column, and the email in the client’s details', async () => {
    await expect(deskRow(page, 'Late Co')).toContainText('+972 52 111 2222');
    await deskRow(page, 'Late Co').getByRole('button', { name: 'Open details of Late Co' }).click();
    const details = page.getByRole('dialog', { name: 'Late Co' });
    await expect(details.getByTestId('client-drawer')).toContainText('late@example.ps');
    await details.getByRole('button', { name: 'Close' }).click();
    await expect(deskRow(page, 'Soon Co')).toContainText('+972 50 765 4321');
    await expect(deskRow(page, 'Sent Co').getByRole('button', { name: 'Contact Sent Co' })).toHaveText('Add phone');
  });

  await step('Try a number that is not a phone', async () => {
    await deskRow(page, 'Sent Co').getByRole('button', { name: 'Contact Sent Co' }).click();
    const drawer = page.getByRole('dialog', { name: 'Contact' });
    await expect(drawer).toContainText('sent@example.ps');
    await drawer.getByLabel('Phone number').fill('call me');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Check the number')).toBeVisible();
    expect(api.calls('PATCH', `/v1/clients/${SENT}`)).toHaveLength(0);
  });

  await step('Save a number', async () => {
    const drawer = page.getByRole('dialog', { name: 'Contact' });
    await drawer.getByLabel('Phone number').fill('+972 54 000 1111');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog', { name: 'Contact' })).toHaveCount(0);
    const [patch] = api.calls('PATCH', `/v1/clients/${SENT}`);
    expect(patch?.body).toEqual({ contactPhone: '+972 54 000 1111' });
    await expect(deskRow(page, 'Sent Co')).toContainText('+972 54 000 1111');
  });
});

/** MUT-1353: a calendar day as the portal writes it in English ("Feb 4, 2027", formatDay). */
const enDay = (day: string) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

test('The accountant gives a free trial while adding a client (pilot, then after the pilot)', { tag: '@portal.accountant-desk.trial-give' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], customers: [], prices: true, trialPolicy: { phase: 'pilot', maxDays: 60 } });
  const last60 = addDaysTo(jerusalemDay(), 59);

  await step('Open Add client while the pilot runs', async () => {
    await api.open(page, '/client-books');
    await page.getByRole('button', { name: 'Add client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByLabel('Client name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Café Nour');
    await dialog.getByLabel('Email', { exact: true }).fill('samer@cafenour.ps');
  });

  await step('Read the trial already on at 60 days, with its last day', async () => {
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await expect(dialog.getByRole('switch', { name: 'Free trial · Business' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByLabel('Days')).toHaveValue('60');
    await expect(dialog.getByText('Up to 60')).toBeVisible();
    await expect(dialog.getByText(`Ends ${enDay(last60)}`)).toBeVisible();
    await dialog.getByLabel('Days').fill('30');
    await expect(dialog.getByText(`Ends ${enDay(addDaysTo(jerusalemDay(), 29))}`)).toBeVisible();
    await dialog.getByLabel('Days').fill('60');
  });

  await step('Add the client and read the code', async () => {
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByTestId('desk-trial-given')).toHaveText(`Free Business trial until ${enDay(last60)}`);
    await expect(dialog.getByTestId('claim-code')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Take card' })).toHaveCount(0);
    expect(api.calls('POST', '/v1/accountant/customers')[0]?.body).toMatchObject({ trial: { days: 60 } });
    await dialog.getByRole('button', { name: 'Done' }).click();
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' });
    await expect(row).toContainText(`Trial until ${enDay(last60)}`);
    await expect(row.getByRole('button', { name: /Take card/ })).toHaveCount(0);
  });

  await step('Add a client after the pilot, choosing a plan', async () => {
    const after = new ClientBooksApi({ clients: [], customers: [], prices: true, trialPolicy: { phase: 'after', maxDays: 30 } });
    await after.open(page, '/client-books?newCustomer=true');
    const dialog = page.getByRole('dialog', { name: 'Add client' });
    await dialog.getByLabel('Client name').fill('Layla Saeed');
    await dialog.getByLabel('Business name').fill('Bakery');
    await dialog.getByLabel('Email', { exact: true }).fill('layla@bakery.ps');
    const plans = dialog.getByRole('radiogroup', { name: 'Plan' });
    await expect(plans.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(plans).toContainText('$12');
    await expect(dialog.getByText('These prices do not include VAT')).toBeVisible();
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByText('Choose a plan')).toBeVisible();
    await plans.getByRole('radio', { name: /^Pro/ }).check();
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog.getByTestId('desk-trial-given')).toContainText('Free Pro trial until');
    expect(after.calls('POST', '/v1/accountant/customers')[0]?.body).toMatchObject({ trial: { days: 30, plan: 'SOLO' } });
  });
});

test('The accountant changes a running trial’s length from the client’s drawer', { tag: '@portal.accountant-desk.trial-change' }, async ({ page, step }) => {
  const start = addDaysTo(jerusalemDay(), -5);
  const api = new ClientBooksApi({ customers: [{ ...CAFE_CUSTOMER, trial: { phase: 'pilot', tier: 'BUSINESS', startDay: start, days: 30, maxDays: 60, changeable: true } }], trialPolicy: { phase: 'pilot', maxDays: 60 } });
  await api.open(page, '/client-books');

  await step('Open a client on a trial from the desk', async () => {
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' });
    await expect(row).toContainText(`Trial until ${enDay(addDaysTo(start, 29))}`);
    await api.open(page, `/client-books?customer=${CAFE_USER}`);
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await expect(dialog.getByText('Free trial · Business')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Change length' })).toBeVisible();
  });

  await step('Change length to a longer trial', async () => {
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await dialog.getByRole('button', { name: 'Change length' }).click();
    await expect(dialog.getByText(`Up to 60 · Started ${enDay(start)}`)).toBeVisible();
    await dialog.getByLabel('Days').fill('45');
    await expect(dialog.getByText(`Ends ${enDay(addDaysTo(start, 44))}`)).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText(`Trial until ${enDay(addDaysTo(start, 44))}`)).toBeVisible();
    expect(api.calls('PUT', `/v1/accountant/customers/${CAFE_USER}/trial`)[0]?.body).toEqual({ days: 45 });
  });

  await step('Try more days than the cap', async () => {
    const dialog = page.getByRole('dialog', { name: 'Client' });
    await dialog.getByRole('button', { name: 'Change length' }).click();
    await dialog.getByLabel('Days').fill('61');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText('1 to 60 days')).toBeVisible();
    expect(api.calls('PUT', `/v1/accountant/customers/${CAFE_USER}/trial`)).toHaveLength(1);
  });
});


/** MUT-1408 (epic MUT-1400): the desk's search over the identifiers the list carries, and the full-ID lookup. */
const identity = (over: Partial<NonNullable<StubClient['identity']>> = {}) => ({ legalName: null, tradeName: null, businessType: 'COMPANY', companyNumber: null, idLast4: null, withholdingFileNumber: null, ...over });
const AMAL: StubClient = { profileId: 'a1111111-1111-4111-8111-111111111111', name: 'أمل للتصميم', ownerName: 'أحمد حداد', status: 'active', entriesThisMonth: 3, lastActivityAt: null, clientNumber: 204, identity: identity({ companyNumber: '515234567' }) };
const SAFA_GARAGE: StubClient = { profileId: 'b2222222-2222-4222-8222-222222222222', name: 'Safa Garage', ownerName: 'Samer Safa', status: 'active', entriesThisMonth: 1, lastActivityAt: null, clientNumber: 105, identity: identity({ businessType: 'LICENSED', idLast4: '6782' }), idNumber: '123456782' };
const searchApi = () => new ClientBooksApi({ clients: [AMAL, SAFA_GARAGE], customers: [], features: ['client_identity'] });
const box = (page: import('@playwright/test').Page) => page.getByPlaceholder('Client, document number, customer or amount');

test('The accountant types a client number and the desk shows that one row', { tag: '@portal.accountant-desk.desk-search-number' }, async ({ page, step }) => {
  const api = searchApi();
  await step('Open the desk with two clients that have numbers', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('table', { name: 'Client books' })).toBeVisible();
  });
  await step('Type 204 in the search box', async () => {
    await box(page).fill('204');
    const table = page.getByRole('table', { name: 'Client books' });
    await expect(table.getByRole('row')).toHaveCount(2);
    // MUT-1631: the number has its own column, so that cell is lit and no hint repeats it under the name
    await expect(table.locator('mark.hp-desk-hit')).toHaveText('204');
    await expect(page.getByTestId('desk-match-hint')).toHaveCount(0);
  });
});

test('Typing احمد finds the client whose owner is أحمد', { tag: '@portal.accountant-desk.desk-search-arabic-variant' }, async ({ page, step }) => {
  const api = searchApi();
  await step('Open the desk and type احمد', async () => {
    await api.open(page, '/client-books');
    await box(page).fill('احمد');
    await expect(page.getByRole('table', { name: 'Client books' }).getByRole('row')).toHaveCount(2);
    await expect(page.locator('mark.hp-desk-hit')).toHaveText('أحمد حداد');
  });
});

test('A full ID no loaded row holds is looked up on the server', { tag: '@portal.accountant-desk.desk-search-full-id' }, async ({ page, step }) => {
  const api = searchApi();
  await step('Open the desk and type a full 9-digit ID number', async () => {
    await api.open(page, '/client-books');
    await box(page).fill('123456782');
    await expect(page.getByRole('table', { name: 'Client books' })).toContainText('Safa Garage');
    expect(api.calls('GET', '/v1/clients').some((c) => c.query?.get('idNumber') === '123456782')).toBe(true);
    await box(page).fill('111111111');
    await expect(page.getByText('No client book matches “111111111”.')).toBeVisible();
  });
});

/**
 * MUT-1551 (epic MUT-1368, ADR-512 d3, wireframe A): an approved accountant names their office from the desk, and the
 * office's Team page (its settings page's Team section) lists each member with the clients they manage; staff see the list only.
 */
const OFFICE_TEAM = [
  { userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Omar Staff', role: 'BOOKKEEPER' as const },
  { userId: '99999999-9999-4999-8999-999999999999', name: 'Nour Haddad', role: 'OWNER' as const },
];

test('An accountant sets up their office from the desk and opens its Team', { tag: '@portal.accountant-desk.office-setup' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [], businessProfile: true, officeSetup: true });

  await step('Open Client books with no office yet', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByTestId('office-setup-open')).toBeVisible();
    await expect(page.getByTestId('office-team-open')).toHaveCount(0);
  });

  await step('Name a new office', async () => {
    await page.getByTestId('office-setup-open').click();
    await page.getByRole('radio', { name: 'New office' }).check();
    await page.getByRole('textbox', { name: 'Office name' }).fill('Dar Accounting');
    await page.getByTestId('office-setup-save').click();
    await expect.poll(() => api.calls('PUT', '/v1/accountant-office')[0]?.body).toEqual({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await expect(page.getByTestId('office-setup-open')).toHaveCount(0);
  });

  await step('Open the office Team from the desk', async () => {
    await page.getByTestId('office-team-open').click();
    await expect(page).toHaveURL(/\/firm$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    // MUT-2617: an owner is listed under Owners, above the other members
    const owners = page.getByRole('list', { name: 'Owners' });
    await expect(owners).toContainText('Nour Haddad');
    await expect(owners.getByTestId('member-client-count')).toHaveText('0 clients');
  });
});

test('The office Team shows each member’s managed clients; staff see the list only', { tag: '@portal.accountant-desk.office-team' }, async ({ page, step }) => {
  const managers = { '55555555-5555-4555-8555-555555555555': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
  const partner = new ClientBooksApi({ customers: [], businessProfile: true, office: { role: 'OWNER', members: OFFICE_TEAM, managers } });

  await step('Open the Team as a partner', async () => {
    await partner.open(page, '/client-books');
    await page.getByTestId('office-team-open').click();
    await expect(page.getByTestId('member-row').filter({ hasText: 'Omar Staff' }).getByTestId('member-client-count')).toHaveText('1 client');
    await expect(page.getByRole('list', { name: 'Owners' }).getByRole('listitem').filter({ hasText: 'Nour Haddad' }).getByTestId('member-client-count')).toHaveText('0 clients');
    await expect(page.getByRole('button', { name: 'Invite' })).toBeVisible();
  });

  await step('Open it as staff', async () => {
    const staff = new ClientBooksApi({ customers: [], businessProfile: true, office: { role: 'BOOKKEEPER', members: OFFICE_TEAM, managers } });
    await staff.open(page, '/client-books');
    await page.getByTestId('office-team-open').click();
    await expect(page.getByTestId('member-row')).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Invite' })).toHaveCount(0);
  });
});

/** MUT-2574 (ADR-395 d2): the owner's switch on the Team page, and what the staff member sees of a client's payroll before, with and after it. */
test('Office staff open clients’ payroll only while an office owner allows it', { tag: '@portal.accountant-desk.staff-payroll' }, async ({ page, step }) => {
  const OWNER_ID = '99999999-9999-4999-8999-999999999998';
  const allowed = new Set<string>();
  const payroll = new PayrollApi({ employees: [SAMER] });
  payroll.clientId = RANA.profileId;
  const as = (role: 'OWNER' | 'BOOKKEEPER') => {
    const members = [
      { userId: role === 'OWNER' ? OWNER_ID : QA_USER_ID, name: 'Omar Staff', role: 'BOOKKEEPER' as const },
      { userId: role === 'OWNER' ? QA_USER_ID : OWNER_ID, name: 'Nour Haddad', role: 'OWNER' as const },
    ];
    return new ClientBooksApi({ clients: [RANA], businessProfile: true, features: ['payroll'], office: { role, members, managers: { [RANA.profileId]: QA_USER_ID }, payrollStaff: allowed }, extend: (method, path, url, body) => payroll.respond(method, path, url, body) });
  };
  // Each stub signs its own person in as QA_USER_ID, so the staff member's id differs between the two views.
  const mirror = (on: boolean) => (on ? allowed.add(QA_USER_ID) : allowed.delete(QA_USER_ID));
  const desk = page.getByRole('table', { name: 'Client books' });
  const payslips = desk.getByRole('columnheader', { name: /payslip/i });
  const book = `/client-books/${RANA.profileId}`;

  await step('As staff, look for payroll on the desk and in the client’s book', async () => {
    await as('BOOKKEEPER').open(page, '/client-books');
    await expect(desk).toContainText(RANA.name);
    await expect(payslips).toHaveCount(0);
    await page.goto(`${book}?view=payroll`);
    await expect(page.getByRole('table', { name: 'Entries' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Payroll' })).toHaveCount(0);
  });

  await step('As the owner, turn it on for the staff member from the keyboard', async () => {
    const owner = as('OWNER');
    await owner.open(page, '/client-books');
    await page.getByTestId('office-team-open').click();
    const toggle = page.getByRole('switch', { name: 'Clients\' payroll' });
    await expect(toggle).toHaveCount(1);
    await expect(page.getByTestId('member-row').filter({ hasText: 'Omar Staff' }).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(owner.calls('PUT', `/v1/accountant-office/members/${OWNER_ID}/scope`)[0]?.body).toEqual({ payroll: true });
    mirror(true);
  });

  await step('As staff, open the payslip count and the client’s employees', async () => {
    await as('BOOKKEEPER').open(page, '/client-books');
    await expect(payslips).toBeVisible();
    await page.goto(`${book}?view=payroll`);
    await expect(page.getByRole('radio', { name: 'Payroll' })).toBeChecked();
    await expect(page.getByText('Samer Haddad').first()).toBeVisible();
  });

  await step('As the owner in Arabic, dark and at phone width, turn it off', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize(PHONE);
    await as('OWNER').open(page, '/client-books', 'ar');
    await page.getByTestId('office-team-open').click();
    const toggle = page.getByRole('switch', { name: 'رواتب العملاء' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expectNoHorizontalOverflow(page);
    await expectOnlyKnownAxeViolations(page, 'portalSignedIn');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    mirror(false);
  });

  await step('As staff, payroll is gone from the book', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await as('BOOKKEEPER').open(page, `${book}?view=payroll`, 'en');
    await expect(page.getByRole('table', { name: 'Entries' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Payroll' })).toHaveCount(0);
  });
});

/** MUT-1631, tried for the release (30 Dec). */
test('The identity desk shows No., Client, Type, ID / Company no., Withholding file and Phone only', { tag: '@portal.accountant-desk.desk-identity-columns' }, async ({ page, step }) => {
  const api = searchApi();
  const table = page.getByRole('table', { name: 'Client books' });
  await step('Open the desk with client identity on: the six columns, and no Invoices, Receipts, Contact or Last filed', async () => {
    await api.open(page, '/client-books');
    for (const name of ['No.', 'Client', 'Type', 'ID / Company no.', 'Withholding file', 'Phone']) await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
    for (const name of ['Invoices', 'Receipts', 'Contact', 'Last filed']) await expect(table.getByRole('columnheader', { name, exact: true })).toHaveCount(0);
  });
  await step('Search a client number, then a company number: the matching cell is lit and no hint repeats it under the name', async () => {
    await box(page).fill('204');
    await expect(table.locator('mark.hp-desk-hit')).toHaveText('204');
    await expect(page.getByTestId('desk-match-hint')).toHaveCount(0);
    await box(page).fill('515234567');
    await expect(table.locator('mark.hp-desk-hit')).toHaveText('515234567');
    await expect(page.getByTestId('desk-match-hint')).toHaveCount(0);
  });
  await step('Open the client’s details: the drawer shows the line of business', async () => {
    await box(page).fill('');
    await page.route('**/v1/clients/' + AMAL.profileId + '/tax-identity', (route) => route.fulfill({ json: { legalName: 'أمل للتصميم', tradeName: null, businessType: 'COMPANY', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: '515234567', idNumber: null, withholdingFileNumber: null, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 1, warnings: [], changedByClient: [] } }));
    await table.getByRole('row').filter({ hasText: '515234567' }).getByRole('button', { name: /details|أمل/i }).first().click();
    await expect(page.getByTestId('client-drawer')).toContainText('Line of business');
    await expect(page.getByTestId('client-drawer')).toContainText('Services');
  });
});
