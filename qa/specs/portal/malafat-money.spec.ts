import { test, expect } from '../../support/qa';
import { FIRM, malafatFirm } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';

/**
 * Money on a Malafat firm by the person's role (MUT-712, ADR-367). The in-memory API publishes what /v1/me publishes for
 * each role (`moneyRole` on the stub profile), and records each POST so the body the portal sent is asserted.
 */

test('A Partner adds Owed on a Malafat firm; it must name a matter', { tag: '@portal.malafat-money.partner-owed' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...malafatFirm(), moneyRole: 'PARTNER' }], clients: 1 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open the Owed list as a Partner and choose Add income', async () => {
    await api.open(page, `/p/${FIRM}/receivables`);
    await page.locator('[data-income-add]').click();
    await expect(drawer.getByRole('radio', { name: 'Collected' })).toBeVisible();
    await expect(drawer.getByRole('radio', { name: 'To collect' })).toBeVisible();
  });

  await step('Choose Owed and save without a matter', async () => {
    await drawer.getByRole('radio', { name: 'To collect' }).click();
    await drawer.getByLabel('Amount').fill('500');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer.getByText('Choose the project')).toBeVisible();
  });
  expect(api.calls('POST', /^\/v1\/income$/)).toHaveLength(0);
});

test('A Bookkeeper records a payment with no client; Owed is not offered', { tag: '@portal.malafat-money.bookkeeper-received' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [{ ...malafatFirm(), moneyRole: 'BOOKKEEPER' }], clients: 1 });
  const drawer = page.getByRole('dialog', { name: 'New income' });

  await step('Open Payments as a Bookkeeper and choose Add income', async () => {
    await api.open(page, `/p/${FIRM}/payments`);
    await page.locator('[data-income-add]').click();
    // One kind on offer: no Received / Owed choice at all.
    await expect(drawer.getByLabel('Amount')).toBeVisible();
    await expect(drawer.getByRole('radio', { name: 'Owed' })).toHaveCount(0);
    await expect(drawer.getByText('Not listed? Add the client in Malafat, or leave it empty and link it later.')).toBeVisible();
  });

  await step('Save a received payment with no client', async () => {
    await drawer.getByLabel('Amount').fill('250');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(drawer).toHaveCount(0);
  });
  const sent = api.calls('POST', /^\/v1\/income$/);
  expect(sent).toHaveLength(1);
  expect(sent[0]?.body).toMatchObject({ kind: 'received' });
  expect(sent[0]?.body).not.toHaveProperty('customerId');
});

test('A Submitter sees no income writes and the role note', { tag: '@portal.malafat-money.submitter-none' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [malafatFirm()], clients: 1 });
  await step('Open the Owed list as a Submitter', async () => {
    await api.open(page, `/p/${FIRM}/receivables`);
    await expect(page.getByRole('note').filter({ hasText: "Your role doesn't record income here." })).toBeVisible();
    await expect(page.locator('[data-income-add]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Record payment/ })).toHaveCount(0);
  });
});
