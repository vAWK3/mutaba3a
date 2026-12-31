import { test, expect } from '../../support/qa';
import { api, businessSharedWith, daytimeZone, makePerson } from '../../support/accountantMessagesApi';
import { SIGNUP_PASSWORD, chooseLanguage, liveState, signInThroughForm } from '../../support/selfService';

/** MUT-1412 on the live dev API: the client changes a registration value, the accountant's desk marks it until they open the client. */

test('A registration value the client changed shows a dot on the desk and is cleared once the accountant opens the client', { tag: '@portal-selfservice.accountant-desk.client-changed-by-client' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const accountant = await makePerson('desk-acct', 'Hadi Khatib', 'en', zone);
  const owner = await makePerson('desk-owner', 'Nour Haddad', 'en', zone);
  const business = await businessSharedWith(owner, accountant, 'Haddad Studio', zone);
  const table = page.getByRole('table', { name: 'Client books' });
  const dot = table.getByLabel('Changed by client').or(table.getByText('Changed by client'));

  await step('As the owner, change the withholding file number', async () => {
    const before = await fetch(`${liveState().origin}/v1/profiles/${business}/tax-identity`, { headers: { cookie: owner.cookie } });
    const { version } = (await before.json()) as { version: number };
    const saved = await fetch(`${liveState().origin}/v1/profiles/${business}/tax-identity`, {
      method: 'PUT',
      headers: { cookie: owner.cookie, origin: liveState().origin, 'content-type': 'application/json', ...(version ? { 'if-match': String(version) } : {}) },
      body: JSON.stringify({ businessType: 'COMPANY', withholdingFileNumber: '937123452' }),
    });
    expect(saved.status, await saved.clone().text()).toBe(200);
  });
  await step('As the accountant, open the desk: the client’s withholding file carries the "Changed by client" dot', async () => {
    await chooseLanguage(page, 'en');
    await signInThroughForm(page, accountant.email, SIGNUP_PASSWORD, 'en');
    await expect(page).toHaveURL(/\/(p|client-books)/);
    await page.goto('/client-books');
    await expect(table).toContainText('937123452');
    await expect(dot.first()).toBeVisible();
  });
  await step('Open the client: the drawer shows the same label beside the field', async () => {
    await table.getByRole('button', { name: /^Open details of/ }).first().click();
    await expect(page.getByTestId('client-changed-withholding_file')).toHaveText('Changed by client');
    await expect.poll(async () => ((await api(accountant, 'GET', `/v1/clients/${business}/tax-identity`)) as { changedByClient: string[] }).changedByClient).toEqual([]);
  });
  await step('Load the desk again: the dot is gone', async () => {
    await page.goto('/client-books');
    await expect(table).toContainText('937123452');
    await expect(dot).toHaveCount(0);
  });
});

// ADR-785: office setup asks for no billing address (filed for after this release), so Home asks the office's owner.
test('After setting up an office, Home asks its owner to confirm billing details, and not again once answered', { tag: '@portal-selfservice.accountant-desk.office-billing-prompt' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const accountant = await makePerson('office-acct', 'Hadi Khatib', 'en', zone);
  const owner = await makePerson('office-client', 'Nour Haddad', 'en', zone);
  await businessSharedWith(owner, accountant, 'Haddad Studio', zone);
  // Only an operator-approved accountant is offered the office setup.
  const approved = await fetch(`${liveState().origin}/admin/v1/users/${accountant.id}/accountant-provisioning`, {
    method: 'PUT',
    headers: { 'x-admin-token': liveState().adminToken, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(approved.status, 'approve the accountant').toBe(200);
  await page.context().addCookies([{ name: 'mut_session', value: accountant.cookie.slice('mut_session='.length), url: liveState().origin }]);
  const notice = page.getByTestId('billing-address-notice');
  let office = '';
  const home = async () => {
    await page.goto(`/p/${office}`);
    await page.getByRole('navigation', { name: 'Sections', exact: true }).waitFor();
    const usage = page.getByRole('button', { name: "Don't share" });
    if (await usage.isVisible()) await usage.click();
  };

  await step('Set up a new office from Client books', async () => {
    await page.goto('/client-books');
    await page.getByTestId('office-setup-open').click();
    await page.getByRole('radio', { name: 'New office' }).check();
    await page.getByRole('textbox', { name: 'Office name' }).fill('Dar Accounting');
    const saved = page.waitForResponse((r) => r.url().endsWith('/v1/accountant-office') && r.request().method() === 'PUT');
    await page.getByTestId('office-setup-save').click();
    office = ((await (await saved).json()) as { office: { profileId: string } }).office.profileId;
  });

  await step('Open the office Home: billing details to confirm', async () => {
    await home();
    await expect(notice).toContainText('Confirm billing details');
  });

  await step('Confirm them', async () => {
    await notice.getByRole('button', { name: 'Confirm' }).click();
    const drawer = page.getByRole('dialog', { name: 'Confirm billing details' });
    await drawer.getByRole('combobox', { name: /Country/ }).selectOption('IL');
    await drawer.getByLabel(/Legal name/).fill('Dar Accounting Ltd.');
    await drawer.getByLabel(/^Address/).fill('Main St 1');
    await drawer.getByLabel(/City/).fill('Nazareth');
    await drawer.getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer).toHaveCount(0);
  });

  await step('Open Home again: it does not ask', async () => {
    await home();
    await expect(notice).toHaveCount(0);
  });
});
