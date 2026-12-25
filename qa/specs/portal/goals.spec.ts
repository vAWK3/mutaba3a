import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_B, type StubProfile } from '../../support/portal';
import { GoalsStub, aGoal } from '../../support/goalsStub';
import { FakeApi } from '../../support/portalApi';

/** MUT-2461 (ADR-776, portal_nav and savings_goals on): Goals on You. Written with the build, not run yet. */
const YOU: StubProfile = { id: OFFICE_B, name: 'Personal', type: 'PERSONAL', owned: true, writerOfRecord: null, personalDefault: true };
const PAGE = `/p/${OFFICE_B}/goals`;
const world = () => new FakeApi({ profiles: [YOU], extraFeatures: ['portal_nav', 'savings_goals'] });

test('A first goal is made, and the month is set aside in one press', { tag: '@portal.goals.set-aside' }, async ({ page, step }) => {
  const api = world();
  const stub = new GoalsStub();
  await stub.install(api);
  await step('Open Goals from the sidebar with none yet', async () => {
    await api.open(page, `/p/${OFFICE_B}`);
    await page.getByRole('link', { name: 'Goals' }).click();
    await expect(page.getByText('What would you like to save for?')).toBeVisible();
    await attachScreenshot(page, 'portal-goals-empty');
  });
  await step('Press New goal, choose A trip, write 7000 and 450 a month, and save', async () => {
    await page.getByRole('button', { name: 'New goal' }).click();
    await page.getByRole('button', { name: 'A trip' }).click();
    await page.getByRole('textbox', { name: 'How much?' }).fill('7000');
    await page.getByRole('textbox', { name: 'A month' }).fill('450');
    await page.getByRole('button', { name: 'Save goal' }).click();
    await expect(page.getByRole('heading', { name: 'A trip' })).toBeVisible();
    expect(stub.sent[0]).toMatchObject({ kind: 'TRIP', amount: '7000.00', monthly: '450.00' });
  });
  await step('Press Set aside for this month', async () => {
    await page.getByRole('button', { name: /^Set aside ₪450 for/ }).click();
    await expect(page.getByText(/^Done for/)).toBeVisible();
    await expect(page.getByRole('img', { name: 'A trip, 55 percent' })).toBeVisible();
    expect(stub.sent).toHaveLength(2);
    await attachScreenshot(page, 'portal-goals-done');
  });
});

test('Goals reads right in Arabic on a phone', { tag: '@portal.goals.arabic' }, async ({ page, step }) => {
  const api = world();
  const stub = new GoalsStub();
  stub.goals = [aGoal()];
  await stub.install(api);
  await step('Open a goal in Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, PAGE, 'ar');
    await expect(page.getByText('بقي 8 أشهر').first()).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Goals, Arabic, 375');
    await attachScreenshot(page, 'portal-goals-ar');
  });
});

test('Home opens on the goal, and the month’s amounts stay hidden until asked for', { tag: '@portal.goals.home' }, async ({ page, step }) => {
  const api = world();
  const stub = new GoalsStub();
  stub.goals = [aGoal()];
  await stub.install(api);
  await step('Open Home on You', async () => {
    await api.open(page, `/p/${OFFICE_B}`);
    await expect(page.getByTestId('you-goal').getByText('8 months to go')).toBeVisible();
    await expect(page.getByRole('region', { name: 'This month' })).not.toContainText('12,000');
    await attachScreenshot(page, 'portal-home-you');
  });
  await step('Press Set aside, then Show', async () => {
    await page.getByRole('button', { name: /^Set aside ₪450 for/ }).click();
    await expect(page.getByText(/^Done for/)).toBeVisible();
    const month = page.getByRole('region', { name: 'This month' });
    await month.getByRole('button', { name: 'Show' }).click();
    await expect(month.getByRole('group', { name: 'Left' })).toContainText('6,660');
  });
  await step('Home in Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, `/p/${OFFICE_B}`, 'ar');
    await expect(page.getByTestId('you-goal')).toBeVisible();
    await expectNoHorizontalOverflow(page, "You's Home, Arabic, 375");
  });
});
