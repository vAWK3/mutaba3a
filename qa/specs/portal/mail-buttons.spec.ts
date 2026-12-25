import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office, signedOutServer } from '../../support/portal';
import { FakeApi, uid } from '../../support/portalApi';

/**
 * MUT-2552: the buttons in our mails. Each address here is one a mail carries, some of them in mails sent long before the
 * page existed, so the spec opens the address itself.
 */
const QUOTE = uid(0xd0, 500);
const world = () =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['quotes'],
    documentFeatures: { actions: true },
    issuedDocs: { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: customer(0).id, customerName: 'Al-Nour Development', gross: '0.00', documentDate: '2026-12-20', lines: [{ description: 'Brand identity', unitPrice: '4000.00' }] }] },
  });

test('Buttons in mails open what they name', { tag: '@portal.signin.mail-buttons' }, async ({ page, step }) => {
  const api = world();
  const drawer = (name: string | RegExp) => page.getByRole('dialog', { name });

  await step('Open the monthly receipt limit mail: Billing opens', async () => {
    await api.open(page, '/plans');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?billing=true`));
    await expect(drawer('Billing')).toBeVisible();
  });

  await api.stub('**/v1/receipt-email', (route) =>
    route.fulfill({ json: { address: 'receipts@mtb3a.cloud', senders: [], maxSenders: 10, available: true, month: { used: 0, cap: 50, resetsOn: '2027-01-01' }, lastReceivedAt: null, gmailConfirmations: [], introSeen: true, enabled: true } }));

  await step('Open the Gmail forwarding mail: Receipts by email opens', async () => {
    await page.goto('/expenses/receipts');
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}\\?emailReceipts=true`));
  });

  await step('Press Log an expense in the daily reminder: the form opens', async () => {
    await page.goto('/capture');
    await expect(drawer('Record expense')).toBeVisible();
  });

  await step('Press Set a new password in a security alert: Change password opens', async () => {
    await page.goto('/recover');
    await expect(drawer('Change password')).toBeVisible();
  });

  await step('Open the quote from an older mail: its own page opens', async () => {
    await page.goto(`/p/${OFFICE_A}/documents?open=${QUOTE}`);
    await expect(page).toHaveURL(new RegExp(`/documents/issued/${QUOTE}`));
    await expect(page.getByTestId('issued-doc-title')).toContainText('Quote');
  });
});

test('Signed out, a mail button asks to sign in and keeps the address', { tag: '@portal.signin.mail-buttons' }, async ({ page, step }) => {
  await step('Open the receipt limit mail signed out', async () => {
    await signedOutServer(page, 'en');
    await page.goto('/plans');
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fplans/);
  });
});
