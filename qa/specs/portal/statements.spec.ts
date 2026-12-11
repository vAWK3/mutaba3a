import { test, expect } from '../../support/qa';
import { OTHER_PROFILE, PROFILE, READ_ID, StatementsApi } from '../../support/statementsApi';

/**
 * Spent › Statements (MUT-793, layout A "Review table in Spent, one Confirm") and Needs receipt (MUT-794), over MUT-791,
 * MUT-792 and MUT-1135's routes in an in-memory API (qa/support/statementsApi.ts).
 */

const SPENT = `/p/${PROFILE}/expenses`;

test('Review a statement in one table and Confirm once, then Undo and Confirm again', { tag: '@portal.statements.review-confirm' }, async ({ page, step }) => {
  const api = new StatementsApi();

  await step('Open the statement waiting for review', async () => {
    await api.open(page, `${SPENT}/statements`);
    await page.getByRole('link', { name: /Card ••4821/ }).click();
    await expect(page).toHaveURL(new RegExp(`/statements/${READ_ID}$`));
  });

  await step('The sections lead with To decide; the footer counts what will be written', async () => {
    const sections = page.getByRole('region');
    await expect(sections).toHaveCount(5);
    await expect(page.getByRole('region', { name: 'To decide' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Already in your books' })).toBeVisible();
    await expect(page.getByRole('region', { name: "Couldn't read" })).toBeVisible();
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Choose Income for the unsure row and change a category: saved per row, nothing written yet', async () => {
    await page.getByRole('region', { name: 'To decide' }).getByRole('combobox', { name: 'Choice' }).selectOption('INCOME');
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 1 income · 1 linked · 1 skipped');
    await page.getByRole('region', { name: 'To add' }).getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Travel' });
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(2);
    expect(api.calls('POST', /\/confirm$/)).toHaveLength(0);
  });

  await step('Confirm once: the summary shows counts only, with Undo', async () => {
    await page.getByTestId('statement-confirm').click();
    const summary = page.getByTestId('statement-summary');
    await expect(summary).toContainText('1 expenses · 1 income · 1 linked · 2 skipped');
    await expect(summary).toContainText('The statement file is deleted.');
    await expect(page.getByTestId('statement-needs-receipt')).toBeVisible();
  });

  await step('Undo brings the review back with the choices kept; Confirm works again', async () => {
    await page.getByTestId('statement-undo').click();
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 1 income · 1 linked · 1 skipped');
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary')).toBeVisible();
    expect(api.calls('POST', /\/confirm$/)).toHaveLength(2);
  });
});

test('Upload a statement: a non-PDF is refused by name, a PDF is read and opens, the same file opens the same read', { tag: '@portal.statements.upload' }, async ({ page, step }) => {
  const api = new StatementsApi();
  await api.open(page, `${SPENT}/statements`);
  const input = page.getByTestId('statement-input');

  await step('A JPEG is refused with its name and nothing is sent', async () => {
    await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') });
    await expect(page.getByText("photo.jpg isn't a PDF")).toBeVisible();
    expect(api.calls('POST', /\/reads$/)).toHaveLength(0);
  });

  await step('A PDF is read, then the review opens', async () => {
    await input.setInputFiles({ name: 'isracard-nov.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page.getByText('Reading…')).toBeVisible();
    await expect(page.getByRole('region', { name: 'To decide' })).toBeVisible({ timeout: 15_000 });
  });

  await step('The same file again opens the same statement', async () => {
    await page.goto(`${SPENT}/statements`);
    await page.getByTestId('statement-input').setInputFiles({ name: 'isracard-nov.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page).toHaveURL(/\/statements\/a0000000-0000-4000-8000-000000000002$/);
  });
});

test('Needs receipt lists entries from a statement; No receipt takes one off with Undo; Home shows the group without amounts', { tag: '@portal.statements.needs-receipt' }, async ({ page, step }) => {
  const api = new StatementsApi({ needs: 2 });

  await step('Home names the group, its count and the entries, never an amount', async () => {
    await api.open(page, `/p/${PROFILE}`);
    const group = page.getByRole('region', { name: 'Needs receipt' });
    await expect(group).toContainText('SUPER-PHARM');
    await expect(group).not.toContainText('45');
    await group.getByRole('link', { name: /See all|Needs receipt/ }).first().click();
    await expect(page).toHaveURL(/\/expenses\?view=needs$/);
  });

  await step('No receipt removes the entry and Undo brings it back', async () => {
    const rows = page.getByTestId('needs-receipt-row');
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('button', { name: 'No receipt' }).click();
    await expect(rows).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(2);
  });
});

test('An accountant on a client\'s Needs receipt picks the VAT period and the list narrows to it', { tag: '@portal.statements.needs-vat-period' }, async ({ page, step }) => {
  // MUT-1646 (MUT-1486's preset): the server answers the client's VAT period to an accountant with a grant.
  const api = new StatementsApi({ needs: 2, shared: true, vatPeriod: { periodKey: '2026-11', kind: 'BIMONTHLY', startDate: '2026-11-01', endDate: '2026-12-31' } });

  await step('Open the client\'s Needs receipt', async () => {
    await api.open(page, `${SPENT}?view=needs`);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(2);
    expect(api.calls('GET', /^\/v1\/expenses\/vat-period$/)).toHaveLength(1);
  });

  await step('Period offers VAT period; picking it asks for that range', async () => {
    const period = page.getByLabel('Period');
    await expect(period.locator('option', { hasText: 'VAT period' })).toHaveCount(1);
    await period.selectOption({ label: 'VAT period' });
    await expect(page.getByLabel('From')).toHaveValue('2026-11-01');
    await expect(page.getByLabel('To')).toHaveValue('2026-12-31');
  });
});

test('With statements off on the server, Spent has no Statements tab', { tag: '@portal.statements.off' }, async ({ page, step }) => {
  const api = new StatementsApi({ off: true });
  await step('Open Spent', async () => {
    await api.open(page, SPENT);
    await expect(page.getByRole('tablist', { name: 'Expenses views' }).getByRole('tab', { name: 'Receipts' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Statements' })).toHaveCount(0);
  });
});

test("A statement's rows go to the profile they belong to: suggested profile, bulk move, per-profile counts", { tag: '@portal.statements.split-profiles' }, async ({ page, step }) => {
  const api = new StatementsApi({ split: true });
  const toAdd = () => page.getByRole('region', { name: 'To add' });
  const linked = () => page.getByRole('region', { name: 'Already in your books' });

  await step('Open the statement: every row has a Profile picker set to the upload\'s profile', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(toAdd().getByRole('combobox', { name: 'Profile' })).toHaveValue(PROFILE);
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Move to Nour Home on SUPER-PHARM: saved with the profile alone; the footer counts per profile', async () => {
    await toAdd().getByTestId('statement-suggested-profile').click();
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(1);
    expect(api.calls('PUT', /\/choices$/)[0]!.body).toEqual({ choices: [{ rowKey: 'row1', targetProfileId: OTHER_PROFILE }] });
    await expect(page.getByTestId('statement-profile-counts')).toHaveCount(2);
    await expect(page.getByTestId('statement-counts')).toContainText('Nour Home 1 expenses · 0 income · 0 linked · 0 skipped');
  });

  await step('Select PAPER SHOP, Move to profile Nour Home, then pick Nour Studio for it again', async () => {
    await linked().getByRole('checkbox').first().check();
    await page.getByRole('combobox', { name: 'Move to profile' }).selectOption(OTHER_PROFILE);
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(2);
    await linked().getByRole('combobox', { name: 'Profile' }).selectOption(PROFILE);
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(3);
    await expect(page.getByTestId('statement-counts')).toContainText('Nour Studio 0 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Confirm: the summary counts per profile and links Needs receipt for Nour Home', async () => {
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary-profile')).toHaveCount(2);
    await expect(page.getByTestId('statement-summary')).toContainText('Nour Home · 1 expenses · 0 income · 0 linked · 0 skipped');
    await expect(page.getByTestId('statement-needs-receipt')).toHaveCount(1);
  });
});

test('With one profile to write in, the statement review has no Profile picker', { tag: '@portal.statements.split-profiles' }, async ({ page, step }) => {
  const api = new StatementsApi();
  await step('Open the statement: no Profile column', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(page.getByTestId('statement-counts')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Profile' })).toHaveCount(0);
  });
});
