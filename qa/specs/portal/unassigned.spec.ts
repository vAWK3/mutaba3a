import { test, expect } from '../../support/qa';
import { attachScreenshot, expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { PARTIES, ReviewApi } from '../../support/reviewApi';
import { UnassignedStub } from '../../support/unassignedStub';

/** MUT-2547: Unassigned (portal_nav on): from Waiting for you, a suggestion taken, many at once, and delete with Undo. */
const PAGE = `/p/${OFFICE_A}/unassigned`;
const fake = () => new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 2, extraFeatures: ['portal_nav', 'review_inbox'] });

test('a file nobody knows leaves Waiting for you, and Undo brings it back', { tag: '@portal.unassigned.dont-know' }, async ({ page, step }) => {
  const stub = new UnassignedStub();
  const drawer = page.getByRole('dialog');
  await step('Open a receipt from Waiting for you', async () => {
    await new ReviewApi({ nav: true }).open(page, `/p/${OFFICE_A}/waiting`);
    await stub.install(page);
    await page.getByRole('button', { name: new RegExp(PARTIES[0]) }).click();
    await expect(drawer.getByRole('button', { name: 'I don’t know this one' })).toBeVisible();
  });
  await step('Press I don’t know this one', async () => {
    await drawer.getByRole('button', { name: 'I don’t know this one' }).click();
    await expect(page.getByText('Moved to Unassigned.')).toBeVisible();
    expect(stub.sent.at(-1)).toMatchObject({ action: 'mark', body: { unknown: true } });
  });
  await step('Press Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => stub.sent.at(-1)?.body.unknown).toBe(false);
  });
});

test('a suggestion says why, and is taken only when Assign is pressed', { tag: '@portal.unassigned.suggestion' }, async ({ page, step }) => {
  const stub = new UnassignedStub();
  await step('Open Unassigned: each file with where it came from, its day and what was read', async () => {
    await fake().open(page, `/p/${OFFICE_A}`);
    await stub.install(page);
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: /^Unassigned/ }).click();
    await expect(page.getByRole('button', { name: /gulf-feed\.jpg/ })).toContainText('Email');
    await expect(page.getByRole('button', { name: /photo\.jpg/ })).toContainText('No suggestion');
    await attachScreenshot(page, 'portal-unassigned-list');
  });
  await step('Open the first: the supplier and the reason', async () => {
    await page.getByRole('button', { name: /gulf-feed\.jpg/ }).click();
    await expect(page.getByRole('dialog').getByText(/Same phone number as/)).toBeVisible();
    expect(stub.sent).toHaveLength(0);
    await attachScreenshot(page, 'portal-unassigned-file');
  });
  await step('Press Assign to Gulf Feed: it leaves, and is sent when Undo goes', async () => {
    await page.getByRole('button', { name: 'Assign to Gulf Feed' }).click();
    await expect(page.getByText('1 assigned.')).toBeVisible();
    await expect.poll(() => stub.sent.map((s) => s.action), { timeout: 12_000 }).toEqual(['assign']);
    await expect(page.getByRole('button', { name: /gulf-feed\.jpg/ })).toHaveCount(0);
  });
});

test('many at once report what failed, and delete has Undo', { tag: '@portal.unassigned.many' }, async ({ page, step }) => {
  const stub = new UnassignedStub(['books.jpg']);
  await step('Accept all suggestions: one is in a closed month', async () => {
    await fake().open(page, `/p/${OFFICE_A}`);
    await stub.install(page);
    await page.goto(PAGE);
    await page.getByRole('button', { name: 'Accept all suggestions' }).click();
    await expect(page.getByText('2 assigned.')).toBeVisible();
    await expect(page.getByText('Not done: 1')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByRole('button', { name: /books\.jpg/ })).toContainText('That month is closed');
    await attachScreenshot(page, 'portal-unassigned-failed');
  });
  await step('Select all and Delete, then Undo: nothing was deleted', async () => {
    await page.getByRole('checkbox', { name: 'Select all' }).check();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: /photo\.jpg/ })).toBeVisible();
    expect(stub.sent.some((s) => s.action === 'delete')).toBe(false);
  });
  await step('No files, in Arabic at 375 px', async () => {
    stub.files = [];
    await page.setViewportSize({ width: 375, height: 812 });
    await fake().open(page, `/p/${OFFICE_A}`, 'ar');
    await stub.install(page);
    await page.goto(PAGE);
    await expect(page.getByText('لا توجد ملفات غير مصنّفة.')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Unassigned, Arabic, 375');
  });
});
