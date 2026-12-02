import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { expectOnlyKnownAxeViolations } from '../../support/axe';
import { CAFE_CUSTOMER, CAFE_USER, CARD_CUSTOMER, ClientBooksApi, NEW_CODE, type StubClient, type StubVat } from '../../support/clientBooksApi';

/**
 * MUT-768 (epic MUT-762, accountant channel): the accountant's customers on the Client books desk, over an in-memory
 * API that answers the way MUT-764 to MUT-767's routes do. Add customer and its code, the Customer drawer (new code,
 * change email), Take card with Stripe as a stub page, and a customer who claims while the drawer is open.
 */

const PHONE = { width: 375, height: 812 };
const spoken = (code: string) => code.split('').join(' ');

test('An approved accountant adds a customer and gets the code to say out loud', { tag: '@portal.accountant-desk.add' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], customers: [] });

  await step('Open the desk with no clients', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('heading', { name: 'No clients yet' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add customer' }).first()).toBeVisible();
  });

  await step('Add a customer with the five fields', async () => {
    await page.getByRole('button', { name: 'Add customer' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add customer' });
    await dialog.getByLabel('Customer name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Café Nour');
    await dialog.getByLabel('Email').fill('Samer@CafeNour.ps');
    await dialog.getByLabel('Language of the mail').selectOption('en');
    await expect(dialog.getByLabel('Country')).toHaveValue('PS');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  });

  await step('Read the code and where the link went, then Done', async () => {
    const dialog = page.getByRole('dialog', { name: 'Add customer' });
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
    await expectNoHorizontalOverflow(page, 'Add customer, Arabic, 375');
  });
});

test('A new code and a changed email, from the Customer drawer', { tag: '@portal.accountant-desk.code' }, async ({ page, step }) => {
  // A locked code: the row's one action is New code (an unlocked, unpaid one offers Take card).
  const api = new ClientBooksApi({ customers: [{ ...CAFE_CUSTOMER, state: 'code_locked' }] });
  await api.open(page, '/client-books');

  await step('Open an unclaimed customer from its row', async () => {
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Café Nour' });
    await row.getByRole('button', { name: /New code/ }).click();
    await expect(page).toHaveURL(new RegExp(`customer=${CAFE_USER}`));
    const dialog = page.getByRole('dialog', { name: 'Customer' });
    for (const name of ['Resend link', 'New code', 'Change email', 'Take card']) await expect(dialog.getByRole('button', { name })).toBeVisible();
  });

  await step('Make a new code', async () => {
    const dialog = page.getByRole('dialog', { name: 'Customer' });
    await dialog.getByRole('button', { name: 'New code' }).click();
    await expect(dialog.getByTestId('claim-code')).toHaveAttribute('aria-label', spoken(NEW_CODE));
    await expect(dialog.getByText('Link sent to samer@cafenour.ps')).toBeVisible();
  });

  await step('Change the email and confirm', async () => {
    const dialog = page.getByRole('dialog', { name: 'Customer' });
    await dialog.getByRole('button', { name: 'Change email' }).click();
    await expect(dialog.getByText('Old link and code stop working.')).toBeVisible();
    await dialog.getByLabel('New email').fill('New@CafeNour.ps');
    await dialog.getByRole('button', { name: 'Change', exact: true }).click();
    await expect(dialog.getByText('Link sent to new@cafenour.ps')).toBeVisible();
    expect(api.calls('PUT', `/v1/accountant/customers/${CAFE_USER}/email`)[0]?.body).toEqual({ email: 'new@cafenour.ps' });
  });
});

test('Take card collects the plan and address, leaves for Stripe, and the row turns Active', { tag: '@portal.accountant-desk.take-card' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER, CARD_CUSTOMER], prices: true });
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Stripe Checkout (QA)</title>' }));
  await api.open(page, '/client-books');
  const deskUrl = page.url();
  const rowOf = (name: string) => page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: name });
  const dialog = page.getByRole('dialog', { name: 'Customer' });

  await step('Open Take card from a customer who has not claimed yet', async () => {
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

  await step('Fill plan, payment, customer type, country and address', async () => {
    await dialog.getByLabel('Payment').selectOption('year');
    await dialog.getByLabel('Customer type').selectOption('business');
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
  const dialog = page.getByRole('dialog', { name: 'Add customer' });

  await step('Add a customer', async () => {
    await page.getByRole('button', { name: 'Add customer' }).first().click();
    await dialog.getByLabel('Customer name').fill('Samer Haddad');
    await dialog.getByLabel('Business name').fill('Café Nour');
    await dialog.getByLabel('Email').fill('samer@cafenour.ps');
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

test("A customer who claims while the drawer is open loses the setup actions", { tag: '@portal.accountant-desk.claimed' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ customers: [CAFE_CUSTOMER] });
  await api.open(page, `/client-books?customer=${CAFE_USER}`);
  const dialog = page.getByRole('dialog', { name: 'Customer' });

  await step("Open an unclaimed customer's drawer", async () => {
    await expect(dialog.getByRole('button', { name: 'New code' })).toBeVisible();
  });

  await step('The customer claims the account', async () => {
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

  await step('The desk with its customers passes axe', async () => {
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

  await step('Add customer: the code pane takes focus at its heading and the code is read digit by digit', async () => {
    await page.getByRole('button', { name: 'Add customer' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add customer' });
    await dialog.getByLabel('Customer name').fill('Layla Mansour');
    await dialog.getByLabel('Business name').fill('Layla Studio');
    await dialog.getByLabel('Email').fill('layla@studio.ps');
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
    await expect(page.getByRole('dialog', { name: 'Add customer' })).toHaveCount(0);
  });

  await step('Back from Stripe, Activating and then Active are said in a polite live region', async () => {
    const row = table.getByRole('row').filter({ hasText: 'Café Nour' });
    await row.getByRole('button', { name: /Take card/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Customer' });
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
    for (const name of ['Client', 'Contact', 'Last filed', 'Status', 'Invoices', 'Receipts']) await expect(table.getByRole('columnheader', { name })).toBeVisible();
    await expect(deskRow(page, 'Late Co')).toContainText('Waiting for documents');
    await expect(deskRow(page, 'Late Co')).toContainText('Late 5d');
    await expect(deskRow(page, 'Soon Co')).toContainText('Due in 3d');
    await expect(deskRow(page, 'Soon Co')).toContainText("2 can't claim");
    await expect(deskRow(page, 'Sent Co')).toContainText('Client sent everything');
    await expect(deskRow(page, 'Filed Co')).toContainText('Jul – Aug 2026');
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

  await step('Read the Contact column', async () => {
    await expect(deskRow(page, 'Late Co')).toContainText('late@example.ps');
    await expect(deskRow(page, 'Late Co')).toContainText('+972 52 111 2222');
    await expect(deskRow(page, 'Soon Co')).toContainText('+972 50 765 4321');
    await expect(deskRow(page, 'Sent Co').getByRole('button', { name: 'Contact Sent Co' })).toHaveText('Add phone');
  });

  await step('Try a number that is not a phone', async () => {
    await deskRow(page, 'Sent Co').getByRole('button', { name: 'Contact Sent Co' }).click();
    const drawer = page.getByRole('dialog', { name: 'Contact' });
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
