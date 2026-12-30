import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-2706: the link from a business's settings to its bill. The bill page itself is barmajiyat-platform's (stubbed
 * here), so what a pilot's bill shows is proved by that repo's own QA.
 */
const FIRST = '66666666-6666-4666-8666-666666666666';
const SECOND = '77777777-7777-4777-8777-777777777777';
const BILL = `https://business.brmajiyat.com/?business=${SECOND}&section=subscription&from=mtb3a`;
const settingsOf = (id: string) => `/p/${id}/profiles/${id}`;

test('The owner opens the bill of the business they are in, and Back returns to MTB3A', { tag: '@portal.business-bill.bill-link' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(FIRST, 'Safa Garage'), { ...office(SECOND, 'Rimal Studio'), barmajiyatBill: true }] });
  await page.context().route('https://business.brmajiyat.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Bill</h1>' }));
  const link = page.getByRole('link', { name: 'Barmajiyat bill' });

  await step("Open the second business's settings", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await api.open(page, settingsOf(SECOND));
    await expect(link).toHaveAttribute('href', BILL);
  });
  await step('Press Barmajiyat bill: the bill of that business opens', async () => {
    await link.click();
    await expect(page).toHaveURL(BILL);
  });
  await step('Back returns to MTB3A', async () => {
    await page.goBack();
    await expect(link).toBeVisible();
  });
  await step('The other business has no link', async () => {
    await page.goto(settingsOf(FIRST));
    await expect(page.getByTestId('profile-page')).toBeVisible();
    await expect(link).toHaveCount(0);
  });
});

for (const [language, name] of [['ar', 'فاتورة Barmajiyat'], ['he', 'החשבון ב-Barmajiyat']] as const) {
  test(`The bill link reads right to left in ${language} on a narrow screen`, { tag: '@portal.business-bill.bill-link' }, async ({ page, step }) => {
    const api = new FakeApi({ profiles: [{ ...office(SECOND, 'Rimal Studio'), barmajiyatBill: true }] });
    await step(`Open the settings list in ${language}`, async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await api.open(page, settingsOf(SECOND), language);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(page.getByRole('link', { name })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    });
  });
}
