import { test, expect } from '../../support/qa';
import { ClientBooksApi } from '../../support/clientBooksApi';
import { askedDocuments, AskedStub, MAKHZAN_CODE } from '../../support/documentRequestsStub';
import { OFFICE_A } from '../../support/portal';

/** MUT-2690: the client's side of document requests, with a stand-in for Makhzan behind the in-memory API. */
type Page = import('@playwright/test').Page;

async function world() {
  const asked = new AskedStub(askedDocuments());
  const api = new ClientBooksApi({ clients: [], businessProfile: true, features: ['document_requests'], extend: asked.handle });
  return { api, asked };
}
const drawer = (page: Page) => page.getByRole('dialog');
const file = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
const picture = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
/** QA_SHOTS=<folder> keeps a picture of a step, to read the screens by eye. */
const shot = async (page: Page, name: string) => {
  if (!process.env.QA_SHOTS) return;
  // The drawer slides in; the picture is of where it rests.
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.QA_SHOTS}/${name}.png` });
};

test('Answer a request: the code, two pictures, sent again, a failed sending', { tag: '@portal.document-requests.answer' }, async ({ page, step }) => {
  const { api, asked } = await world();
  await step('Open the request from Home', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByRole('region', { name: 'Your accountant' })).toBeVisible();
    await shot(page, 'en-home');
    await page.getByRole('button', { name: /Document request from/ }).click();
    await expect(drawer(page)).toContainText('Not readable');
    await shot(page, 'en-request');
  });
  await step('Send two pictures as one document: the emailed code is asked first', async () => {
    await drawer(page).getByRole('button', { name: /^Owner’s ID/ }).click();
    await drawer(page).getByTestId('asked-file').setInputFiles([picture('front.jpg'), picture('back.jpg')]);
    await expect(drawer(page)).toContainText('r•••@example.test');
    await drawer(page).getByRole('button', { name: 'Send code' }).click();
    await drawer(page).getByLabel('Code from the email').fill('000000');
    await drawer(page).getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer(page).getByRole('alert')).toContainText('4');
    await shot(page, 'en-code');
    await drawer(page).getByLabel('Code from the email').fill(MAKHZAN_CODE);
    await drawer(page).getByRole('button', { name: 'Confirm' }).click();
    await expect(drawer(page)).toContainText('Being checked');
  });
  await step('The one sent back fails once, then goes on Try again', async () => {
    await drawer(page).getByRole('button', { name: /^Bank account confirmation/ }).click();
    asked.failNext = true;
    await drawer(page).getByTestId('asked-file').setInputFiles([file('bank.pdf')]);
    await expect(drawer(page)).toContainText('Not sent');
    await shot(page, 'en-not-sent');
    await drawer(page).getByRole('button', { name: 'Try again' }).click();
    await expect(drawer(page)).toContainText('Documents received');
    await shot(page, 'en-done');
  });
});

test('The request in Arabic on a small phone, declined, and Back', { tag: '@portal.document-requests.answer' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const { api, asked } = await world();
  await step('Open the request over Home', async () => {
    await api.open(page, `/p/${OFFICE_A}`, 'ar');
    await shot(page, 'ar-home');
    await page.getByRole('button', { name: /طلب مستندات من/ }).click();
    await expect(drawer(page)).toContainText('أُعيد');
    await shot(page, 'ar-request');
  });
  await step('Back returns to Home', async () => {
    await page.goBack();
    await expect(drawer(page)).toHaveCount(0);
    await page.goForward();
  });
  await step('Decline with a reason, after the code', async () => {
    await drawer(page).getByRole('button', { name: 'رفض الطلب' }).click();
    await drawer(page).getByRole('radio', { name: 'الطلب ليس لي' }).check();
    await shot(page, 'ar-decline');
    await drawer(page).getByRole('button', { name: 'رفض الطلب' }).click();
    await drawer(page).getByRole('button', { name: 'إرسال الرمز' }).click();
    await shot(page, 'ar-code');
    await drawer(page).getByLabel('الرمز من البريد').fill(MAKHZAN_CODE);
    await drawer(page).getByRole('button', { name: 'تأكيد' }).click();
    await expect(drawer(page)).toContainText('تم رفض الطلب');
    expect(asked.declined).toBe(true);
    await shot(page, 'ar-declined');
  });
});
