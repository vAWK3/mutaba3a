import { test, expect } from '../../support/qa';
import { openReportsRow } from '../../support/you';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi, todayInJerusalem, verdictBody } from '../../support/portalApi';

/**
 * MUT-2125 (ADR-638, wireframe A): Hide personal expenses on Personal's settings page, Show personal expenses in the chip sheet. Written for
 * QA to record; it has never been run (sprint 2026-12-18, no QA). The fake API keeps `personalHidden` as PATCH /v1/me does.
 */
const PERSONAL = OFFICE_B;
const personal: StubProfile = { id: PERSONAL, name: 'Personal', type: 'PERSONAL', owned: true, writerOfRecord: null, personalDefault: true };
const world = (profiles = [office(OFFICE_A, 'Nour Studio'), personal], seed: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) => new FakeApi({ profiles, defaultProfileId: null, ...seed });

/** This month's Glance as the server counts it: the business has money in it, so its row shows. */
const TODAY = todayInJerusalem();
const MONTH = TODAY.slice(0, 7);
const monthEnd = new Date(Date.UTC(Number(MONTH.slice(0, 4)), Number(MONTH.slice(5, 7)), 0)).toISOString().slice(0, 10);
const glanceOfNourStudio = verdictBody([{ profileId: OFFICE_A, name: 'Nour Studio', received: '10000.00', spent: '960.00' }], { from: `${MONTH}-01`, to: monthEnd, asOf: TODAY });
const settingsOfPersonal = `/p/${OFFICE_A}/profiles/${PERSONAL}`;

const openSheet = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: /^Profile:/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Profiles' });
  await expect(sheet).toBeVisible();
  return sheet;
};
const startsIn = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Logging starts in' });

test('Hiding Personal takes it out of the sheet and pickers; Show personal expenses brings it back', { tag: '@portal.hide-personal.hide-and-show-personal' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await world().open(page, settingsOfPersonal);
  await step("Open Personal's settings page on an account with Personal and one business", async () => {
    await expect(page.getByRole('switch', { name: 'Hide personal expenses' })).toBeVisible();
  });
  await step('Turn on Hide personal expenses', async () => {
    await page.getByRole('switch', { name: 'Hide personal expenses' }).click();
    await expect(page.getByText('Personal expenses hidden')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}$`));
  });
  await step('Open the profile sheet, then Settings, Ways to log', async () => {
    const sheet = await openSheet(page);
    await expect(sheet.locator('[data-profile-row]')).toHaveCount(1);
    await expect(sheet.getByRole('button', { name: 'Show personal expenses' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.goto(`/p/${OFFICE_A}/settings/ways`);
    // One shown profile leaves nothing to choose, so the list is absent
    await expect(startsIn(page)).toHaveCount(0);
  });
  await step('Press Show personal expenses in the sheet', async () => {
    await page.goto(`/p/${OFFICE_A}`);
    const sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Show personal expenses' }).click();
    await expect(sheet.locator('[data-profile-row]')).toHaveCount(2);
    await expect(sheet.getByRole('button', { name: 'Show personal expenses' })).toHaveCount(0);
  });
});

test('A hidden Personal is not a row in the Reports Glance', { tag: '@portal.hide-personal.hidden-personal-omitted-from-glance' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const server = world(undefined, { verdicts: { current: glanceOfNourStudio } });
  await server.open(page, settingsOfPersonal);
  await step('Hide personal expenses', async () => {
    await page.getByRole('switch', { name: 'Hide personal expenses' }).click();
    await expect(page.getByText('Personal expenses hidden')).toBeVisible();
  });
  await step('Open Reports from the More menu', async () => {
    await (await openReportsRow(page)).click();
    await expect(page).toHaveURL(/\/reports\?back=/);
    const rows = page.getByRole('list', { name: 'Your profiles' }).getByRole('link');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Nour Studio');
  });
});

test('With only Personal there is no Hide control', { tag: '@portal.hide-personal.no-hide-with-only-personal' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await world([personal]).open(page, `/p/${PERSONAL}/profiles/${PERSONAL}`);
  await step("Open Personal's settings page on an account whose only profile is Personal", async () => {
    await expect(page.getByRole('heading', { name: 'Personal' }).first()).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Hide personal expenses' })).toHaveCount(0);
  });
});

test('Hiding Personal clears a default that points at it', { tag: '@portal.hide-personal.hiding-clears-default-on-personal' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await world().open(page, `/p/${OFFICE_A}/settings/ways`);
  await step('Choose Personal under Logging starts in', async () => {
    await startsIn(page).getByRole('radio', { name: 'Personal' }).click();
    await expect(startsIn(page).getByRole('radio', { name: 'Personal' })).toBeChecked();
  });
  await step('Hide personal expenses, then show it again', async () => {
    await page.goto(settingsOfPersonal);
    await page.getByRole('switch', { name: 'Hide personal expenses' }).click();
    await expect(page.getByText('Personal expenses hidden')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
  });
  await step('Open Logging starts in', async () => {
    await page.goto(`/p/${OFFICE_A}/settings/ways`);
    await expect(startsIn(page).getByRole('radio')).toHaveCount(2);
    await expect(startsIn(page).getByRole('radio', { checked: true })).toHaveCount(0);
  });
});
