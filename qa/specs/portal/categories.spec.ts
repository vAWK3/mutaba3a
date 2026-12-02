import { test, expect } from '../../support/qa';
import { FIRM, malafatFirm, OFFICE_A } from '../../support/portal';
import { FakeApi, category, expense } from '../../support/portalApi';

/** The expense category editor and the made-in caption (MUT-964). In-memory API: qa/support/portalApi.ts. */

const office = { id: OFFICE_A, name: 'Office A', type: 'BUSINESS' as const, owned: true, writerOfRecord: 'USER' as const };

test('Add, rename, archive and restore a category from the drawer', { tag: '@portal.categories.editor' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office], clients: 0, categories: [category(1, 'Car')], expenses: [expense(1, { amount: '40.00', title: 'Fuel', categoryId: category(1, 'Car').id })] });
  const drawer = page.getByRole('dialog', { name: 'Categories' });

  await step('Open Expenses and choose Categories', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Categories' }).click();
    await expect(drawer.getByText('Car')).toBeVisible();
    await expect(drawer.getByText('1', { exact: true })).toBeVisible();
  });

  await step('Choose New category, type Courier and save', async () => {
    await drawer.getByRole('button', { name: /New category/ }).click();
    await page.getByRole('dialog', { name: 'New category' }).getByLabel('Name').fill('Courier');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Courier')).toBeVisible();
  });
  expect(api.calls('POST', /^\/v1\/expense-categories$/)[0]?.body).toMatchObject({ name: 'Courier' });

  await step('Rename Courier to Couriers', async () => {
    await drawer.getByRole('listitem').filter({ hasText: 'Courier' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Name').fill('Couriers');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Couriers')).toBeVisible();
  });
  expect(api.calls('PATCH', /^\/v1\/expense-categories\//)[0]?.body).toMatchObject({ name: 'Couriers' });

  await step('Archive it, confirmed in the footer', async () => {
    await drawer.getByRole('listitem').filter({ hasText: 'Couriers' }).getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(page.getByText('Archive “Couriers”?')).toBeVisible();
    await page.getByRole('group').getByRole('button', { name: 'Archive' }).click();
    await expect(drawer.getByText('Archived')).toBeVisible();
  });
  expect(api.calls('PATCH', /^\/v1\/expense-categories\//)[1]?.body).toMatchObject({ archived: true });

  await step('Restore it', async () => {
    await drawer.getByRole('button', { name: 'Restore' }).click();
    await expect(drawer.getByRole('button', { name: 'Restore' })).toHaveCount(0);
  });
  expect(api.calls('PATCH', /^\/v1\/expense-categories\//)[2]?.body).toMatchObject({ archived: false });
});

test('A name already in use is refused', { tag: '@portal.categories.name-taken' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office], clients: 0, categories: [category(1, 'Car')] });
  await step('Open Categories and save a name that exists', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Categories' }).click();
    await page.getByRole('button', { name: /New category/ }).click();
    await page.getByLabel('Name').fill('car');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Name already used')).toBeVisible();
  });
});

for (const role of ['PARTNER', 'BOOKKEEPER', 'SUBMITTER'] as const) {
  test(`${role} on a Malafat firm has Categories beside Expenses`, { tag: '@portal.categories.firm-roles' }, async ({ page, step }) => {
    const api = new FakeApi({ profiles: [{ ...malafatFirm(), moneyRole: role }], clients: 0, categories: [category(1, 'Car')] });
    await step(`Open Expenses as ${role}`, async () => {
      await api.open(page, `/p/${FIRM}/expenses`);
      await expect(page.getByRole('button', { name: 'Categories' })).toBeVisible();
    });
  });
}

test('A Malafat-made expense says From Malafat; one made here says nothing', { tag: '@portal.categories.made-in' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [malafatFirm()],
    clients: 0,
    expenses: [expense(1, { amount: '10.00', title: 'Court fee', madeIn: 'MALAFAT' }), expense(2, { amount: '20.00', title: 'Taxi' })],
  });
  await step('Open Expenses on the Malafat firm', async () => {
    await api.open(page, `/p/${FIRM}/expenses`);
    await expect(page.getByText('From Malafat')).toHaveCount(1);
    await expect(page.getByRole('row').filter({ hasText: 'Court fee' }).getByText('From Malafat')).toBeVisible();
  });
});
