import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, receivable } from '../../support/portalApi';

/**
 * MUT-2324 (epic MUT-2321): Collections on the portal. Written with the build, not run yet (sprint mode, no QA). The
 * collections routes are stubbed on the page, in memory, as the server answers them (MUT-2322/2323/2338/2341).
 */
const C1 = customer(0).id;
const SEQUENCE = 'c0110000-0000-4000-8000-000000000001';

async function world(page: Page, options: { started?: boolean; incomeList?: boolean } = {}) {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    clientNames: ['Sami Khoury'],
    extraFeatures: ['collections', 'customer_reminders', 'business_home', ...(options.incomeList ? ['business_terms', 'portal_nav'] : [])],
    // Income's document list, as production draws it (portal_nav): one late tax invoice of the same client
    ...(options.incomeList
      ? { today: '2026-12-22', invoicing: 'ready' as const, issuedDocs: { [OFFICE_A]: [{ docType: 'TAX_INVOICE' as const, number: 1006, customerId: C1, customerName: 'Sami Khoury', gross: '1200.00', documentDate: '2026-10-01', settlement: 'OPEN' as const, dueDate: '2026-11-15' }] } }
      : {}),
    receivables: [receivable(1, { customerId: C1, gross: '1200.00', status: 'OVERDUE', dueDate: '2026-11-15' })],
  });
  let level: 'REMINDERS' | 'ESCALATE' = 'REMINDERS';
  let running = options.started ?? true;
  let paused: string | null = null;
  const stages = () => (level === 'REMINDERS' ? ['friendly', 'firm'] : ['friendly', 'firm', 'final', 'prelegal']);
  const sequence = () =>
    running
      ? { id: SEQUENCE, customerId: C1, currency: 'ILS', state: paused ? 'PAUSED' : 'ACTIVE', anchorOn: '2026-11-15', startedAt: '2026-12-01T09:00:00.000Z', startedBy: 'person', pausedAt: null, pauseReason: paused ? 'PROMISED' : null, promisedOn: paused, endedAt: null, endReason: null, version: 1, nextStep: paused ? null : { stage: 'friendly', dueOn: '2026-11-18', deadlineOn: null, due: true }, stages: stages(), stepsSent: [] }
      : null;
  const card = () => ({ customerId: C1, level, levelSource: 'default', levelEditable: true, currencies: [{ currency: 'ILS', outstanding: '1200.00', overdueCount: 1, oldestDueOn: '2026-11-15', sequence: sequence(), attempts: 0, contacts: [], case: level === 'ESCALATE' ? { available: true, ready: false, attempts: 0, evidence: [], checklist: [{ item: 'agreement', state: 'missing', source: null }, { item: 'service_proof', state: 'missing', source: null }, { item: 'attempts', state: 'missing', source: 'log' }, { item: 'prelegal', state: 'missing', source: null }] } : { available: false } }] });
  await api.stub('**/v1/collections?**', (route) => {
    const state = new URL(route.request().url()).searchParams.get('state');
    const item = { sequenceId: SEQUENCE, customerId: C1, customerName: 'Sami Khoury', currency: 'ILS', state: 'ACTIVE', stage: 'friendly', dueOn: '2026-11-18', pauseReason: null, promisedOn: null, level, stages: stages(), sent: [] };
    return route.fulfill({ json: { items: running && state === 'active' ? [item] : [], nextCursor: null } });
  });
  await api.stub(`**/v1/customers/${C1}/collections`, (route) => route.fulfill({ json: card() }));
  await api.stub('**/v1/collections/policy', (route) => {
    const stages = [{ key: 'friendly', offsetDays: 0, deadlineDays: null }, { key: 'firm', offsetDays: 7, deadlineDays: null }, { key: 'final', offsetDays: 14, deadlineDays: null }, { key: 'prelegal', offsetDays: 21, deadlineDays: 7 }];
    const caseRules = { minDaysOverdue: 30, minAmount: { ILS: '1000.00' }, minAttempts: 3 };
    return route.fulfill({ json: { version: 1, custom: false, autoStart: false, stages, minDaysBetweenSteps: 3, defaults: { stages, minDaysBetweenSteps: 3 }, case: { ...caseRules, defaults: caseRules } } });
  });
  await api.stub(`**/v1/customers/${C1}/collections/level`, (route) => {
    level = (route.request().postDataJSON() as { level: 'REMINDERS' | 'ESCALATE' }).level;
    return route.fulfill({ json: { customerId: C1, level, levelSource: 'customer' } });
  });
  await api.stub(`**/v1/customers/${C1}/collections/ILS/start`, (route) => {
    running = true;
    return route.fulfill({ status: 201, json: sequence() });
  });
  await api.stub(`**/v1/customers/${C1}/collections/ILS/pause`, (route) => {
    paused = (route.request().postDataJSON() as { promisedOn: string }).promisedOn;
    return route.fulfill({ json: sequence() });
  });
  await api.stub(`**/v1/customers/${C1}/collections/ILS/case-file?**`, (route) => route.fulfill({ body: 'PK', contentType: 'application/zip' }));
  await api.stub('**/v1/profiles/*/home', (route) =>
    route.fulfill({
      json: {
        profileId: OFFICE_A,
        generatedAt: '2026-12-22T09:00:00.000Z',
        needsYou: { status: 'ok', overflow: {}, cards: running ? [{ id: 'collections', type: 'collection_steps_due', rank: 1, urgency: 'overdue', count: 1, items: [{ customerId: C1, name: 'Sami Khoury', currency: 'ILS', stage: 'friendly', dueOn: '2026-11-18', level, stages: stages(), sent: [] }], target: { route: 'remind', params: {} } }] : [] },
        documents: { status: 'ok', items: [] },
        received: { status: 'ok', items: [] },
        customers: { status: 'ok', items: [] },
        accountant: null,
        statements: null,
      },
    }),
  );
  await api.stub('**/v1/profiles/*/home/dismissals**', (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 204 }) : route.fulfill({ json: { item: 'collection_steps_due', until: '2026-12-23T00:00:00.000Z' } })));
  await api.stub('**/v1/customers/*/reminders/draft', (route) =>
    route.fulfill({
      json: { customerName: 'Sami Khoury', contact: { email: 'sami@example.test', whatsapp: '972501234567' }, language: 'en', currency: 'ILS', items: [{ receivableId: 'b0000000-0000-4000-8000-000000000001', documentType: null, documentNumber: null, dueDate: '2026-11-15', daysLate: 37, outstanding: '1200.00' }], statementUrl: 'https://app.example.test/s#qa', lastRemindedAt: null, lastChannel: null, askFirst: false },
    }),
  );
  await api.stub('**/v1/customers/*/reminders', (route) => (route.request().method() === 'POST' ? route.fulfill({ json: { id: 'f0000000-0000-4000-8000-000000000001', remindedAt: '2026-12-22T09:00:00.000Z' } }) : route.fulfill({ json: { items: [] } })));
  return api;
}

const openCard = async (page: Page, api: FakeApi) => {
  await api.open(page, `/p/${OFFICE_A}?chase=${C1}:ILS`);
  return page.getByTestId('chase-card');
};

test('The owner sends a due step from Home', { tag: '@portal.collections.todo-send' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Open Home: Reminders to send lists the customer', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await expect(page.getByTestId('collections-todo-row')).toContainText('Sami Khoury');
  });
  await step('Press Send and Copy: the step is recorded with an Undo', async () => {
    await page.getByTestId('collections-todo-send').click();
    await expect(page.getByRole('dialog', { name: /Friendly reminder/ })).toBeVisible();
    await page.getByTestId('remind-copy').click();
    await expect(page.getByText(/Recorded · Friendly reminder/)).toBeVisible();
  });
});

test('The owner hides Reminders to send and undoes it', { tag: '@portal.collections.todo-dismiss' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Press the ✕: the item folds away', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.getByTestId('collections-todo-hide').click();
    await expect(page.getByText('Hidden until tomorrow')).toBeVisible();
  });
  await step('Press Undo: it is back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('collections-todo-row')).toBeVisible();
  });
});

test('The owner opens a chase card from a row', { tag: '@portal.collections.chase-card' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Open the row: the card shows the next step and the contact log', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await page.getByRole('button', { name: /Sami Khoury/ }).first().click();
    const card = page.getByTestId('chase-card');
    await expect(card.getByTestId('chase-send')).toBeVisible();
    await expect(card.getByTestId('chase-log-toggle')).toBeVisible();
  });
});

test('The owner starts the steps from To collect', { tag: '@portal.collections.start-steps' }, async ({ page, step }) => {
  const api = await world(page, { started: false });
  await step('Press Remind in steps: the due friendly reminder opens', async () => {
    await api.open(page, `/p/${OFFICE_A}/owed`);
    await page.getByTestId('collect-start').first().click();
    await expect(page.getByRole('dialog', { name: /Friendly reminder/ })).toBeVisible();
  });
});

test('The owner switches to Escalate', { tag: '@portal.collections.level' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Press Escalate: four steps and the collection file', async () => {
    const card = await openCard(page, api);
    await card.getByRole('radio', { name: 'Escalate' }).click();
    await expect(card.getByRole('img', { name: /of 4/ })).toBeVisible();
    await expect(card.getByTestId('chase-file')).toBeVisible();
  });
});

test('The owner pauses on a promise', { tag: '@portal.collections.pause-promise' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Pause with Promised to pay and a date: the card says Paused until it', async () => {
    const card = await openCard(page, api);
    await card.getByTestId('chase-pause').click();
    const pane = page.getByTestId('chase-pause-pane');
    await pane.getByRole('button', { name: 'Promised to pay' }).click();
    await pane.getByRole('group', { name: 'Promised to pay' }).getByRole('button').first().click();
    await page.getByTestId('chase-pause-save').click();
    await expect(page.getByTestId('chase-card')).toContainText('Paused until');
  });
});

test('The owner downloads the collection file', { tag: '@portal.collections.file' }, async ({ page, step }) => {
  const api = await world(page);
  await step('Escalate, open the collection file and download it', async () => {
    const card = await openCard(page, api);
    await card.getByRole('radio', { name: 'Escalate' }).click();
    await card.getByRole('button', { name: /Collection file/ }).click();
    await card.getByTestId('chase-download').click();
    const download = page.waitForEvent('download');
    await page.getByTestId('chase-download-save').click();
    await download;
    await expect(page.getByText('Collection file downloaded')).toBeVisible();
  });
});

// MUT-1793: the Income list folds by its own width (a size container), and a fixed drawer inside one is drawn
// within it in older browsers. The step drawer a row opens is drawn on the page itself.
test('Send from a To collect row opens a drawer that fills the window', { tag: '@portal.collections.send-from-row' }, async ({ page, step }) => {
  const api = await world(page, { incomeList: true });
  for (const [width, height] of [[1440, 900], [1024, 800]] as const) {
    await step(`Income › To collect in a ${width} px window: the late row has steps and Send`, async () => {
      await page.setViewportSize({ width, height });
      await api.open(page, `/p/${OFFICE_A}/owed`);
      await page.getByRole('tab', { name: 'To collect', exact: true }).click();
      await expect(page.locator('.hp-idoc-section--dated').getByTestId('collect-line').first()).toBeVisible();
      await expect(page.locator('.hp-idoc-section--dated').getByTestId('collect-send').first()).toBeVisible();
    });
    await step('Press Send: the drawer and its backdrop fill the window', async () => {
      await page.getByTestId('collect-send').first().click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      await expect.poll(async () => {
        const box = (await drawer.boundingBox())!;
        return [Math.round(box.y), Math.round(box.height), Math.round(box.x + box.width)];
      }).toEqual([0, height, width]);
      expect(await page.locator('.drawer-overlay').boundingBox()).toEqual({ x: 0, y: 0, width, height });
      expect(await drawer.evaluate((el) => el.parentElement === document.body)).toBe(true);
      await page.screenshot({ path: `/private/tmp/claude-501/s/792081760214/scratchpad/drawer-${page.context().browser()!.browserType().name()}-${width}.png` });
      await page.keyboard.press('Escape');
      console.log(`[qa] drawers still open after Escape: ${await drawer.count()}`);
      if (await drawer.count()) await drawer.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(drawer).toHaveCount(0);
    });
  }
});
