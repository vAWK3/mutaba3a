import { randomUUID } from 'node:crypto';
import { test, expect } from '../../support/qa';
import { address, chooseLanguage, grantPlan, liveSession, liveState, operatorAccount, qaBillingDetails, signInThroughForm } from '../../support/selfService';
import { stubTurnstile } from '../../support/turnstile';

/**
 * MUT-1513 (ADR-748): the budget as the next release ships it. The API runs on Postgres with production's flags and
 * server/.env.next-release-flags, so this fails when BUDGET is not among them. The twelve portal.budget flows hold the rules.
 */
const PASSWORD = 'the budget long passphrase';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
/** The month `back` months before this one, YYYY-MM. */
const monthBack = (back: number) => {
  const [y, m] = today().split('-').map(Number) as [number, number];
  const n = y * 12 + (m - 1) - back;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
};

test('An owner builds, approves and follows a budget on the release’s own switches', { tag: '@portal-selfservice.budget.owner-follows' }, async ({ page, step }) => {
  const email = address('budget');
  const { id } = await operatorAccount(email, 'en', PASSWORD);
  await grantPlan(id, 'SOLO');
  const { origin } = liveState();
  const auth = { cookie: await liveSession(email, PASSWORD), origin };
  const api = page.context().request;
  let studio = '';
  let rent = '';
  const row = (name: string) => page.getByTestId('budget-row').filter({ has: page.getByRole('button', { name, exact: true }) });
  const post = async (path: string, data: unknown) => {
    const res = await api.post(`${origin}${path}`, { headers: { ...auth, ...(studio ? { 'x-mutaba3a-profile': studio } : {}), 'idempotency-key': randomUUID() }, data });
    expect(res.status(), `${path} ${await res.text()}`).toBe(201);
    return (await res.json()) as { id: string };
  };

  await step('A studio with three full months of rent and income', async () => {
    studio = (await post('/v1/profiles', { name: 'Nour Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', billingDetails: qaBillingDetails('Nour Studio') })).id;
    const res = await api.get(`${origin}/v1/expense-categories`, { headers: { ...auth, 'x-mutaba3a-profile': studio, 'accept-language': 'en' } });
    rent = ((await res.json()) as { items: { id: string; name: string }[] }).items.find((c) => c.name === 'Office Rent')!.id;
    for (const back of [4, 3, 2, 1]) {
      await post('/v1/expenses', { title: 'Rent', amount: '4200.00', currency: 'ILS', occurredOn: `${monthBack(back)}-01`, categoryId: rent });
      await post('/v1/income', { kind: 'received', amount: '12000.00', currency: 'ILS', occurredOn: `${monthBack(back)}-20` });
    }
  });
  await step('Sign in and open Budget from the sidebar: the builder has the rent from the records', async () => {
    await stubTurnstile(page, 'pass');
    await chooseLanguage(page, 'en');
    await signInThroughForm(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}/);
    await page.goto(`/p/${studio}`);
    const usage = page.getByRole('button', { name: "Don't share" });
    const places = page.getByRole('navigation', { name: 'Sections', exact: true });
    await places.waitFor();
    if (await usage.isVisible()) await usage.click();
    await places.getByRole('link', { name: 'Budget' }).click();
    await expect(page.getByLabel('Amount for Office Rent (ILS)')).toHaveValue('4200');
  });
  await step('Choose this year, add the lines and approve', async () => {
    // Late in the year, with nothing budgeted, the page opens on the next one.
    await page.goto(`/p/${studio}/budget?year=${today().slice(0, 4)}&budgetBuilder=1`);
    await expect(page.getByLabel('Amount for Office Rent (ILS)')).toHaveValue('4200');
    await page.getByTestId('budget-builder-add').click();
    await expect(page.getByTestId('budget-status')).toContainText('Draft');
    await expect(row('Office Rent')).toContainText('₪4,200');
    await page.getByTestId('budget-approve').click();
    await expect(page.getByText(/budget approved/)).toBeVisible();
  });
  await step('Log this month’s rent above plan: the line says by how much', async () => {
    await post('/v1/expenses', { title: 'Rent', amount: '4500.00', currency: 'ILS', occurredOn: today(), categoryId: rent });
    await page.reload();
    await expect(row('Office Rent')).toContainText('₪4,500');
    await expect(row('Office Rent')).toContainText('₪300');
  });
  await step('Expenses by category reads the same figures', async () => {
    await page.goto(`/p/${studio}/expenses?view=categories`);
    await expect(page.getByText('Over by ₪300')).toBeVisible();
  });
});
