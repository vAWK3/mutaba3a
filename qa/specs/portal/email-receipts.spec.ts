import { test, expect } from '../../support/qa';
import { GRID_VIEWPORT } from '../../support/portal';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { ADDRESS, PROFILE, ReceiptEmailApi, accountEmail, arrival, verifiedSender } from '../../support/receiptEmailApi';

/**
 * MUT-1075 (epic MUT-1067, layout B "Where receipts land"): the Receipts strip, its drawer, the email source on receipts
 * and the verification link's page, over MUT-1072/1073's routes in an in-memory API.
 */

const RECEIPTS = `/p/${PROFILE}/expenses/receipts`;
const PHONE = { width: 375, height: 812 };

test('A paid person sees the strip on Receipts and opens the drawer with the address, their addresses and Recent emails', { tag: '@portal.email-receipts.drawer' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = new ReceiptEmailApi({
    used: 12,
    cap: 50,
    senders: [accountEmail(), verifiedSender(2, 'shop@example.com')],
    arrivals: [arrival(1), arrival(2, { outcome: 'duplicate' })],
  });

  await step('Open Receipts: the strip reads last received and this month’s count', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.getByRole('button', { name: /Receipts by email, Last received .* · 12 of 50 this month, open/ })).toBeVisible();
  });

  await step('The receipt that came by email says so on its card', async () => {
    await expect(page.getByRole('link', { name: 'Open invoice-1182.pdf' }).getByTitle('From email')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open invoice-1182.pdf' })).not.toContainText('From email');
    await expect(page.getByRole('link', { name: 'Open scan.pdf' }).getByTitle('From email')).toHaveCount(0);
  });

  await step('Press the strip: the drawer opens on the address', async () => {
    await page.getByRole('button', { name: /Receipts by email, Last received/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.getByLabel('Receipts address')).toHaveValue(ADDRESS);
    await expect(drawer.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(page).toHaveURL(/emailReceipts=true/);
  });

  await step('Your addresses show the account email and the added one, both verified', async () => {
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.getByText('nour@office.ps')).toBeVisible();
    await expect(drawer.getByText('Account email')).toBeVisible();
    await expect(drawer.getByText('shop@example.com')).toBeVisible();
    await expect(drawer.getByText('Verified')).toHaveCount(2);
  });

  await step('Recent emails lists what each forward added', async () => {
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.getByText('Order 1')).toBeVisible();
    await expect(drawer.getByText('To review')).toBeVisible();
    await expect(drawer.getByText('Already here')).toBeVisible();
  });
});

test('Before the first email Receipts shows the card with its art; dismissing it collapses it to the line on every device', { tag: '@portal.email-receipts.intro-card' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ lastReceivedAt: null, used: 0 });

  await step('Open Receipts: the card says what it is and where mail lands, with its art', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.locator('[data-strip="card"]')).toBeVisible();
    await expect(page.getByText('Just forward.')).toBeVisible();
    await expect(page.getByText('Lands in To review.')).toBeVisible();
    await expect(page.locator('[data-strip="card"] [data-scene="email-in"]')).toBeVisible();
  });

  await step('Press the close: the server is told and the card becomes the one line', async () => {
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByText('0 of 50 this month')).toBeVisible();
    await expect(page.locator('[data-strip="card"]')).toHaveCount(0);
    expect(api.calls('POST', '/v1/receipt-email/intro-seen')).toHaveLength(1);
  });

  await step('Open it again, as from another device: the card stays gone', async () => {
    await page.goto('about:blank');
    await api.open(page, RECEIPTS);
    await expect(page.getByText('0 of 50 this month')).toBeVisible();
    await expect(page.locator('[data-strip="card"]')).toHaveCount(0);
  });
});

test('The drawer has an account switch: off, the strip and the You row say Off; on again, the count returns', { tag: '@portal.email-receipts.switch' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ used: 12, cap: 50 });
  const drawer = page.getByRole('dialog', { name: 'Receipts by email' });

  await step('Open the drawer and turn Receive by email off', async () => {
    await api.open(page, RECEIPTS);
    await page.getByRole('button', { name: /Receipts by email, Last received/ }).click();
    await expect(drawer.getByRole('switch', { name: 'Receive by email' })).toHaveAttribute('aria-checked', 'true');
    await drawer.getByRole('switch', { name: 'Receive by email' }).click();
    await expect(drawer.getByRole('switch', { name: 'Receive by email' })).toHaveAttribute('aria-checked', 'false');
    expect(api.calls('PUT', '/v1/receipt-email/enabled')[0]!.body).toEqual({ enabled: false });
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('[data-strip="off"]')).toContainText('Off');
  });

  await step('It stays off after a reload, and the You row says Off', async () => {
    await page.goto('about:blank');
    await api.open(page, RECEIPTS);
    await expect(page.locator('[data-strip="off"]')).toBeVisible();
    await api.open(page, `/p/${PROFILE}/settings/ways`);
    await expect(page.getByRole('button', { name: /Receipts by email/ })).toContainText('Off');
  });

  await step('Turn it on again: the strip shows the count', async () => {
    await api.open(page, RECEIPTS);
    await page.getByRole('button', { name: /Receipts by email, Off/ }).click();
    await drawer.getByRole('switch', { name: 'Receive by email' }).click();
    expect(api.calls('PUT', '/v1/receipt-email/enabled').at(-1)!.body).toEqual({ enabled: true });
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('button', { name: /Receipts by email, Last received .* · 12 of 50 this month, open/ })).toBeVisible();
  });
});

test('The email-in icon marks the strip line, the drawer header and the Settings › Ways to log row', { tag: '@portal.email-receipts.icon' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ used: 12, cap: 50 });
  const envelope = '[data-part="envelope"]';

  await step('The strip line carries the icon', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.locator(`[data-strip="line"] ${envelope}`)).toBeVisible();
  });

  await step('The drawer title carries it, hidden from screen readers', async () => {
    await page.getByRole('button', { name: /Receipts by email, Last received/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.locator(`.drawer-title-icon[aria-hidden="true"] ${envelope}`)).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
  });

  await step('The Settings › Ways to log row carries it', async () => {
    await api.open(page, `/p/${PROFILE}/settings/ways`);
    await expect(page.getByRole('button', { name: /Receipts by email/ }).locator(`.hp-you-row-icon[aria-hidden="true"] ${envelope}`)).toBeVisible();
  });
});

test.describe(() => {
  // Receipts' own To review tab: what `review_inbox` off still serves
  test.use({ releaseSwitches: false });

  test('With nothing to review a paid person sees their receipts address under the empty line', { tag: '@portal.email-receipts.empty-address' }, async ({ page, step }) => {
    const api = new ReceiptEmailApi({ emptyList: true });
    await step('Open Receipts with nothing to review', async () => {
      await api.open(page, RECEIPTS);
      await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
      await expect(page.getByLabel('Receipts address').last()).toHaveValue(ADDRESS);
    });
  });
});

test('Adding an address sends a link and shows it waiting; an address on another account is refused without naming it', { tag: '@portal.email-receipts.add-sender' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ taken: ['taken@example.com'] });
  const drawer = page.getByRole('dialog', { name: 'Receipts by email' });

  await step('Open the drawer from Settings › Ways to log', async () => {
    await api.open(page, `/p/${PROFILE}/settings/ways?emailReceipts=true`);
    await expect(drawer).toBeVisible();
  });

  await step('Add an address: the link is sent and the row waits for confirmation', async () => {
    await drawer.getByRole('button', { name: 'Add address' }).click();
    await drawer.getByRole('textbox', { name: 'Email' }).fill('new@example.com');
    await drawer.getByRole('button', { name: 'Send link', exact: true }).click();
    await expect(drawer.getByText('Link sent to new@example.com')).toBeVisible();
    expect(api.calls('POST', '/v1/receipt-email/senders')[0]!.body).toMatchObject({ email: 'new@example.com', profileId: PROFILE });
    await expect(drawer.getByText('Waiting for confirmation')).toBeVisible();
    await expect(drawer.getByText('Verify this address first, then resend from Gmail.')).toBeVisible();
  });

  await step('An address another account already receives from is refused', async () => {
    await drawer.getByRole('button', { name: 'Add address' }).click();
    await drawer.getByRole('textbox', { name: 'Email' }).fill('taken@example.com');
    await drawer.getByRole('button', { name: 'Send link', exact: true }).click();
    await expect(drawer.getByRole('alert')).toHaveText('This address is already on another account.');
  });
});

test('Removing an address waits for Undo; Undo keeps it', { tag: '@portal.email-receipts.remove-undo' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ senders: [accountEmail(), verifiedSender(2, 'shop@example.com')] });
  const drawer = page.getByRole('dialog', { name: 'Receipts by email' });

  await step('Press Remove on an added address: it leaves the list with an Undo toast', async () => {
    await api.open(page, `/p/${PROFILE}/settings/ways?emailReceipts=true`);
    await drawer.getByRole('listitem').filter({ hasText: 'shop@example.com' }).getByRole('button', { name: 'Remove' }).click();
    await expect(drawer.getByText('shop@example.com')).toHaveCount(0);
    await expect(page.getByText('shop@example.com removed')).toBeVisible();
  });

  await step('Undo brings it back and nothing was sent', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(drawer.getByText('shop@example.com')).toBeVisible();
    expect(api.log.filter((c) => c.method === 'DELETE')).toHaveLength(0);
  });

  await step('The account email has no Remove', async () => {
    await expect(drawer.getByRole('listitem').filter({ hasText: 'nour@office.ps' }).getByRole('button', { name: 'Remove' })).toHaveCount(0);
  });
});

test('At the cap the strip says so and held mail waits for the 1st', { tag: '@portal.email-receipts.held-cap' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ used: 50, cap: 50, arrivals: [arrival(1, { outcome: 'held', releasesOn: '2027-01-01' })] });

  await step('The strip counts the held email and the day it files', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.getByRole('button', { name: /Receipts by email, 1 held until .*, open/ })).toBeVisible();
  });

  await step('The drawer shows the held row with its day', async () => {
    await page.getByRole('button', { name: /1 held until/ }).click();
    await expect(page.getByRole('dialog', { name: 'Receipts by email' }).getByText(/^Held until/)).toBeVisible();
  });
});

test('On Starter the strip is gone and Settings says "On paid plans" with See plans', { tag: '@portal.email-receipts.starter' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = new ReceiptEmailApi({ starter: true });

  await step('Receipts shows no strip', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Receipts by email/ })).toHaveCount(0);
  });

  await step('Settings › Ways to log has the one row', async () => {
    await api.open(page, `/p/${PROFILE}/settings/ways`);
    await expect(page.getByRole('button', { name: /Receipts by email On paid plans/ })).toBeVisible();
    await page.getByRole('button', { name: /Receipts by email/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Receipts by email' });
    await expect(drawer.getByText('On paid plans')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'See plans' })).toBeVisible();
  });
});

test('Where the feature is off the strip and the row are not there', { tag: '@portal.email-receipts.off' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = new ReceiptEmailApi({ off: true });
  await step('Neither Receipts nor Settings › Ways to log shows receipts by email', async () => {
    await api.open(page, RECEIPTS);
    await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Receipts by email/ })).toHaveCount(0);
    await api.open(page, `/p/${PROFILE}/settings/ways`);
    await expect(page.locator('nav.hp-settings-list a[href*="/settings/ways"]')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: /Receipts by email/ })).toHaveCount(0);
  });
});

test('The verification link confirms in one tap and each dead state says one line', { tag: '@portal.email-receipts.verify-link' }, async ({ page, step }) => {
  await step('A good link confirms and drops the token from the URL', async () => {
    const api = new ReceiptEmailApi({ verify: 'confirmed' });
    await api.open(page, '/verify-sender#t=goodtoken', 'en', false);
    await expect(page.getByRole('heading', { name: 'Confirmed · shop@example.com → Nour Studio' })).toBeVisible();
    expect(api.calls('POST', '/v1/receipt-email/verify')[0]!.body).toMatchObject({ token: 'goodtoken' });
    await expect(page).toHaveURL(/\/verify-sender$/);
  });

  for (const [verify, line] of [
    ['already', 'This address is already confirmed.'],
    ['expired', 'This link has expired. Ask for a new one in the app.'],
    ['in_use', 'This address is already on another account.'],
    ['dead', 'This link is no longer active'],
  ] as const) {
    await step(`A ${verify} link says: ${line}`, async () => {
      const api = new ReceiptEmailApi({ verify });
      // A new document each time: only the #fragment differs, which would not reload the page.
      await page.goto('about:blank');
      await api.open(page, '/verify-sender#t=sometoken', 'en', false);
      await expect(page.getByRole('heading', { name: line })).toBeVisible();
    });
  }
});

test('Arabic mirrors the strip and the drawer with no horizontal overflow at 375 px', { tag: '@portal.email-receipts.arabic' }, async ({ page, step }) => {
  const api = new ReceiptEmailApi({ senders: [accountEmail()], arrivals: [arrival(1)] });
  await step('Open Receipts in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, RECEIPTS, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('button', { name: /الإيصالات بالبريد، آخر رسالة/ })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Receipts strip, Arabic, 375');
  });
  await step('The drawer reads in Arabic', async () => {
    await page.getByRole('button', { name: /الإيصالات بالبريد، آخر رسالة/ }).click();
    const drawer = page.getByRole('dialog', { name: 'الإيصالات بالبريد' });
    await expect(drawer.getByRole('heading', { name: 'عناوينك' })).toBeVisible();
    await expect(drawer.getByText('آخر الرسائل')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Receipts by email drawer, Arabic, 375');
  });
});

test('A receipt from email carries one icon that says where it came from and opens the original email', { tag: '@portal.email-receipts.original-email' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = new ReceiptEmailApi({});

  await step('Open the review of the receipt that came by email: one icon beside the From line, labelled with where it was filed from', async () => {
    await api.open(page, `${RECEIPTS}/66666661-6666-4666-8666-666666666666`);
    const icon = page.getByTestId('receipt-original-email-open');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('aria-label', 'Filed from your email');
    await expect(page.getByText('Filed from your email', { exact: true })).toHaveCount(0);
    await icon.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Filed from your email');
  });

  await step('Press the icon: the original email takes the preview pane', async () => {
    await page.getByTestId('receipt-original-email-open').click();
    await expect(page.getByTestId('receipt-original-email')).toBeVisible();
    await expect(page.frameLocator('iframe[title="Original email"]').getByText('Order 1182')).toBeVisible();
    expect(api.calls('GET', '/v1/receipts/66666661-6666-4666-8666-666666666666/original-email')).toHaveLength(1);
  });

  await step('Press Back: the receipt file is shown again', async () => {
    await page.getByTestId('receipt-original-back').click();
    await expect(page.getByTestId('receipt-original-email')).toHaveCount(0);
    await expect(page.locator('.hp-receipt-preview')).toBeVisible();
  });

  await step('The uploaded receipt has no icon', async () => {
    await api.open(page, `${RECEIPTS}/66666662-6666-4666-8666-666666666666`);
    await expect(page.locator('.hp-receipt-review')).toBeVisible();
    await expect(page.getByTestId('receipt-original-email-open')).toHaveCount(0);
  });
});

/** MUT-1419: the ways to log an expense, on the empty Expenses page and as the first step of New expense. */
test('An empty Expenses page and a new expense show every way to log: type it, scan with the phone, send by email', { tag: '@portal.expenses.empty-ways' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const api = new ReceiptEmailApi({ emptyList: true });
  const ways = page.getByRole('list', { name: 'Ways to log an expense' });

  await step('Open Expenses with nothing logged: three ways, the QR beside the phone one, the address with Copy', async () => {
    await api.open(page, `/p/${PROFILE}/expenses?view=receipts`);
    await expect(ways.getByRole('listitem')).toHaveCount(3);
    await expect(ways.getByTestId('way-scan').locator('.hp-way-qr svg')).toBeVisible();
    await expect(ways.getByLabel('Receipts address')).toHaveValue(ADDRESS);
    await expect(ways.getByRole('button', { name: 'Copy' })).toBeVisible();
  });

  await step('Choose Type it: the Record expense drawer opens on its form', async () => {
    await ways.getByTestId('way-type').click();
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await expect(drawer.getByLabel('Amount')).toBeVisible();
  });

  await step('Close it and start a new expense again: it starts on the three ways, and Type it continues into the form', async () => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Record expense' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'Record expense' });
    await expect(drawer.getByTestId('way-scan')).toBeVisible();
    await drawer.getByTestId('way-type').click();
    await expect(drawer.getByLabel('Amount')).toBeVisible();
  });

  await step('At phone width the phone way is not offered', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('way-scan')).toHaveCount(0);
  });
});
