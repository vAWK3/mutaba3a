import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { GuestUploadApi } from '../../support/guestUploadApi';

/**
 * MUT-998 (epic MUT-989, pick A): the employee's upload page, opened from their link on a phone. No sign-in, Arabic by
 * default, one item at a time, the first name and item names only; a dead link is one line.
 */

const PHONE = { width: 375, height: 812 };

test('An employee uploads every required item from a phone and sees Sent', { tag: '@portal.payroll-guest.upload' }, async ({ page, step }) => {
  const api = new GuestUploadApi();
  await page.setViewportSize(PHONE);

  await step('Open the link in Arabic: the first name and the first required item', async () => {
    await api.open(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: 'أهلاً Samer' })).toBeVisible();
    await expect(page.getByText('ID card with appendix')).toBeVisible();
    await expect(page.getByText('Bank account letter')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, 'Upload page, Arabic, 375');
    await expect(page).toHaveURL(/\/u$/);
  });

  await step('Choose a file for the ID card: the next item follows', async () => {
    await page.getByLabel('اختيار ملف').setInputFiles({ name: 'id.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page.getByText('Form 101')).toBeVisible();
    expect(api.puts).toHaveLength(1);
  });

  await step('Take a photo for Form 101: the optional item follows', async () => {
    await page.getByLabel('التقاط صورة').setInputFiles({ name: 'form.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('jpeg') });
    await expect(page.getByText('Pension fund joining form')).toBeVisible();
  });

  await step('Pass the optional item with Next: Sent', async () => {
    await page.getByRole('button', { name: 'التالي' }).click();
    await expect(page.getByRole('heading', { name: 'تم الإرسال' })).toBeVisible();
    expect(api.calls('/v1/upload-links/uploads/complete')).toHaveLength(2);
  });

  await step('The token only ever went in request bodies', async () => {
    expect(page.url()).not.toContain('uuuu');
    expect(api.log.every((call) => call.path.startsWith('/v1/upload-links/'))).toBe(true);
  });
});

test('An expired, revoked or unknown link is one line', { tag: '@portal.payroll-guest.dead-link' }, async ({ page, step }) => {
  await step('A link that no longer works says so and shows nothing else', async () => {
    const api = new GuestUploadApi({ dead: true });
    await page.setViewportSize(PHONE);
    await api.open(page);
    await expect(page.getByRole('heading', { name: 'انتهت صلاحية الرابط' })).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await expectNoHorizontalOverflow(page, 'Dead link, Arabic, 375');
  });

  await step('The same in English for an unknown token', async () => {
    const api = new GuestUploadApi({ dead: true });
    await page.goto('about:blank'); // /u#<other token> alone is a same-document navigation: the page would not reload in English
    await api.open(page, '/u#' + 'x'.repeat(43), 'en');
    await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
  });
});
