import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable } from '../../support/portalApi';

/** MUT-1322 (ADR-705): withholding tax. Written with the build in sprint mode (2026-12-19), not run yet: QA runs it before the release. */
const C1 = customer(0).id;
// MUT-1322 (ADR-710): the controls show only when /v1/me names `withholding_tax` (WITHHOLDING_TAX on; with the next release's flags, as local QA starts).
const world = (extraFeatures: string[] = ['withholding_tax']) =>
  new FakeApi({ invoicing: true,
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    extraFeatures,
    receivables: [receivable(1, { customerId: C1, gross: '10000.00', dueDate: '2026-12-30' })],
  });

/** Income of the new navigation is one list: a row opens its drawer, and Record payment is in it. */
const openRow = (page: Page, index = 0) => page.getByTestId('income-row').filter({ hasText: 'Client 1' }).nth(index).locator('button.hp-idoc-row').click();
async function recordPayment(page: Page, index = 0) {
  await openRow(page, index);
  await page.getByTestId('record-payment-open').click();
}

async function recordWithFivePercent(api: FakeApi, page: import('@playwright/test').Page, step: (title: string, body: () => Promise<void>) => Promise<void>) {
  const drawer = page.getByRole('dialog', { name: /Record payment · .*10,000\.00.* left/ });

  await step('Open the Owed list on a business and choose Record payment on a 10,000 entry', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer.getByLabel('Amount (ILS)')).toHaveValue('10000.00');
  });

  await step('Choose 5% under Withholding tax', async () => {
    await drawer.getByRole('radio', { name: '5%' }).click();
    await expect(drawer.getByTestId('withholding-received')).toHaveText(/Collected .*9,500\.00/);
  });

  await step('Record the payment', async () => {
    // MUT-1591: the drawer says what happened until Close
    await page.addLocatorHandler(page.getByTestId('next-step-done'), (done) => done.click());
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer).toHaveCount(0);
  });
}

test('Record payment with 5% withheld settles a 10,000 Owed in full', { tag: '@portal.withholding.settle-owed' }, async ({ page, step }) => {
  const api = world();
  await recordWithFivePercent(api, page, step);
  const [sent] = api.calls('POST', /^\/v1\/receivables\/[^/]+\/settle(-and-issue)?$/);
  expect(sent!.body).toMatchObject({ amount: '10000.00', withholding: { percent: '5' } });
  await api.open(page, `/p/${OFFICE_A}/owed`);
  await openRow(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('record-payment-open')).toHaveCount(0);
});

test('Reports lists what each client withheld in the period', { tag: '@portal.withholding.report' }, async ({ page, step }) => {
  const api = world();
  await step('Record a payment with 5% withheld from Client 1', async () => {
    await recordWithFivePercent(api, page, async (_title, body) => body());
  });

  await step('Open Reports for this year', async () => {
    await api.open(page, `/p/${OFFICE_A}/reports?period=year`);
    const card = page.getByTestId('withholding-report');
    await expect(card.getByRole('heading', { name: 'Withholding tax' })).toBeVisible();
    await expect(card.getByTestId('withholding-row')).toHaveText(/Client 1.*500\.00/);
  });

  await step('Open Client 1 in the card', async () => {
    const row = page.getByTestId('withholding-row');
    await row.locator('summary').click();
    await expect(row.locator('details')).toHaveAttribute('open', '');
    await expect(row.locator('details')).toContainText('10,000.00');
  });
});

test('A payment short of what was owed asks where the rest is, and withheld settles it', { tag: '@portal.withholding.short-question' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: /Record payment/ });
  await step('Open Record payment on a 10,000 entry and type 9,500', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await drawer.getByLabel('Amount (ILS)').fill('9500');
    await expect(drawer.getByTestId('shortfall-question')).toContainText('500.00 less than owed');
  });
  await step('Press Record payment with no answer', async () => {
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer.getByTestId('shortfall-question').getByRole('alert')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/receivables\/[^/]+\/settle(-and-issue)?$/)).toHaveLength(0);
  });
  await step('Choose Withheld at source and record', async () => {
    await page.addLocatorHandler(page.getByTestId('next-step-done'), (done) => done.click());
    await drawer.getByRole('radio', { name: 'Withheld at source' }).click();
    await drawer.getByRole('button', { name: 'Record payment' }).click();
    await expect(drawer).toHaveCount(0);
    const [sent] = api.calls('POST', /^\/v1\/receivables\/[^/]+\/settle(-and-issue)?$/);
    expect(sent!.body).toMatchObject({ amount: '10000.00', withholding: { amount: '500.00' } });
  });
});

test('The home page shows what was withheld this year and opens the report', { tag: '@portal.withholding.home-line' }, async ({ page, step }) => {
  const api = world();
  await recordWithFivePercent(api, page, async (_title, body) => body());
  const line = page.getByRole('group', { name: /^Withholding tax · \d{4}$/ });
  await step('Open the home page', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(line).toBeVisible();
    await expect(line).not.toContainText('500.00');
  });
  await step('Press Show, then the amount', async () => {
    await page.getByRole('button', { name: /Show/ }).first().click();
    await line.getByRole('link', { name: /500\.00/ }).click();
    await expect(page.getByTestId('withholding-report')).toBeInViewport();
  });
});

test('Withholding tax stays hidden while the API does not name it', { tag: '@portal.withholding.hidden-off' }, async ({ page, step }) => {
  const api = world([]);
  const drawer = page.getByRole('dialog', { name: /Record payment · .*10,000\.00.* left/ });

  // The release switches turn withholding_tax on for every flow; this one is the server that does not name it.
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await send(input, init);
      if (!String(input instanceof Request ? input.url : input).includes('/v1/me') || !response.ok) return response;
      const body = await response.clone().json().catch(() => null);
      if (!Array.isArray(body?.user?.features)) return response;
      body.user.features = body.user.features.filter((f: string) => f !== 'withholding_tax');
      return new Response(JSON.stringify(body), { status: response.status, headers: response.headers });
    };
  });
  await step('Open Record payment on a business 10,000 entry', async () => {
    await api.open(page, `/p/${OFFICE_A}/receivables`);
    await recordPayment(page);
    await expect(drawer.getByLabel('Amount (ILS)')).toHaveValue('10000.00');
    await expect(drawer.getByTestId('withholding-field')).toHaveCount(0);
  });

  await step('Open Reports for this year', async () => {
    await api.open(page, `/p/${OFFICE_A}/reports?period=year`);
    await expect(page.getByTestId('withholding-report')).toHaveCount(0);
  });
});
