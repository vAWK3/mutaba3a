import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid, type StubEventSeed, type StubIssuedSeed } from '../../support/portalApi';

/**
 * MUT-1909 (epic MUT-1586): the issued document's History row and Internal notes, on the page with the new layout.
 * The log and the notes are seeded on the document; the stub answers the server's routes (MUT-1598, MUT-1599).
 */
const DAY = '2026-12-11T14:00:00+02:00';
const DOC = uid(0xd0, 500);
const PAGE = `/p/${OFFICE_A}/documents/issued/${DOC}`;
const ADDRESS = 'rami@galil-build.co.il';

const LOG: StubEventSeed[] = [
  { kind: 'ISSUED', at: '2026-12-08T09:00:00.000Z' },
  { kind: 'SENT', at: '2026-12-08T09:15:00.000Z', channel: 'EMAIL', to: ADDRESS, copyIndex: 0 },
  { kind: 'BOUNCED', at: '2026-12-08T09:16:00.000Z', channel: 'EMAIL', to: ADDRESS, copyIndex: 0, by: 'system' },
  { kind: 'DOWNLOADED', at: '2026-12-09T08:00:00.000Z', copyIndex: 1, by: 'Sami' },
  { kind: 'DOWNLOADED', at: '2026-12-09T08:10:00.000Z', copyIndex: 2, by: 'Sami' },
  { kind: 'SHARED', at: '2026-12-10T10:00:00.000Z', copyIndex: 3 },
  { kind: 'PAYMENT', at: '2026-12-10T11:00:00.000Z', amount: '300.00', by: 'system' },
  { kind: 'SENT', at: '2026-12-10T12:00:00.000Z', channel: 'EMAIL', to: ADDRESS, copyIndex: 4 },
  { kind: 'BOUNCED', at: '2026-12-10T12:01:00.000Z', channel: 'EMAIL', to: ADDRESS, copyIndex: 4, by: 'system' },
];

const doc = (extra: Partial<StubIssuedSeed> = {}): StubIssuedSeed => ({
  docType: 'TAX_INVOICE', number: 1007, customerId: customer(0).id, customerName: 'Client 1', gross: '1180.00', documentDate: '2026-12-08',
  settlement: 'OPEN', dueDate: '2026-12-31', delivery: 'BOUNCED', to: ADDRESS, ...extra,
});

const world = (seed: StubIssuedSeed) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    clients: 1,
    today: '2026-12-11',
    invoicing: 'ready',
    issuedDocs: { [OFFICE_A]: [seed] },
    documentFeatures: { send: true, actions: true },
  });

test('the History row shows the count and an error mark, opens in place newest first, and the Delivery fact opens it', { tag: '@portal.document-history.history' }, async ({ page, step }) => {
  const api = world(doc({ events: LOG }));
  await page.clock.setFixedTime(DAY);
  const row = page.getByTestId('history-toggle');
  const panel = page.getByTestId('history-panel');

  await step('Open a tax invoice whose last send bounced and that has nine entries in its log', async () => {
    await api.open(page, PAGE);
    await expect(page.getByTestId('issued-doc-title')).toContainText('1007');
  });

  await step('Read the History row while it is closed', async () => {
    await expect(row).toContainText('History');
    await expect(page.getByTestId('history-count')).toHaveText('9');
    await expect(page.getByTestId('history-problem')).toBeVisible();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByRole('listitem')).toHaveCount(0);
  });

  await step('Click the Delivery fact', async () => {
    await page.getByTestId('issued-delivery-link').click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('listitem').first()).toContainText('Bounced');
    await expect(panel.getByRole('listitem').first()).toContainText(ADDRESS);
    await expect(panel.getByRole('button')).toHaveCount(1); // Show all only: no entry carries an action
  });

  await step('Read the entries, then click Show all', async () => {
    const entries = panel.getByRole('listitem');
    await expect(entries).toHaveCount(6);
    await expect(entries.filter({ hasText: 'Downloaded · Copy' }).first()).toContainText('Sami');
    await expect(entries.filter({ hasText: 'Shared · Copy' })).toContainText('You');
    await expect(entries.filter({ hasText: 'Payment ₪300.00' })).toBeVisible();
    await page.getByTestId('history-show-all').click();
    await expect(entries).toHaveCount(9);
    await expect(entries.filter({ hasText: 'Sent to' }).last()).toContainText('Original');
    await expect(page.getByTestId('history-show-all')).toHaveCount(0);
  });

  await step('Close the History row', async () => {
    await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('history-count')).toHaveText('9');
    await expect(page.getByTestId('history-problem')).toBeVisible();
  });
});

test('notes: add with Ctrl+Enter, keep a draft with Escape, edit and delete your own with Undo; a colleague’s has no menu', { tag: '@portal.document-history.notes' }, async ({ page, step }) => {
  const api = world(doc({ notes: [{ body: 'Pays on the 20th', at: '2026-12-09T08:00:00.000Z', author: 'Sami' }] }));
  await page.clock.setFixedTime(DAY);
  const notes = page.getByTestId('document-notes');
  const note = notes.getByTestId('note');
  const field = page.getByTestId('note-field');

  await step('Open a tax invoice with one note of a colleague’s', async () => {
    await api.open(page, PAGE);
    await expect(notes.getByRole('heading', { name: 'Internal notes' })).toBeVisible();
    await expect(note).toHaveCount(1);
    await expect(note.first()).toContainText('Pays on the 20th');
    await expect(note.first()).toContainText('Sami');
    await expect(note.first().getByRole('button', { name: 'Note actions' })).toHaveCount(0);
    await expect(page.getByTestId('note-add')).toHaveText('Add a note');
  });

  await step('Choose Add a note, type a line, press Enter for a second line and Ctrl+Enter', async () => {
    await page.getByTestId('note-add').click();
    await field.fill('Called Rami');
    await field.press('Enter');
    await field.pressSequentially('Pays Sunday');
    await expect(field).toHaveValue('Called Rami\nPays Sunday');
    await field.press('Control+Enter');
    await expect(note).toHaveCount(2);
    await expect(note.nth(1)).toContainText('You');
    await expect(note.nth(1)).toContainText('Called Rami');
    await expect(note.nth(1)).toContainText('Pays Sunday');
    await expect(page.getByTestId('note-composer')).toHaveCount(0);
  });

  await step('Choose Add a note, type half a line and press Escape, then choose it again', async () => {
    await page.getByTestId('note-add').click();
    await field.fill('half a thought');
    await field.press('Escape');
    await expect(page.getByTestId('note-composer')).toHaveCount(0);
    await page.getByTestId('note-add').click();
    await expect(field).toHaveValue('half a thought');
    await page.getByTestId('note-cancel').click();
  });

  await step('Open Note actions on your own note, choose Edit, change the text and Save', async () => {
    await note.nth(1).getByRole('button', { name: 'Note actions' }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await field.fill('Paid, thank you');
    await page.getByTestId('note-save').click();
    await expect(note.nth(1)).toContainText('Paid, thank you');
    await expect(note.nth(1)).toContainText('edited');
  });

  await step('Open Note actions again and choose Delete, then Undo in the toast', async () => {
    await note.nth(1).getByRole('button', { name: 'Note actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByText('Note deleted')).toBeVisible();
    await expect(note).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(note).toHaveCount(2);
    await expect(note.nth(1)).toContainText('Paid, thank you');
  });

  await step('Open the page in Arabic', async () => {
    await api.open(page, PAGE, 'ar');
    await expect(page.getByTestId('document-notes').getByRole('heading', { name: 'ملاحظات داخلية' })).toBeVisible();
    await expect(page.getByTestId('document-notes').getByTestId('note').first()).toContainText('Sami');
    await expect(page.getByTestId('history-toggle')).toContainText('السجل');
  });
});
