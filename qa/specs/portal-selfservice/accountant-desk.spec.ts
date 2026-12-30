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
