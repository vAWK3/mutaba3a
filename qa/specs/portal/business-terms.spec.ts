import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2035 (ADR-567): the amount state follows the profile kind while `/v1/me` names `business_terms`.
 * Written with the build (sprint mode), not run yet.
 */
const PERSONAL = 'b0000000-0000-4000-8000-000000000002';

test('A business profile with the flag reads To collect where a personal profile reads Owed', { tag: '@portal.business-terms.business-words' }, async ({ page, step }) => {
  const fake = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), { ...office(PERSONAL, 'Personal'), type: 'PERSONAL' }], extraFeatures: ['business_terms'] });

  await step('Open Owed on a business profile while the server names business_terms', async () => {
    await fake.open(page, `/p/${OFFICE_A}/receivables`);
    await expect(page.getByText('To collect', { exact: true }).first()).toBeVisible();
  });
  await step('Open Owed on the personal profile', async () => {
    await page.goto(`/p/${PERSONAL}/receivables`);
    await expect(page.getByText('Owed', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('To collect', { exact: true })).toHaveCount(0);
  });
});
