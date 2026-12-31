import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A, OFFICE_B, office, type StubProfile } from '../../support/portal';
import { FakeApi } from '../../support/portalApi';
import { openYou } from '../../support/you';

/**
 * MUT-734 (wireframe mut-734 A): Change plan from Billing on the FakeApi's `paid` seed, which answers the preview, the
 * change and Undo as the server does, with a fixed ₪31.40 proration.
 */

const personal: StubProfile = { ...office(OFFICE_B, 'Personal'), type: 'PERSONAL', personalDefault: true };
const PRINT = '55555555-5555-4555-8555-555555555553';

async function openBilling(page: import('@playwright/test').Page) {
  await openYou(page, 'plan');
  return page.getByRole('dialog', { name: 'Billing' });
}

test('On Business with two businesses, Change plan › Pro asks which business stays active; Confirm schedules it with a toast and Undo takes it back', { tag: '@portal.change-plan.downgrade-scheduled' }, async ({ page, step }) => {
  // ADR-811: this flow exists only with payments open; it is not part of a release that keeps them closed.
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), office(PRINT, 'Nour Print'), personal], paid: { paymentsClosed: false, plan: 'business' } });
  const pane = page.getByRole('dialog', { name: 'Change plan' });

  await step('As a Business subscriber with two businesses, open Change plan and choose Pro', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    const billing = await openBilling(page);
    await billing.getByRole('button', { name: 'Change plan' }).click();
    await pane.getByRole('radio', { name: /^Pro/ }).check();
    await expect(pane.getByTestId('change-preview')).toContainText(/^Pro from /);
    await expect(pane.getByTestId('business-checklist')).toContainText('0 of 1');
    await expect(page.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  await step('Tick one business', async () => {
    const list = pane.getByTestId('business-checklist');
    await list.getByRole('checkbox', { name: /Nour Studio/ }).check();
    await expect(list).toContainText('1 of 1');
    await expect(list.getByRole('checkbox', { name: /Nour Print/ })).toBeDisabled();
    await expect(list).toContainText(/Read-only from /);
    await expect(page.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    await expectNoHorizontalOverflow(page, 'Change plan, downgrade');
  });

  await step('Choose Confirm', async () => {
    await page.getByRole('button', { name: 'Confirm' }).click();
    const billing = page.getByRole('dialog', { name: 'Billing' });
    const line = billing.getByTestId('scheduled-change');
    await expect(line).toContainText('Scheduled');
    await expect(line).toContainText(/Pro from /);
    await expect(line.locator('[data-scene="change-scheduled"]')).toBeVisible();
    const toast = page.getByTestId('toast-live');
    await expect(toast).toContainText(/Pro from /);
    await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
    expect(api.calls('POST', '/v1/billing/plan-change')[0]!.body).toEqual({ plan: 'solo', activeBusinessIds: [OFFICE_A] });
  });

  await step('Choose Undo on the scheduled line', async () => {
    const billing = page.getByRole('dialog', { name: 'Billing' });
    await billing.getByTestId('scheduled-change').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('toast-live')).toContainText(/^Business renews /);
    await expect(billing.getByTestId('scheduled-change')).toHaveCount(0);
    await expect(billing.getByRole('button', { name: 'Change plan' })).toBeVisible();
  });
});

test("Cancel plan's confirm offers Move to Starter, which opens Change plan on Starter and schedules it", { tag: '@portal.change-plan.cancel-to-starter' }, async ({ page, step }) => {
  // ADR-811: this flow exists only with payments open; it is not part of a release that keeps them closed.
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio'), personal], paid: { paymentsClosed: false, plan: 'solo' } });

  await step('As a Pro subscriber, open Billing, choose Cancel plan, give a reason and Continue', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    const billing = await openBilling(page);
    await billing.getByRole('button', { name: 'Cancel plan' }).click();
    const flow = page.getByRole('dialog', { name: 'Cancel plan' });
    await flow.getByRole('radio', { name: "I'm moving to another tool" }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(flow.getByRole('button', { name: 'Keep my plan' })).toBeVisible();
    await expect(flow.getByTestId('move-to-starter')).toBeVisible();
  });

  await step('Choose Move to Starter', async () => {
    await page.getByTestId('move-to-starter').click();
    const pane = page.getByRole('dialog', { name: 'Change plan' });
    await expect(pane.getByRole('radio', { name: /^Starter/ })).toBeChecked();
    await expect(pane.getByTestId('change-preview')).toContainText(/^Starter from /);
  });

  await step('Choose Confirm', async () => {
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByRole('dialog', { name: 'Billing' }).getByTestId('scheduled-change')).toContainText(/Starter from /);
    expect(api.calls('POST', '/v1/billing/plan-change')[0]!.body).toEqual({ plan: 'starter' });
  });
});
