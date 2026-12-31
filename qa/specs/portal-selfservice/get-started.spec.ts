import { test, expect } from '../../support/qa';
import { api, daytimeZone, makePerson } from '../../support/accountantMessagesApi';
import { SIGNUP_PASSWORD, chooseLanguage, grantCoverage, liveState, qaBillingDetails, signInThroughForm } from '../../support/selfService';

/** MUT-2762 on the live dev API: the categories step is done once one of the person's businesses is reviewed. */

test('With two businesses, reviewing the categories of one ticks Review categories', { tag: '@portal-selfservice.get-started.review-categories-two-businesses' }, async ({ page, step }) => {
  const zone = daytimeZone();
  const owner = await makePerson('two-books', 'Nour Haddad', 'en', zone);
  await grantCoverage(owner.id);
  const business = async (name: string) => (await api<{ id: string }>(owner, 'POST', '/v1/profiles', { name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: zone, billingDetails: qaBillingDetails(name) })).id;
  const first = await business('Haddad Studio');
  const second = await business('Haddad Farm');
  const card = page.getByRole('region', { name: 'Get started' });
  const row = card.getByRole('button', { name: /^Review categories/ });

  await step('Two businesses, neither reviewed: the step is open', async () => {
    await chooseLanguage(page, 'en');
    await signInThroughForm(page, owner.email, SIGNUP_PASSWORD, 'en');
    await expect(page).toHaveURL(/\/p\//);
    await page.goto(`/p/${second}`);
    await expect(row).toHaveAccessibleName('Review categories');
  });
  await step('Review the categories of one business only', async () => {
    const res = await fetch(`${liveState().origin}/v1/expense-categories/review`, {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: liveState().origin, 'x-mutaba3a-profile': first, 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'done', add: [], archive: [], restore: [] }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
  });
  await step('Home of the other business: Review categories is ticked', async () => {
    await page.reload();
    await expect(row).toHaveAccessibleName(/^Review categories\s*Done$/);
  });
});
