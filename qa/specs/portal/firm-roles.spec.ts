import { test, expect } from '../../support/qa';
import { OFFICE_A, openSignedInPortal, type StubProfile } from '../../support/portal';

/**
 * MUT-305 (§10, DR2): a firm SUBMITTER's portal is their Expenses; an OWNER and a BOOKKEEPER keep everything. Every /v1
 * call is answered by the in-memory API; `role` on the stub profile narrows `access` and `income` as the server does.
 */

const firmAs = (role: 'SUBMITTER' | 'BOOKKEEPER'): StubProfile => ({ id: OFFICE_A, name: 'Sader & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role });
const EXPENSES = new RegExp(`/p/${OFFICE_A}/expenses$`);

test("A firm submitter's portal is their Expenses", { tag: '@portal.firm-roles.submitter-expenses-only' }, async ({ page, step }) => {
  await step('As a firm submitter, open the profile', async () => {
    await openSignedInPortal(page, { profiles: [firmAs('SUBMITTER')], path: `/p/${OFFICE_A}` });
    await expect(page).toHaveURL(EXPENSES);
  });
  await step('Open Owed and Clients by their addresses', async () => {
    for (const section of ['owed', 'clients']) {
      await page.goto(`/p/${OFFICE_A}/${section}`);
      await expect(page).toHaveURL(EXPENSES);
    }
  });
  await step('The pill shows Spent only, and Expenses has no Groups tab', async () => {
    const pill = page.getByRole('navigation', { name: 'Sections' });
    await expect(pill.getByRole('link')).toHaveText(['Spent']);
    await expect(page.getByRole('link', { name: /^Groups/ })).toHaveCount(0);
  });
});

test('A firm bookkeeper keeps the whole portal', { tag: '@portal.firm-roles.bookkeeper-keeps-everything' }, async ({ page, step }) => {
  await step('As a firm bookkeeper, open the profile', async () => {
    await openSignedInPortal(page, { profiles: [firmAs('BOOKKEEPER')], path: `/p/${OFFICE_A}` });
  });
  await step('Home opens, and the pill shows Home, Owed, Paid, Spent, Clients and Firm', async () => {
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
    const pill = page.getByRole('navigation', { name: 'Sections' });
    await expect(pill.getByRole('link')).toHaveCount(6);
  });
});
