import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, category, customerSummary, expense, project, receivable, todayInJerusalem } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Projects in the portal (MUT-1457, on MUT-1456's API; epic MUT-1462, ADR-475): `projects_v2` among the world's features
 * turns Groups into Projects, matters into projects, and answers the project routes as the server does. Dates are
 * relative to today. Written with the build, not run yet: release QA records it.
 */

const C1 = customer(0).id;
const jordan = project(1, null, 'Jordan trip');
const batch = project(2, null, 'Old batch');
const lease = project(3, C1, 'Lease dispute');
const trip = (n: number, title: string, amount: string, extra: Partial<Parameters<typeof expense>[1]> = {}) => expense(n, { amount, title, occurredOn: todayInJerusalem(), ...extra });

const world = (extra: Partial<ConstructorParameters<typeof FakeApi>[0]> = {}) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], clients: 1, extraFeatures: ['projects_v2'], projects: [jordan, batch, lease], ...extra });
const projectPath = (id: string) => `/p/${OFFICE_A}/projects/${id}`;

test('Create a project with no customer and land on its page', { tag: '@portal.projects.create-no-customer' }, async ({ page, step }) => {
  const api = world({ projects: [] });
  const drawer = page.getByRole('dialog', { name: 'New project' });

  await step('Open Projects from the ✦ menu', async () => {
    await api.open(page, `/p/${OFFICE_A}/expenses`);
    await page.getByRole('button', { name: 'Special features' }).click();
    await expect(page.getByRole('menuitem', { name: /^Groups/ })).toHaveCount(0);
    await page.getByRole('menuitem', { name: /^Projects/ }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}/projects$`));
  });

  await step('Choose New project and save it empty', async () => {
    await page.getByRole('button', { name: 'New project' }).first().click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Give the project a name')).toBeVisible();
  });

  await step('Name it Jordan trip, pick its dates, and save', async () => {
    await drawer.getByLabel('Name').fill('Jordan trip');
    await drawer.getByRole('textbox', { name: /^From\b/ }).fill(todayInJerusalem());
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    const post = api.last('POST', /^\/v1\/projects$/);
    expect(post?.body).toMatchObject({ name: 'Jordan trip' });
    expect(post?.body).not.toHaveProperty('customerId');
    expect(post?.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Jordan trip' })).toBeVisible();
    await expect(page.getByText('No customer')).toBeVisible();
  });
});

test('Log an expense from a project’s page: the project is filled and the entry counts on it', { tag: '@portal.projects.add-from-drawer' }, async ({ page, step }) => {
  const api = world({ categories: [category(1, 'Travel')] });
  const drawer = page.getByRole('dialog', { name: 'Record expense' });

  await step('Open the Jordan trip and choose Log expense', async () => {
    await api.open(page, projectPath(jordan.id));
    await page.getByRole('button', { name: 'Log expense' }).click();
    await expect(drawer).toBeVisible();
  });

  await step('Enter an amount and save', async () => {
    await drawer.getByLabel('Amount').fill('40.00');
    await pickCategory(drawer.getByLabel('Category'), 'Travel');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toHaveCount(0);
    expect(api.last('POST', /^\/v1\/expenses$/)?.body).toMatchObject({ amount: '40.00', projectId: jordan.id });
  });

  await step('Back on the project the expense counts', async () => {
    await api.open(page, projectPath(jordan.id));
    await expect(page.getByRole('region', { name: 'ILS' })).toContainText('40.00');
  });
});

test('Add several entries at once: one moves from another project, and Undo puts everything back', { tag: '@portal.projects.add-many-undo' }, async ({ page, step }) => {
  const api = world({ expenses: [trip(1, 'Taxi', '18.00'), trip(2, 'Lunch', '30.00'), trip(3, 'Hotel', '90.00', { projectId: batch.id })] });
  const drawer = page.getByRole('dialog', { name: 'Add entries' });

  await step('Open the Jordan trip and choose Add entries', async () => {
    await api.open(page, projectPath(jordan.id));
    await page.getByRole('button', { name: 'Add entries' }).first().click();
    await expect(drawer).toBeVisible();
  });

  await step('Tick the three expenses, one of them on Old batch', async () => {
    for (const title of ['Taxi', 'Lunch', 'Hotel']) await drawer.getByRole('checkbox', { name: new RegExp(title) }).check();
    await expect(drawer.getByText(/1 is in Old batch/)).toBeVisible();
  });

  await step('Choose Add to Jordan trip', async () => {
    await drawer.getByRole('button', { name: 'Add to Jordan trip' }).click();
    expect(api.last('POST', new RegExp(`^/v1/projects/${jordan.id}/entries$`))?.body).toMatchObject({ expenseIds: expect.arrayContaining([expect.any(String)]) });
    await expect(page.getByText(/added/)).toBeVisible();
    await expect(page.getByText(/moved from Old batch/)).toBeVisible();
  });

  await step('Undo', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/projects/${batch.id}/entries$`)).length).toBeGreaterThan(0);
  });
});

test('A project’s figures stay per currency; a currency with no income shows Expenses only', { tag: '@portal.projects.page-figures-per-currency' }, async ({ page, step }) => {
  const api = world({
    projects: [lease],
    receivables: [receivable(1, { customerId: C1, projectId: lease.id, gross: '1000.00', paid: '800.00' })],
    expenses: [trip(1, 'Court fee', '300.00', { projectId: lease.id }), trip(2, 'Translation', '50.00', { projectId: lease.id, currency: 'USD' })],
  });

  await step('Open the project', async () => {
    await api.open(page, projectPath(lease.id));
    await expect(page.getByRole('heading', { level: 1, name: 'Lease dispute' })).toBeVisible();
  });

  await step('Shekels show Income, Owed, Expenses and Left; dollars show Expenses only', async () => {
    const ils = page.getByRole('region', { name: 'ILS' });
    await expect(ils).toContainText('Income');
    await expect(ils).toContainText('Owed');
    await expect(ils).toContainText('Left');
    const usd = page.getByRole('region', { name: 'USD' });
    await expect(usd).toContainText('Expenses');
    await expect(usd).not.toContainText('Left');
    await expect(usd).not.toContainText('Income');
  });
});

test('A customer’s page lists their projects, and New project starts with the customer filled', { tag: '@portal.projects.customer-section' }, async ({ page, step }) => {
  const api = world({
    customerSummaries: [customerSummary(C1, { currency: 'ILS', outstanding: '200.00', overdue: '0.00', status: 'OUTSTANDING', matters: [{ projectId: lease.id, agreed: '1000.00', posted: '1000.00', paid: '800.00', outstanding: '200.00', status: 'ACTIVE' }] })],
  });
  const drawer = page.getByRole('dialog', { name: 'New project' });

  await step('Open the customer and choose the Projects tab', async () => {
    await api.open(page, `/p/${OFFICE_A}/clients/${C1}?tab=matters`);
    await expect(page.getByRole('table', { name: 'Projects' })).toContainText('Lease dispute');
  });

  await step('Choose New project and save it', async () => {
    await page.getByRole('button', { name: 'New project' }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByLabel('Name').fill('Follow-up');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.last('POST', /^\/v1\/projects$/)?.body).toMatchObject({ name: 'Follow-up', customerId: C1 });
  });
});

test('Archive a project from its row and Bring it back', { tag: '@portal.projects.archive-bring-back' }, async ({ page, step }) => {
  const api = world({ projects: [jordan] });

  await step('Open Projects and archive the Jordan trip from its row menu', async () => {
    await api.open(page, `/p/${OFFICE_A}/projects`);
    await page.getByRole('button', { name: 'More actions' }).first().click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(page.getByText('Jordan trip archived')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Archived (1)' })).toBeVisible();
    expect(api.last('POST', new RegExp(`^/v1/projects/${jordan.id}/archive$`))).toBeDefined();
  });

  await step('Open Archived (1) and choose Bring back', async () => {
    await page.getByRole('button', { name: 'Archived (1)' }).click();
    await page.getByRole('button', { name: 'Bring back' }).click();
    await expect.poll(() => api.last('POST', new RegExp(`^/v1/projects/${jordan.id}/unarchive$`))).toBeDefined();
  });
});

test('A row opens over the project, and Log expense stays there (portal_nav on)', { tag: '@portal.projects.nav-rows-open' }, async ({ page, step }) => {
  const api = world({ extraFeatures: ['projects_v2', 'portal_nav'], categories: [category(1, 'Travel')], expenses: [trip(1, 'Taxi', '18.00', { projectId: jordan.id })] });

  await step('Open the Jordan trip and choose the Taxi row', async () => {
    await api.open(page, projectPath(jordan.id));
    await page.getByRole('button', { name: /Taxi/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/projects/${jordan.id}\\?expense=`));
  });

  await step('Close it and choose Log expense', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Log expense' }).click();
    await expect(page.getByRole('dialog', { name: 'Record expense' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/projects/${jordan.id}\\?`));
  });
});

