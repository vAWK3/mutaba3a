import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { openYou } from '../../support/you';

/** MUT-2319 (epic MUT-2316, ADR-724): Product news is the marketing email consent; its switch off sticks. */

test('The Product news switch (the marketing email consent) turns off and stays off after a reload', { tag: '@portal.mailprefs.marketing-consent' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: {} });

  await step('Open You > Notifications: Product news is on', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'true');
  });

  await step('Turn it off: it sends its own change and reads Unsubscribed', async () => {
    await page.getByRole('switch', { name: /^Product news/ }).click();
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('main').getByText('Unsubscribed')).toBeVisible();
    expect(api.calls('PUT', /^\/v1\/me\/mail-prefs$/).map((c) => c.body)).toEqual([{ category: 'productNews', on: false }]);
  });

  await step('Reload: it is still off', async () => {
    await page.reload();
    await expect(page.getByRole('switch', { name: /^Product news/ })).toHaveAttribute('aria-checked', 'false');
  });
});
