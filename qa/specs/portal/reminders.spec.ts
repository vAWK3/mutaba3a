import { test, expect } from '../../support/qa';
import { attachScreenshot } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * MUT-604 (MUT-601, layout A): the rhythm question and the period card in Home's Waiting lane, and the Phone reminders group
 * in You › Notifications. Arabic first, right to left; counts and a due day, never an amount.
 */

const HOME = `/p/${OFFICE_A}`;
const ENDED = {
  key: '2026-B5', kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10, start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-15',
  state: 'OPEN', note: null, askedCount: 0, missingCount: null, counts: { expenses: 41, withReceipt: 37, toFile: 4 },
};

test('A Business profile with no rhythm gets one calm card in the Waiting lane', { tag: '@portal.reminders.rhythm-card' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'استوديو نور')], reminders: { rhythm: null } });

  await step('Open Home in Arabic on a Business profile with no rhythm', async () => {
    await api.open(page, HOME, 'ar');
    await expect(page.getByRole('group', { name: 'كم مرة يحتاج محاسبك إلى سجلاتك؟' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    await attachScreenshot(page, 'ar-portal-rhythm-card');
  });

  await step('Choose every two months and keep the 15th', async () => {
    await page.getByRole('radio', { name: 'كل شهرين' }).check();
    await expect(page.getByLabel('بحلول أي يوم من الشهر التالي؟')).toHaveValue('15');
  });

  await step('Save the rhythm', async () => {
    await page.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByRole('group', { name: 'كم مرة يحتاج محاسبك إلى سجلاتك؟' })).toHaveCount(0);
  });
});

test('An ended period shows as a card, and Send is the existing Done', { tag: '@portal.reminders.period-card' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'استوديو نور')], reminders: { rhythm: { kind: 'BIMONTHLY', recordsDueDay: 15, setBy: 'OWNER' }, previous: ENDED, accountant: 'active' } });

  await step('Open Home in Arabic on a Business profile whose September to October period has ended with receipts left', async () => {
    await api.open(page, HOME, 'ar');
    const card = page.locator('.hp-period-card');
    await expect(card).toBeVisible();
    await expect(card.getByRole('link', { name: 'ترتيب ما بقي' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'إرسالها كما هي' })).toBeVisible();
    expect(await card.textContent()).not.toMatch(/[₪$€]/);
    await attachScreenshot(page, 'ar-portal-period-card');
  });

  await step('Send the period as it is', async () => {
    await page.getByRole('button', { name: 'إرسالها كما هي' }).click();
    await expect(page.locator('.hp-period-card')).toContainText('بانتظار المحاسب');
    await expect(page.locator('.hp-period-card').getByRole('button')).toHaveCount(0);
  });
});

test('You › Notifications mirrors the phone switches', { tag: '@portal.reminders.phone-reminders' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'استوديو نور')], mailPrefs: {}, dailyCheckin: { phones: 1 }, reminders: { rhythm: { kind: 'BIMONTHLY', recordsDueDay: 15, setBy: 'OWNER' } } });

  await step('Open You › Notifications', async () => {
    await api.open(page, `${HOME}/you/notifications`, 'en');
    const group = page.getByRole('region', { name: 'Phone reminders' });
    await expect(group.getByRole('switch')).toHaveCount(5);
    // MUT-1248: Tips is a four-part level in the same group, not a switch
    await expect(group.getByRole('radiogroup', { name: 'Tips' }).getByRole('radio', { name: 'Normal' })).toHaveAttribute('aria-checked', 'true');
    for (const sw of await group.getByRole('switch').all()) await expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  await step('Every switch lines up at the end of its row, and the check-in time keeps its label on one line', async () => {
    const lefts = await page.locator('.hp-you-switch').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    const label = await page.getByRole('region', { name: 'Daily check-in' }).locator('label').boundingBox();
    expect(label!.height).toBeLessThan(40);
    await attachScreenshot(page, 'en-portal-notifications');
  });

  await step('Turn off Bank texts', async () => {
    const group = page.getByRole('region', { name: 'Phone reminders' });
    await group.getByRole('switch', { name: 'Bank texts' }).click();
    await expect(group.getByRole('switch', { name: 'Bank texts' })).toHaveAttribute('aria-checked', 'false');
    await expect(group.getByRole('switch', { name: 'Quiet days' })).toHaveAttribute('aria-checked', 'true');
  });
});
