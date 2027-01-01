import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { FIRM } from '../../support/portal';
import { INSTALLMENT_ID, malafatFirmWorld, RECORDED } from '../../support/malafatFirmWorld';

/** Money on a connected firm once MTB3A owns it (MUT-1894, ADR-815): the switch on, a Partner in the portal. */

const drawerOf = (page: Page) => page.getByRole('dialog', { name: 'New income' });
async function income(page: Page, amount: string) {
  const drawer = drawerOf(page);
  await page.locator('[data-income-add]').first().click();
  await drawer.getByLabel('Amount').fill(amount);
  await drawer.getByLabel('Client', { exact: true }).fill('Client 1');
  await page.getByRole('listbox').getByRole('option', { name: /Client 1/ }).click();
  return drawer;
}

test('Income pays an installment made in Malafat', { tag: '@portal.malafat-firm-money.pays-installment' }, async ({ page, step }) => {
  const api = malafatFirmWorld();
  await step('Add income of 600 for the client', async () => {
    await api.open(page, `/p/${FIRM}/payments`);
    const drawer = await income(page, '600');
    await expect(drawer.getByRole('checkbox', { name: 'First installment' })).toBeChecked();
  });
  await step('Save: one payment on the installment, and no document issued', async () => {
    await drawerOf(page).getByRole('button', { name: 'Save income' }).click();
    await expect(drawerOf(page)).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/receivables\/settle$/)?.body).toMatchObject({ allocations: [{ amount: '600.00' }], issue: false });
    expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);
  });
});

test('A payment recorded already is not saved twice', { tag: '@portal.malafat-firm-money.same-payment' }, async ({ page, step }) => {
  const api = malafatFirmWorld();
  await step('Add income of 400 and save', async () => {
    await api.open(page, `/p/${FIRM}/payments`);
    await (await income(page, '400')).getByRole('button', { name: 'Save income' }).click();
    await expect(page.getByTestId('lookalike-question')).toContainText('From Malafat');
  });
  await step('Same payment: nothing new is saved', async () => {
    await page.getByTestId('lookalike-question').getByRole('button', { name: 'Same payment' }).click();
    await expect(drawerOf(page)).toHaveCount(0);
    expect(api.calls('POST', /^\/v1\/(income|receivables\/settle)$/)).toHaveLength(0);
    // MUT-2560: the recorded payment's money went on the ticked installment, once.
    const applied = api.calls('POST', new RegExp(`^/v1/payments/${RECORDED}/apply$`));
    expect(applied).toHaveLength(1);
    expect(applied[0]!.body).toMatchObject({ allocations: [{ receivableId: INSTALLMENT_ID, amount: '400.00' }] });
  });
});

test('Two entries of one payment become one, and back', { tag: '@portal.malafat-firm-money.join-pair' }, async ({ page, step }) => {
  const api = malafatFirmWorld();
  const group = page.getByRole('region', { name: /Same payment\?/ });
  await step('Open Books check: the pair, and one that can’t be joined', async () => {
    await api.open(page, `/p/${FIRM}/check`);
    await expect(group.getByRole('article')).toHaveCount(2);
    await expect(group.getByText('Both have a document')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Keep one' })).toHaveCount(1);
  });
  await step('Keep one, then Undo', async () => {
    await group.getByRole('button', { name: 'Keep one' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Recorded as one payment/);
    await expect(group.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', /\/undo$/).length).toBe(1);
  });
});
