import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_B, type StubProfile } from '../../support/portal';
import { MoneyInStub } from '../../support/moneyInStub';
import { FakeApi } from '../../support/portalApi';

/** MUT-2622 (ADR-795, portal_nav and money_in on): Money in on You. Written with the build, not run yet. */
const YOU: StubProfile = { id: OFFICE_B, name: 'Personal', type: 'PERSONAL', owned: true, writerOfRecord: null, personalDefault: true };
const PAGE = `/p/${OFFICE_B}/owed`;
const world = () => new FakeApi({ profiles: [YOU], extraFeatures: ['portal_nav', 'money_in'] });

test('A salary is added and recorded for this month', { tag: '@portal.money-in.salary' }, async ({ page, step }) => {
  const api = world();
  const stub = new MoneyInStub();
  await stub.install(api);
  await step('Open Money in from the sidebar with nothing yet', async () => {
    await api.open(page, `/p/${OFFICE_B}`);
    await page.getByRole('link', { name: 'Money in' }).click();
    await expect(page.getByText('No money in yet')).toBeVisible();
    await attachScreenshot(page, 'portal-money-in-empty');
  });
  await step('Add a salary whose payday has passed', async () => {
    await page.getByRole('button', { name: 'Add salary' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('textbox', { name: 'Amount' }).fill('11400');
    await drawer.getByRole('textbox', { name: 'Employer' }).fill('Al-Madar');
    await drawer.getByRole('combobox', { name: 'Payday' }).selectOption('1');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('region', { name: 'This month' })).toContainText('Received');
    expect(stub.sent[0]).toMatchObject({ kind: 'INCOME', moneyKind: 'SALARY', amount: '11400.00', payDay: 1 });
    expect(stub.sent[1]).toEqual({ answer: 'RECEIVED' });
    await attachScreenshot(page, 'portal-money-in-salary');
  });
});

test('A month asked about is answered and taken back, in Arabic on a phone', { tag: '@portal.money-in.asked' }, async ({ page, step }) => {
  const api = world();
  const stub = new MoneyInStub().withSalary();
  await stub.install(api);
  await step('Open Money in in Arabic at 375 px', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, PAGE, 'ar');
    await expect(page.getByTestId('money-questions')).toContainText('راتب');
    await expectNoHorizontalOverflow(page, 'Money in, Arabic, 375');
    await attachScreenshot(page, 'portal-money-in-ar');
  });
  await step('Answer it, then undo', async () => {
    await page.getByRole('button', { name: 'وصل', exact: true }).click();
    await expect(page.getByTestId('money-questions')).toHaveCount(0);
    await page.getByRole('button', { name: 'تراجع' }).first().click();
    await expect(page.getByTestId('money-questions')).toBeVisible();
  });
});
