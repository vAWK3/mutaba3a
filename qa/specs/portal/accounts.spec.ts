import { test, expect } from '../../support/qa';
import { OFFICE_A, office } from '../../support/portal';
import { FakeApi, category } from '../../support/portalApi';

/** MUT-1473 (MUT-1472, ADR-482): the account line, over the in-memory API (which keeps the last 4 digits only). */

const FIRM = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' as const };
const SUBMITTER = { ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'SUBMITTER' as const };
const software = category(1, 'Office supplies');
const NEW = `/p/${OFFICE_A}/expenses?newExpense=true`;
const ISRACARD = { id: 'c0000000-0000-4000-8000-0000000000a1', kind: 'CARD' as const, label: 'Isracard', tail: '4417', isDefault: true };
const LEUMI = { id: 'c0000000-0000-4000-8000-0000000000a2', kind: 'CARD' as const, label: 'Leumi Visa', tail: '9020' };

type P = import('@playwright/test').Page;
/** MUT-1419: Record expense opens on the ways to log; Type it continues into the form (a firm submitter has no ways: the form opens at once). The fixture confirms the save moment itself. The page's own Category filter sits behind the drawer, so the form is scoped to it. */
const fillAndChooseCard = async (page: P, { ways = true } = {}) => {
  if (ways) await page.getByTestId('way-type').click();
  const drawer = page.getByRole('dialog', { name: 'Record expense' });
  await drawer.getByPlaceholder('0.00').fill('12.50');
  await drawer.getByLabel('Category').selectOption({ label: 'Office supplies' });
  await drawer.getByRole('group', { name: 'How was it paid?' }).getByRole('button', { name: 'Card' }).click();
};

test('Log expense, Card, + Add card, 4417: the card is saved and named on the line, and the expense carries it', { tag: '@portal.accounts.add-card-inline' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], categories: [software] });

  await step('Open Log expense on a business profile with no cards, type an amount and a category', async () => {
    await api.open(page, NEW);
  });
  await step('Choose Card under How was it paid?', async () => {
    await fillAndChooseCard(page);
    await expect(page.getByRole('button', { name: '+ Add card' })).toBeVisible();
  });
  await step('Choose + Add card, type 4417 and the name Visa work, then Add', async () => {
    await page.getByRole('button', { name: '+ Add card' }).click();
    await page.getByLabel('Last 4 digits').fill('4417');
    await page.getByLabel('Name').fill('Visa work');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('•••• 4417')).toBeVisible();
    expect(api.last('POST', '/v1/payment-accounts')?.body).toEqual({ kind: 'CARD', tail: '4417', label: 'Visa work', isDefault: true });
  });
  await step('Save', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', '/v1/expenses').length).toBe(1);
    expect(api.last('POST', '/v1/expenses')?.body).toMatchObject({ paidWith: 'CARD', paymentAccountId: expect.any(String) });
  });
});

test('With two cards the line names the default and Change picks the other', { tag: '@portal.accounts.change' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [FIRM], categories: [software], paymentAccounts: [ISRACARD, LEUMI] });

  await step('Open Log expense on a business profile with two cards and choose Card', async () => {
    await api.open(page, NEW);
    await fillAndChooseCard(page);
    await expect(page.getByText(/Isracard/)).toBeVisible();
  });
  await step('Choose Change and pick the other card', async () => {
    await page.getByRole('button', { name: 'Change' }).click();
    await page.getByRole('button', { name: /Leumi Visa/ }).click();
    await expect(page.getByText('•••• 9020')).toBeVisible();
  });
  await step('Save', async () => {
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', '/v1/expenses').length).toBe(1);
    expect(api.last('POST', '/v1/expenses')?.body).toMatchObject({ paymentAccountId: LEUMI.id });
  });
});

test('A firm submitter picks from the cards and never sees Add or Edit', { tag: '@portal.accounts.submitter-no-add' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [SUBMITTER], categories: [software], paymentAccounts: [ISRACARD, LEUMI] });

  await step('Open Log expense as a firm submitter on a profile with two cards and choose Card', async () => {
    await api.open(page, NEW);
    await fillAndChooseCard(page, { ways: false });
  });
  await step('Choose Change', async () => {
    await page.getByRole('button', { name: 'Change' }).click();
    await expect(page.getByRole('button', { name: /Leumi Visa/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Add card' })).toHaveCount(0);
  });
});
