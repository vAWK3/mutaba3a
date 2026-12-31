import { test, expect } from '../../support/qa';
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
  const sheet = page.getByRole('dialog', { name: 'Switch' });
  await expect(sheet).toBeVisible();
  return sheet;
};
const startsIn = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Logging starts in' });

// ADR-775 (MUT-2455): with the sidebar on nothing hides You; an account that had hidden it gets it back.
test('With the sidebar nothing hides You: no switch, and a You hidden before is listed', { tag: '@portal.hide-personal.hide-and-show-personal' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const api = world();
  api.personalHidden = true;
  await api.open(page, settingsOfPersonal);
  await step("Open Personal's settings page on an account that had hidden Personal", async () => {
    await expect(page.getByRole('heading', { name: 'Personal' }).first()).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Hide personal expenses' })).toHaveCount(0);
  });
  await step('Open the profile sheet', async () => {
    await page.goto(`/p/${OFFICE_A}`);
    const sheet = await openSheet(page);
    await expect(sheet.getByRole('button', { name: /^You/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Nour Studio/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Show personal expenses' })).toHaveCount(0);
  });
});

// ADR-775: what was hidden before still stays out of the business totals.
test('A Personal hidden before is still not a row in the Reports Glance', { tag: '@portal.hide-personal.hidden-personal-omitted-from-glance' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const server = world(undefined, { verdicts: { current: glanceOfNourStudio } });
  server.personalHidden = true;
  await server.open(page, `/p/${OFFICE_A}`);
  await step('Open Reports on an account that had hidden Personal', async () => {
    await page.goto(`/p/${OFFICE_A}/reports`);
    await page.getByRole('link', { name: 'All my businesses' }).click();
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

// ADR-775: nothing hides You, so a default that points at it stays.
test('A default that points at Personal stays; its settings offer no Hide', { tag: '@portal.hide-personal.hiding-clears-default-on-personal' }, async ({ page, step }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await world().open(page, `/p/${OFFICE_A}/settings/ways`);
  await step('Choose Personal under Logging starts in', async () => {
    await startsIn(page).getByRole('radio', { name: 'Personal' }).click();
    await expect(startsIn(page).getByRole('radio', { name: 'Personal' })).toBeChecked();
  });
  await step("Open Personal's settings page: there is no Hide switch", async () => {
    await page.goto(settingsOfPersonal);
    await expect(page.getByRole('heading', { name: 'Personal' }).first()).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Hide personal expenses' })).toHaveCount(0);
  });
  await step('Open Logging starts in: Personal is still checked', async () => {
    await page.goto(`/p/${OFFICE_A}/settings/ways`);
    await expect(startsIn(page).getByRole('radio', { name: 'Personal' })).toBeChecked();
  });
});
