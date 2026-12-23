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

test('The Weekly guide switch sits under Marketing email, stays off after a reload and folds away with it', { tag: '@portal.mailprefs.weekly-guide-switch' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: { weeklyGuide: true } });
  const guide = page.getByRole('switch', { name: /^Weekly guide/ });
  const marketing = page.getByRole('switch', { name: /^Marketing email/ });

  await step('Open You > Notifications: Weekly guide is on under Marketing email', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    await expect(marketing).toHaveAttribute('aria-checked', 'true');
    await expect(guide).toHaveAttribute('aria-checked', 'true');
  });

  await step('Turn Weekly guide off, then reload: it is still off and Marketing email still on', async () => {
    await guide.click();
    await expect(guide).toHaveAttribute('aria-checked', 'false');
    await page.reload();
    await expect(guide).toHaveAttribute('aria-checked', 'false');
    await expect(marketing).toHaveAttribute('aria-checked', 'true');
    expect(api.calls('PUT', /^\/v1\/me\/mail-prefs$/).map((c) => c.body)).toEqual([{ category: 'weeklyGuide', on: false }]);
  });

  await step('Turn Marketing email off: the Weekly guide row folds away', async () => {
    await marketing.click();
    await expect(marketing).toHaveAttribute('aria-checked', 'false');
    await expect(guide).toHaveCount(0);
  });
});

test('The weekly guide’s mail link stops the guide, then all marketing mail', { tag: '@portal.mailprefs.weekly-guide-mail-off' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], mailPrefs: { weeklyGuide: true } });

  await step('Open the link and press Turn it off: only the weekly guide stops', async () => {
    await api.open(page, '/mail-off?mail=weekly-guide#tok.sig');
    await page.getByRole('button', { name: 'Turn it off' }).click();
    await expect(page.getByRole('heading', { name: 'Turned off: Weekly guide' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Turn it back on' })).toBeVisible();
  });

  await step('Stop all marketing mail', async () => {
    await page.getByRole('button', { name: 'Stop all marketing mail' }).click();
    await expect(page.getByRole('heading', { name: 'All marketing mail is off.' })).toBeVisible();
  });

  await step('Settings show Marketing email off', async () => {
    await api.open(page, `/p/${OFFICE_A}/you/account`);
    await openYou(page, 'notifications');
    await expect(page.getByRole('switch', { name: /^Marketing email/ })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('switch', { name: /^Weekly guide/ })).toHaveCount(0);
  });
});
