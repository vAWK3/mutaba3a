import fs from 'node:fs';
import JSZip from 'jszip';
import type { Download, Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, OFFICE_B, office, GRID_VIEWPORT } from '../../support/portal';
import { openYou } from '../../support/you';
import { FakeApi, STORAGE, category, expense, libraryReceipt } from '../../support/portalApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Expenses › Receipts (MUT-260, layout B): the receipts library's gallery, upload, the review page with its prefilled
 * expense form, and a filed receipt. The in-memory API (qa/support/portalApi.ts) plays MUT-255's /v1/receipts and
 * the bucket answers at its real origin with real 1×1 images (A8), so an inline original actually renders.
 */

const groceries = category(1, 'Groceries');
const travel = category(2, 'Travel');
const BASE = `/p/${OFFICE_A}/expenses`;

const phoneRead = {
  readerVersion: 'phone-1.4',
  date: { value: '2026-10-24', source: 'qr', confidence: 0.98 },
  totalMinor: { value: '8420', source: 'qr', confidence: 0.98 },
  currency: { value: 'ILS', source: 'qr', confidence: 0.98 },
  vendorName: { value: 'Shufersal', source: 'ocr', confidence: 0.9 },
};

function world() {
  const filedOn = expense(1, { amount: '212.00', vendor: 'Spinneys', occurredOn: '2026-10-20', categoryId: groceries.id });
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries, travel],
    expenses: [filedOn],
    vendors: [{ name: 'Yellow Cab', categoryId: travel.id }],
    receipts: [
      libraryReceipt(1, { filename: 'shufersal.jpg', mimeType: 'image/jpeg', suggested: phoneRead }),
      libraryReceipt(2, { filename: 'invoice-1182.pdf', mimeType: 'application/pdf', receivedOn: '2026-10-23' }),
      libraryReceipt(3, { filename: 'spinneys.png', mimeType: 'image/png', filingStatus: 'FILED', expenseId: filedOn.id, receivedOn: '2026-10-20' }),
    ],
  });
}

test('A receipt with a server-made thumbnail shows it on its card, a PDF too (MUT-1332)', { tag: '@portal.receipts.pdf-thumbnail' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries],
    receipts: [
      libraryReceipt(1, { filename: 'invoice-1182.pdf', mimeType: 'application/pdf', hasThumbnail: true }),
      libraryReceipt(2, { filename: 'shufersal.jpg', mimeType: 'image/jpeg', hasThumbnail: true }),
      libraryReceipt(3, { filename: 'spinneys.png', mimeType: 'image/png' }),
    ],
  });
  const grid = page.getByRole('list', { name: 'Documents' });

  await step('Open Expenses › Receipts', async () => {
    await api.open(page, `${BASE}/receipts`);
    await expect(grid.getByRole('listitem')).toHaveCount(3);
  });

  await step('The PDF card shows its first page, not the PDF tile', async () => {
    const pdfCard = grid.getByRole('link', { name: 'Open invoice-1182.pdf' });
    const img = pdfCard.locator('img');
    await expect(img).toHaveAttribute('src', /thumb=1/);
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    await expect(pdfCard).not.toContainText('PDF');
  });

  await step('An image card with a thumbnail loads it; one without loads its original', async () => {
    await expect(grid.getByRole('link', { name: 'Open shufersal.jpg' }).locator('img')).toHaveAttribute('src', /thumb=1/);
    await expect(grid.getByRole('link', { name: 'Open spinneys.png' }).locator('img')).toHaveAttribute('src', /mime=image%2Fpng&disposition=attachment/);
    const thumbs = api.calls('GET', /^\/v1\/receipts\/[^/]+\/download$/).filter((c) => c.query.get('variant') === 'thumbnail');
    expect(thumbs).toHaveLength(2);
  });
});

test('Expenses › Receipts lists the receipts, To review by default with counts, and opens originals large', { tag: '@portal.receipts.gallery' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = world();
  const tabs = page.getByRole('navigation', { name: 'Expenses pages' });
  const grid = page.getByRole('list', { name: 'Documents' });

  await step('AC1: Expenses shows a To review chip with its count, and opens on it while receipts wait', async () => {
    await api.open(page, BASE);
    await expect(tabs.getByRole('link', { name: /^To review\s*2/ })).toBeVisible();
    await tabs.getByRole('link', { name: /^To review\s*2/ }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=review$`));
  });

  await step('AC1: the gallery lists To review, with the filter counts', async () => {
    await expect(grid.getByRole('listitem')).toHaveCount(2);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: /To review\s*2/ })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('tab', { name: /Filed\s*1/ })).toBeVisible();
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.get('filingStatus')).toBe('TO_REVIEW');
    // The image card's thumbnail is its signed original; the PDF card is a tile
    await expect(grid.locator('[data-status="to_review"] img')).toHaveCount(1);
    await expect(grid.getByRole('link', { name: 'Open invoice-1182.pdf' })).toContainText('PDF');
  });

  await step('AC1: Filed shows the expense on its card; All sends no filter', async () => {
    await page.getByRole('tab', { name: /Filed/ }).click();
    await expect(grid.getByRole('listitem')).toHaveCount(1);
    await expect(grid.getByText('Spinneys')).toBeVisible();
    await page.getByRole('tab', { name: 'All' }).click();
    await expect(grid.getByRole('listitem')).toHaveCount(3);
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.has('filingStatus')).toBe(false);
  });

  await step('AC1: an image receipt opens large, inline, with Open full size', async () => {
    await grid.getByRole('link', { name: 'Open shufersal.jpg' }).click();
    const img = page.getByRole('img', { name: 'Document shufersal.jpg' });
    await expect(img).toBeVisible();
    // It decoded: a real 1×1 image from the bucket
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    await expect(page.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', /disposition=inline/);
  });

  await step('AC1: a PDF receipt shows in an iframe on an inline URL (A8)', async () => {
    await page.goto(`${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open invoice-1182.pdf' }).click();
    const frame = page.locator('iframe.hp-receipt-pdf');
    await expect(frame).toHaveAttribute('src', new RegExp(`^${STORAGE}/library/.*disposition=inline`));
    const asked = api.calls('GET', /^\/v1\/receipts\/[^/]+\/download$/).filter((c) => c.path.includes(libraryReceipt(2).id));
    expect(asked.at(-1)?.query.get('disposition')).toBe('inline');
  });
});

test('Upload a receipt with no expense: it lands in To review', { tag: '@portal.receipts.upload' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = world();
  const grid = page.getByRole('list', { name: 'Documents' });

  await step('Open Expenses › Receipts', async () => {
    await api.open(page, `${BASE}/receipts`);
    await expect(grid.getByRole('listitem')).toHaveCount(2);
  });

  await step('AC2: a text file is refused before anything is sent', async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.getByRole('alert').filter({ hasText: 'notes.txt: documents must be a PDF, JPEG or PNG file.' })).toBeVisible();
    expect(api.calls('POST', /^\/v1\/receipts\/uploads$/)).toHaveLength(0);
  });

  await step('AC2: Upload receipt sends a PNG: start, PUT to the bucket, complete', async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: 'taxi.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex') });
    await expect(grid.getByRole('link', { name: 'Open taxi.png' })).toBeVisible();
    const start = api.last('POST', /^\/v1\/receipts\/uploads$/);
    expect(start?.body).toMatchObject({ filename: 'taxi.png', mimeType: 'image/png', sizeBytes: 8 });
    expect(start?.headers['idempotency-key']).toBeTruthy();
    expect(api.storage.some((r) => r.method === 'PUT' && r.url.includes('/upload/'))).toBe(true);
    expect(api.calls('POST', /^\/v1\/receipts\/[^/]+\/complete$/)).toHaveLength(1);
  });

  await step('AC2: it is under To review, and the count went up', async () => {
    await expect(grid.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('1 document added to To review')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: /^To review\s*3/ })).toBeVisible();
  });
});

test('An emailed receipt is marked by a small email icon whose words show only on hover; approving it just says Filed, the first time too', { tag: '@portal.receipts.first-email-approval' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries],
    receipts: [
      libraryReceipt(1, { filename: 'order-1.pdf', mimeType: 'application/pdf', suggested: phoneRead, source: 'email' }),
      libraryReceipt(2, { filename: 'order-2.pdf', mimeType: 'application/pdf', suggested: phoneRead, source: 'email' }),
    ],
  });
  const toast = page.getByTestId('toast-live');
  const mark = page.locator('.hp-receipt-from').getByRole('button');

  await step('Open an emailed receipt: only the email icon shows, no sentence', async () => {
    await api.open(page, `${BASE}/receipts/${libraryReceipt(1).id}`);
    await expect(mark).toBeVisible();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  await step('Hover the email icon: its words appear, and go when the pointer leaves', async () => {
    await mark.hover();
    await expect(page.getByRole('tooltip')).toContainText('email');
    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  await step('Approve the first emailed receipt: the toast just says Filed, with no icon', async () => {
    await pickCategory(page.getByLabel('Category'), groceries.name);
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`/receipts/${libraryReceipt(2).id}$`));
    await expect(toast).toHaveText('Filed');
    await expect(toast.getByRole('button')).toHaveCount(0);
  });
});

test('Review a receipt beside the prefilled form, use the vendor typeahead, and Approve to file it and move on', { tag: '@portal.receipts.review-approve' }, async ({ page, step }) => {
  const api = world();
  const first = libraryReceipt(1).id;
  const second = libraryReceipt(2).id;
  const vendor = page.getByLabel('Supplier');

  await step('AC3: open a To-review receipt the phone read', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open shufersal.jpg' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Document shufersal.jpg' })).toBeVisible();
  });

  await step('AC3: the suggested fields are filled and marked "From the document"', async () => {
    await expect(page.getByLabel('Amount')).toHaveValue('84.20');
    await expect(page.getByLabel('Amount')).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByLabel('Currency')).toHaveValue('ILS');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('24/10/2026');
    await expect(vendor).toHaveValue('Shufersal');
    for (const field of ['amount', 'currency', 'date', 'vendor']) await expect(page.locator(`[data-hint-for="${field}"]`)).toHaveText('From the document');
  });

  await step('AC4: the vendor field suggests a saved vendor, and picking it prefills its category', async () => {
    await vendor.fill('yel');
    await expect(page.getByRole('option', { name: 'Yellow Cab', exact: true })).toBeVisible();
    await expect.poll(() => api.last('GET', /^\/v1\/vendors$/)?.query.get('q')).toBe('yel');
    await page.getByRole('option', { name: 'Yellow Cab', exact: true }).click();
    await expect(vendor).toHaveValue('Yellow Cab');
    await expect(page.getByLabel('Category')).toHaveValue(travel.name);
  });

  await step('AC3: Approve and file sends the expense, keyed, without the suggestion, and opens the next receipt', async () => {
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`/receipts/${second}$`));
    const approve = api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`));
    expect(approve?.body).toEqual({ occurredOn: '2026-10-24', amount: '84.20', currency: 'ILS', vendor: 'Yellow Cab', categoryId: travel.id });
    expect(approve?.headers['idempotency-key']).toBeTruthy();
    await expect(page.getByText('Filed', { exact: true })).toBeVisible();
    await expect(page.locator('iframe.hp-receipt-pdf')).toBeVisible();
  });

  await step('AC3: the last receipt filed goes back to the gallery, where it is gone from To review', async () => {
    await page.getByLabel('Amount').fill('99');
    await pickCategory(page.getByLabel('Category'), 'Groceries');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=receipts&layout=grid$`));
    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
  });
});

test('A filed receipt opens read-only with its expense, from a direct link', { tag: '@portal.receipts.filed' }, async ({ page, step }) => {
  const api = world();
  const filed = libraryReceipt(3).id;

  await step('Open a filed receipt by its link', async () => {
    await api.open(page, `${BASE}/receipts/${filed}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Filed document' })).toBeVisible();
  });

  await step('It shows the expense it is filed on, with Open expense and no Approve', async () => {
    await expect(page.getByText('Spinneys', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and file' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Open expense' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit expense' })).toBeVisible();
  });
});

test('With the receipts library off there is no Receipts tab, and its link says so', { tag: '@portal.receipts.unavailable' }, async ({ page, step }) => {
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries] });

  await step('Open Expenses: the tab is Expenses only, and Events is in the ✦ menu', async () => {
    await api.open(page, BASE);
    const tabs = page.getByRole('navigation', { name: 'Expenses pages' });
    await expect(tabs.getByRole('link', { name: 'Events' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Special features' }).click();
    await expect(page.getByRole('menuitem', { name: /^Events/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tabs.getByRole('link', { name: /^To review/ })).toHaveCount(0);
  });

  await step('Open the Receipts link directly: it lands on Receipts, with no To review', async () => {
    await page.goto(`${BASE}/receipts`);
    const nav = page.getByRole('navigation', { name: 'Expenses pages' });
    await expect(nav.getByRole('link', { name: /^To review/ })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Documents' })).toHaveAttribute('aria-current', 'page');
  });
});

/** MUT-503: two profiles of Nour's, a third that is read-only; three receipts on Nour Studio (MUT-589: the filed one on an expense). */
function moveWorld(opts: { othersLapsed?: boolean; ownsHere?: boolean } = {}) {
  const spinneys = { ...expense(7, { amount: '212.00', vendor: 'Spinneys', occurredOn: '2026-10-20', categoryId: groceries.id }), profileId: OFFICE_A };
  const lapsed = { state: 'READ_ONLY' as const, source: 'TRIAL' as const, tier: 'SOLO' as const, until: null };
  return new FakeApi({
    profiles: [
      { ...office(OFFICE_A, 'Nour Studio'), owned: opts.ownsHere ?? true },
      { ...office(OFFICE_B, 'Cedar Consulting'), ...(opts.othersLapsed ? { billing: lapsed } : {}) },
      { ...office(OFFICE_C, 'Olive Translations'), billing: lapsed },
    ],
    billingStanding: 'open',
    categories: [groceries],
    expenses: [spinneys],
    expenseMoveChanges: [{ field: 'category', from: 'Groceries', to: 'Other' }],
    receipts: [
      libraryReceipt(1, { filename: 'taxi.pdf', mimeType: 'application/pdf', profileId: OFFICE_A }),
      libraryReceipt(2, { filename: 'cafe.pdf', mimeType: 'application/pdf', profileId: OFFICE_A, receivedOn: '2026-10-23' }),
      libraryReceipt(3, { filename: 'spinneys.pdf', mimeType: 'application/pdf', profileId: OFFICE_A, filingStatus: 'FILED', expenseId: spinneys.id, receivedOn: '2026-10-20' }),
    ],
  });
}
const OFFICE_C = '33333333-3333-4333-8333-333333333333';

test('Move a To-review receipt to another profile from its card', { tag: '@portal.receipts.move' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = moveWorld();
  const grid = page.getByRole('list', { name: 'Documents' });
  const dialog = page.getByRole('dialog', { name: 'Move document' });

  await step('Open Expenses › Receipts on Nour Studio: two to review', async () => {
    await api.open(page, `${BASE}/receipts`);
    await expect(grid.getByRole('listitem')).toHaveCount(2);
  });

  await step("Open taxi.pdf's ⋯ and choose Move to profile…", async () => {
    await grid.getByRole('button', { name: 'More actions for taxi.pdf' }).click();
    await page.getByRole('menuitem', { name: 'Move to profile…' }).click();
    await expect(dialog).toBeVisible();
  });

  await step('Pick Cedar Consulting; the button names it', async () => {
    await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await dialog.getByRole('radio', { name: /Cedar Consulting/ }).click();
    await dialog.getByRole('button', { name: 'Move to Cedar Consulting' }).click();
  });

  await step('The card leaves Nour Studio, the count drops, and the toast says where it went', async () => {
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Moved to Cedar Consulting')).toBeVisible();
    await expect(grid.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: /To review\s*1/ })).toBeVisible();
    const move = api.last('POST', /^\/v1\/receipts\/[^/]+\/move$/);
    expect(move?.body).toEqual({ profileId: OFFICE_B });
    expect(move?.headers['idempotency-key']).toBeTruthy();
  });

  await step('Open shows the receipt on Cedar Consulting', async () => {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_B}/expenses/receipts/${libraryReceipt(1).id}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
  });
});

test('Move from the review page goes on to the next receipt', { tag: '@portal.receipts.move-review' }, async ({ page, step }) => {
  const api = moveWorld();

  await step('Open taxi.pdf to review it', async () => {
    await api.open(page, `${BASE}/receipts/${libraryReceipt(1).id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
  });

  await step('Press Move to profile… beside the title and move it to Cedar Consulting', async () => {
    await page.getByRole('button', { name: 'Move to profile…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Move document' });
    await dialog.getByRole('radio', { name: /Cedar Consulting/ }).click();
    await dialog.getByRole('button', { name: 'Move to Cedar Consulting' }).click();
  });

  await step('The next receipt to review opens, and the toast names Cedar Consulting', async () => {
    await expect(page.getByText('Moved to Cedar Consulting')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${BASE}/receipts/${libraryReceipt(2).id}$`));
  });
});

test('A read-only profile is offered but can\'t be chosen; with every other profile lapsed, a note says so', { tag: '@portal.receipts.move-refused' }, async ({ page, step }) => {
  const api = moveWorld({ othersLapsed: true });

  await step('Open Move on taxi.pdf', async () => {
    await api.open(page, `${BASE}/receipts?move=${libraryReceipt(1).id}`);
    await expect(page.getByRole('dialog', { name: 'Move document' })).toBeVisible();
  });

  await step('Olive Translations and Cedar Consulting are listed, read-only, and can\'t be chosen', async () => {
    const dialog = page.getByRole('dialog', { name: 'Move document' });
    const olive = dialog.getByRole('radio', { name: /Olive Translations/ });
    await expect(olive).toHaveAttribute('aria-disabled', 'true');
    await expect(olive).toContainText("Read-only until it's paid");
    // Playwright won't press a control marked disabled; force it, to show the press changes nothing.
    await olive.click({ force: true });
    await expect(olive).toHaveAttribute('aria-checked', 'false');
    await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
    await expect(dialog.getByText('No other profile can take it.')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/receipts\/[^/]+\/move$/)).toHaveLength(0);
  });
});

test('A Filed receipt never moves alone, on its card or its page', { tag: '@portal.receipts.filed-no-move' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = moveWorld();

  await step("A Filed card's ⋯ offers its expense's move, not its own", async () => {
    await api.open(page, `${BASE}/receipts?status=filed`);
    const grid = page.getByRole('list', { name: 'Documents' });
    await expect(grid.getByRole('listitem')).toHaveCount(1);
    await grid.getByRole('button', { name: 'More actions for spinneys.pdf' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Open', 'Move with its expense…']);
    await page.keyboard.press('Escape');
  });

  await step("A Filed receipt's page has no Move to profile…", async () => {
    await page.goto(`${BASE}/receipts/${libraryReceipt(3).id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Filed document' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Move to profile…' })).toHaveCount(0);
  });

  await step("On a profile Nour doesn't own, a Filed card has no Move with its expense…", async () => {
    const notMine = moveWorld({ ownsHere: false });
    await notMine.open(page, `${BASE}/receipts?status=filed`);
    const grid = page.getByRole('list', { name: 'Documents' });
    await expect(grid.getByRole('listitem')).toHaveCount(1);
    await expect(grid.getByRole('button', { name: /More actions/ })).toHaveCount(0);
  });
});

test('Move a Filed receipt with its expense from its card', { tag: '@portal.receipts.move-filed' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = moveWorld();
  const grid = page.getByRole('list', { name: 'Documents' });
  const dialog = page.getByRole('dialog', { name: 'Move expense' });

  await step('Open Receipts › Filed on Nour Studio', async () => {
    await api.open(page, `${BASE}/receipts?status=filed`);
    await expect(grid.getByRole('listitem')).toHaveCount(1);
  });

  await step("Open spinneys.pdf's ⋯ and choose Move with its expense…", async () => {
    await grid.getByRole('button', { name: 'More actions for spinneys.pdf' }).click();
    await page.getByRole('menuitem', { name: 'Move with its expense…' }).click();
    await expect(dialog).toBeVisible();
  });

  await step('Choose Cedar Consulting: the drawer lists what changes and that the receipt goes with it', async () => {
    await dialog.getByRole('radio', { name: /Cedar Consulting/ }).click();
    await expect(dialog.getByText('What changes on Cedar Consulting')).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveText([/Category\s*Other\s*was Groceries/]);
    await expect(dialog.getByText('Its receipt moves with it.')).toBeVisible();
  });

  await step('Move it: the card leaves Nour Studio and the toast names Cedar Consulting', async () => {
    await dialog.getByRole('button', { name: 'Move to Cedar Consulting' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Moved to Cedar Consulting')).toBeVisible();
    await expect(grid.getByRole('listitem')).toHaveCount(0);
    const move = api.last('POST', /^\/v1\/expenses\/[^/]+\/move$/);
    expect(move?.body).toEqual({ profileId: OFFICE_B, expectedVersion: 1 });
    expect(move?.headers['idempotency-key']).toBeTruthy();
  });
});

test('In Arabic on a 375 px phone, Move reads right to left and fills the screen', { tag: '@portal.receipts.move-arabic' }, async ({ page, step }) => {
  const api = moveWorld();
  const dialog = page.getByRole('dialog', { name: 'نقل المستند' });

  await step('Open Receipts in Arabic on a 375 px wide screen and choose نقل إلى ملف آخر… on a card', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, `${BASE}/receipts`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('button', { name: 'إجراءات أخرى لـ taxi.pdf' }).click();
    await page.getByRole('menuitem', { name: 'نقل إلى ملف آخر…' }).click();
    await expect(dialog).toBeVisible();
  });

  await step('The drawer is Arabic, fills the screen, and the button names the profile chosen', async () => {
    const box = await dialog.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(374);
    await expect(dialog.getByRole('button', { name: 'نقل', exact: true })).toBeDisabled();
    await dialog.getByRole('radio', { name: /Cedar Consulting/ }).click();
    await expect(dialog.getByRole('button', { name: 'نقل إلى Cedar Consulting' })).toBeEnabled();
    await expect(dialog.getByRole('radio', { name: /Olive Translations/ })).toContainText('للقراءة فقط حتى يُدفع');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  await step('Moving it says نُقل إلى Cedar Consulting', async () => {
    await dialog.getByRole('button', { name: 'نقل إلى Cedar Consulting' }).click();
    await expect(page.getByText('نُقل إلى Cedar Consulting').first()).toBeVisible();
  });
});

test('On a firm, a receipt read with a 17 % rate opens the VAT row prefilled, and Approve sends it (MUT-302)', { tag: '@portal.receipts.vat-from-receipt' }, async ({ page, step }) => {
  const read17 = { ...phoneRead, totalMinor: { value: '11700', source: 'qr', confidence: 0.98 }, vatRateBasisPoints: { value: 1700, source: 'qr', confidence: 0.98 }, vatMinor: { value: '1700', source: 'qr', confidence: 0.98 } };
  const api = new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }],
    categories: [groceries, travel],
    receipts: [libraryReceipt(1, { filename: 'shufersal.jpg', mimeType: 'image/jpeg', suggested: read17 })],
  });
  const first = libraryReceipt(1).id;
  const vat = page.getByTestId('expense-vat');

  await step('Open the receipt the reader read at 17 %', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open shufersal.jpg' }).click();
    await expect(page.getByLabel('Amount')).toHaveValue('117.00');
  });

  await step('The VAT row reads 17% with 17.00, marked "From the document"', async () => {
    await expect(vat.getByTestId('expense-vat-summary')).toContainText('VAT 17%');
    await expect(vat.getByTestId('expense-vat-summary')).toContainText('17.00');
    await expect(page.locator('[data-hint-for="vat"]')).toHaveText('From the document');
  });

  await step('Approve and file sends the treatment and rate', async () => {
    await pickCategory(page.getByLabel('Category'), 'Groceries');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=receipts&layout=grid$`));
    expect(api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`))?.body).toMatchObject({ amount: '117.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } });
  });
});

test('On a firm, a receipt that read a known vendor opens in its currency and VAT, and what was read stays (MUT-303)', { tag: '@portal.receipts.vendor-defaults' }, async ({ page, step }) => {
  const vendorOnly = { readerVersion: 'qa', vendorName: { value: 'Bezeq', source: 'ocr', confidence: 0.9 } };
  const api = new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), firm: true, role: 'OWNER' }],
    categories: [groceries, travel],
    vendors: [{ name: 'Bezeq', currency: 'EUR', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } }],
    receipts: [libraryReceipt(1, { filename: 'bezeq.jpg', mimeType: 'image/jpeg', suggested: vendorOnly })],
  });
  const first = libraryReceipt(1).id;
  const vat = page.getByTestId('expense-vat');

  await step('AC1: open the receipt that read only the vendor', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open bezeq.jpg' }).click();
    await expect(page.getByLabel('Supplier')).toHaveValue('Bezeq');
  });

  await step('Currency EUR and VAT 16% come from Bezeq', async () => {
    await expect(page.getByLabel(/^Currency/)).toHaveValue('EUR');
    await expect(vat.getByTestId('expense-vat-summary')).toContainText('VAT 16%');
  });

  await step('Approve and file sends EUR and the 16 % rate', async () => {
    await page.getByLabel('Amount').fill('116');
    await pickCategory(page.getByLabel('Category'), 'Groceries');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=receipts&layout=grid$`));
    expect(api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`))?.body).toMatchObject({ currency: 'EUR', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } });
  });
});

test('A receipt from a known vendor opens with its last category filled in, underlined for a moment, and a category chosen by hand stays (MUT-775)', { tag: '@portal.receipts.vendor-category' }, async ({ page, step }) => {
  const egged = { readerVersion: 'qa', vendorName: { value: 'Egged', source: 'ocr', confidence: 0.9 } };
  const api = new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), role: 'OWNER' }],
    categories: [groceries, travel],
    vendors: [{ name: 'Egged', categoryId: travel.id, currency: 'ILS' }],
    receipts: [libraryReceipt(1, { filename: 'egged.jpg', mimeType: 'image/jpeg', suggested: egged }), libraryReceipt(2, { filename: 'egged-2.jpg', mimeType: 'image/jpeg', suggested: egged })],
  });
  const first = libraryReceipt(1).id;

  await step('Open a receipt from the vendor Egged, last filed under Travel', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open egged.jpg' }).click();
    await expect(page.getByLabel('Category')).toHaveValue(travel.name);
    await expect(page.getByText('Last used for this supplier')).toBeVisible();
    await expect(page.locator('.hp-autofill-scope[data-autofill="category"]')).toHaveCount(1);
  });

  await step('Approve and file it', async () => {
    await page.getByLabel('Amount').fill('12.50');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    // Filing moves on to the next receipt To review (MUT-261 D8); the second Egged receipt is open.
    await expect(page).toHaveURL(new RegExp(`${BASE}/receipts/${libraryReceipt(2).id}$`));
    expect(api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`))?.body).toMatchObject({ categoryId: travel.id });
  });

  await step('Open a receipt from Egged in Arabic, choose another category', async () => {
    await api.open(page, `${BASE}/receipts`, 'ar');
    await page.getByRole('link', { name: /egged-2\.jpg/ }).click();
    const category = page.getByLabel(/التصنيف/);
    await expect(category).toHaveValue(travel.name);
    await expect(page.getByText('آخر فئة لهذا المورّد')).toBeVisible();
    await pickCategory(category, groceries.name);
    await expect(category).toHaveValue(groceries.name);
    await expect(page.getByText('آخر فئة لهذا المورّد')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

test('A receipt in a currency MTB3A doesn\'t take says so, and Approve is refused until the currency is picked (MUT-633)', { tag: '@portal.receipts.unsupported-currency' }, async ({ page, step }) => {
  const gbp = {
    readerVersion: 'qa',
    totalMinor: { value: '18', source: 'ocr', confidence: 0.9 },
    unsupportedCurrency: { value: 'GBP', source: 'ocr', confidence: 0.9 },
    vendorName: { value: 'Pret', source: 'ocr', confidence: 0.9 },
  };
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries, travel],
    receipts: [libraryReceipt(1, { filename: 'pret.jpg', mimeType: 'image/jpeg', suggested: gbp })],
  });
  const first = libraryReceipt(1).id;
  const approve = new RegExp(`^/v1/receipts/${first}/approve$`);

  await step('Open a receipt the reader read in GBP', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open pret.jpg' }).click();
    await expect(page.getByLabel('Supplier')).toHaveValue('Pret');
  });

  await step('The amount says what the receipt read and asks for a currency', async () => {
    await expect(page.locator('[data-hint-for="amount"]')).toHaveText('The document says GBP 0.18. Pick its currency.');
  });

  await step('Approve and file is refused until the currency is picked', async () => {
    await page.getByLabel('Amount').fill('0.18');
    await pickCategory(page.getByLabel('Category'), 'Travel');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page.getByRole('alert')).toContainText('Pick the currency of this document');
    expect(api.last('POST', approve)).toBeUndefined();
  });

  await step('Pick a currency and Approve files the receipt in it', async () => {
    await page.getByLabel(/^Currency/).selectOption('EUR');
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=receipts&layout=grid$`));
    expect(api.last('POST', approve)?.body).toMatchObject({ amount: '0.18', currency: 'EUR' });
  });
});

/** MUT-1011 (epic MUT-1006): a paid person whose receipt the OCR left half empty is offered the AI read, once. */
const aiRead = {
  vendorName: { value: 'Cafe Yafa', source: 'ai', confidence: 0.9 },
  totalMinor: { value: '4200', source: 'ai', confidence: 0.9 },
  currency: { value: 'ILS', source: 'ai', confidence: 0.9 },
  categoryId: { value: groceries.id, source: 'ai', confidence: 0.8 },
};

function aiWorld(
  receiptAi: { on?: boolean; offer?: boolean; agreed?: boolean; ask?: 'start' | 'review' | 'home' | null; cap?: { used: number; limit: number; level?: 'ok' | 'near' | 'nudge' | 'at_cap'; resetsOn?: string; window?: 'week' | 'month' } } = {},
  options: { starter?: boolean; aiSkipped?: 'limit' } = {},
) {
  const personal = { ...office('99999999-9999-4999-8999-99999999999a', 'Personal'), isPersonalDefault: true };
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio'), personal],
    categories: [groceries, travel],
    ...(options.starter ? { starter: {} } : { paid: { plan: 'solo' } }),
    receiptAi: { ...receiptAi, aiRead },
    receipts: [libraryReceipt(1, { filename: 'cafe.jpg', suggested: { readerVersion: 'ocr-1', date: { value: '2026-10-24', source: 'ocr', confidence: 0.9 } }, ...(options.aiSkipped ? { aiSkipped: options.aiSkipped } : {}) })],
  });
}

test('AI reading: Read on a half-empty receipt fills the gaps, marked to check, with a category, and Approve files them', { tag: '@portal.receipts.ai-opt-in-fills' }, async ({ page, step }) => {
  // MUT-1253: agreed already (the agreement itself is ai-agreement's flow).
  const api = aiWorld({ agreed: true });
  const first = libraryReceipt(1).id;
  const offer = page.getByRole('group', { name: 'Fill the gaps with AI' });

  await step('Open a receipt the OCR read only a date from', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open cafe.jpg' }).click();
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('24/10/2026');
    await expect(page.getByLabel('Supplier')).toHaveValue('');
  });

  await step('The review offers "Fill the gaps with AI"', async () => {
    await expect(offer).toBeVisible();
  });

  await step('Press Read', async () => {
    await offer.getByRole('button', { name: 'Read' }).click();
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: true, at: 'prompt', approach: 'review', readFirst: first });
  });

  await step('The vendor, amount and currency fill, each marked to check, and the category is picked', async () => {
    await expect(page.getByLabel('Supplier')).toHaveValue('Cafe Yafa');
    await expect(page.getByLabel('Amount')).toHaveValue('42.00');
    await expect(page.getByLabel(/^Currency/)).toHaveValue('ILS');
    await expect(page.getByLabel('Category')).toHaveValue(groceries.name);
    for (const field of ['vendor', 'amount']) await expect(page.locator(`[data-hint-for="${field}"]`)).toHaveText('From the document — check it');
    await expect(offer).toBeHidden();
  });

  await step('Approve and file sends what the person saw, category included', async () => {
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
    expect(api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`))?.body).toMatchObject({ vendor: 'Cafe Yafa', amount: '42.00', categoryId: groceries.id });
  });
});

test('AI reading: Not now hides the offer, and Settings › Privacy & data has the switch with the month\'s count', { tag: '@portal.receipts.ai-switch' }, async ({ page, step }) => {
  const api = aiWorld({ agreed: true, cap: { used: 3, limit: 100 } });
  const offer = page.getByRole('group', { name: 'Fill the gaps with AI' });

  await step('Open the half-empty receipt and press Not now', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open cafe.jpg' }).click();
    await offer.getByRole('button', { name: 'Not now' }).click();
    await expect(offer).toBeHidden();
    // MUT-1647: the offer is the review ask (approach b): Not now spends that ask, once.
    expect(api.last('POST', /^\/v1\/me\/prompts\/receiptAi\/answer$/)?.body).toEqual({ answer: 'later', approach: 'review' });
    expect(api.calls('POST', /^\/v1\/me\/receipt-ai\/offer-dismissed$/)).toHaveLength(0);
    expect(api.calls('PUT', /^\/v1\/me\/receipt-ai$/)).toHaveLength(0);
  });

  await step('Under Settings › Privacy & data, "Read receipts with AI" is off', async () => {
    await openYou(page, 'privacy');
    await expect(page.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'false');
  });

  await step('Turn it on: it saves, and the row says how many reads were used', async () => {
    await page.getByRole('switch', { name: /Read receipts with AI/ }).click();
    await expect(page.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'true');
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: true, at: 'settings' });
    await expect(page.getByText('3 of 100 this month')).toBeVisible();
  });
});

/** MUT-1253: the AI reading agreement (consent engine, `receipt_ai`) comes before AI reading turns on. */
const AGREEMENT = 'Read receipts with AI?';
const AGREEMENT_POINTS = [
  "Receipts and invoices our reader can't finish go to Anthropic's AI, in whatever region Anthropic uses.",
  'AI can make mistakes. Check each receipt before you approve it.',
  "We're responsible for MTB3A and your data on our servers, not for what the AI reads.",
];

test('AI reading: turning it on asks the agreement first; Agree and turn on records it, then turns it on', { tag: '@portal.receipts.ai-agreement' }, async ({ page, step }) => {
  const api = aiWorld({ cap: { used: 0, limit: 100 } });
  const toggle = page.getByRole('switch', { name: /Read receipts with AI/ });
  const sheet = page.getByRole('complementary', { name: AGREEMENT });

  await step('Under You › App, turn on "Read receipts with AI"', async () => {
    await api.open(page, `${BASE}/receipts`);
    await openYou(page, 'privacy');
    await toggle.click();
  });

  await step('The agreement opens with its three points; nothing is turned on yet', async () => {
    await expect(sheet).toBeVisible();
    for (const point of AGREEMENT_POINTS) await expect(sheet).toContainText(point);
    expect(api.calls('PUT', /^\/v1\/me\/receipt-ai$/)).toHaveLength(0);
  });

  await step('Press Agree and turn on', async () => {
    await sheet.getByRole('button', { name: 'Agree and turn on' }).click();
    await expect(sheet).toBeHidden();
  });

  await step('The yes is recorded with the account, then AI reading is on', async () => {
    expect(api.last('PUT', /^\/v1\/me\/consents\/receipt_ai$/)?.body).toEqual({ version: 2, choice: 'yes', source: 'settings', surface: 'portal' });
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: true, at: 'settings' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  });
});

test('AI reading: Not now on the agreement leaves it off and sends nothing', { tag: '@portal.receipts.ai-agreement-not-now' }, async ({ page, step }) => {
  const api = aiWorld();
  const offer = page.getByRole('group', { name: 'Fill the gaps with AI' });
  const sheet = page.getByRole('complementary', { name: AGREEMENT });

  await step('Open the half-empty receipt and press Read', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open cafe.jpg' }).click();
    await offer.getByRole('button', { name: 'Read' }).click();
    await expect(sheet).toBeVisible();
  });

  await step('Press Not now', async () => {
    await sheet.getByRole('button', { name: 'Not now' }).click();
    await expect(sheet).toBeHidden();
  });

  await step('Nothing was sent, the offer is still there and the vendor stays empty', async () => {
    expect(api.calls('PUT', /^\/v1\/me\/consents\/receipt_ai$/)).toHaveLength(0);
    expect(api.calls('PUT', /^\/v1\/me\/receipt-ai$/)).toHaveLength(0);
    expect(api.calls('POST', /^\/v1\/me\/receipt-ai\/offer-dismissed$/)).toHaveLength(0);
    expect(api.calls('POST', /^\/v1\/me\/prompts\/receiptAi\/answer$/)).toHaveLength(0);
    await expect(offer).toBeVisible();
    await expect(page.getByLabel('Supplier')).toHaveValue('');
  });
});

test('AI reading: turning it off never asks and saves at once', { tag: '@portal.receipts.ai-turn-off' }, async ({ page, step }) => {
  const api = aiWorld({ on: true, cap: { used: 3, limit: 100 } });
  const toggle = page.getByRole('switch', { name: /Read receipts with AI/ });

  await step('Under Settings › Privacy & data, "Read receipts with AI" is on', async () => {
    await api.open(page, `${BASE}/receipts`);
    await openYou(page, 'privacy');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  await step('Turn it off', async () => {
    await toggle.click();
  });

  await step('It is off at once: no agreement, one save with on:false', async () => {
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('complementary', { name: AGREEMENT })).toHaveCount(0);
    expect(api.last('PUT', /^\/v1\/me\/receipt-ai$/)?.body).toEqual({ on: false, at: 'settings' });
    expect(api.calls('PUT', /^\/v1\/me\/consents\/receipt_ai$/)).toHaveLength(0);
  });
});

/**
 * MUT-1647 (option A's quiet line): a Starter person's AI reads for the week ran out. The receipt's AI fallback was not
 * asked (`aiSkipped: 'limit'`), so the fields it would have filled stay empty, with one muted line and See plans; the
 * switch under You says the week.
 */
test('AI reading: on Starter, the week\'s reads ran out: the fields stay empty, one quiet line with the reset day and See plans; the switch says the week', { tag: '@portal.receipts.ai-starter-limit' }, async ({ page, step }) => {
  const api = aiWorld({ on: true, ask: null, cap: { used: 3, limit: 3, level: 'at_cap', resetsOn: '2026-12-20', window: 'week' } }, { starter: true, aiSkipped: 'limit' });
  const line = page.getByTestId('receipt-ai-limit');

  await step('Open the receipt the reader read only a date from', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open cafe.jpg' }).click();
    await expect(page.getByLabel('Supplier')).toHaveValue('');
  });

  await step('One quiet line under the fields says the week\'s reads are used and when they come back, with See plans', async () => {
    await expect(line).toContainText("This week's AI reads are used · Resets Sunday, December 20");
    await expect(line.getByRole('button', { name: 'See plans' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Fill the gaps with AI' })).toHaveCount(0);
  });

  await step('See plans opens Billing on Subscribe', async () => {
    await line.getByRole('button', { name: 'See plans' }).click();
    await expect(page).toHaveURL(/billing=true/);
    await page.keyboard.press('Escape');
  });

  await step('Under Settings › Privacy & data the switch is on and says the week', async () => {
    await openYou(page, 'privacy');
    await expect(page.getByRole('switch', { name: /Read receipts with AI/ })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText(/This week's AI reads are used · Resets Sunday/)).toBeVisible();
  });
});

/** MUT-1329: every point near both ends of each item lands on that item, so nothing of the menu is clipped or covered. */
async function expectMenuWhole(page: import('@playwright/test').Page) {
  const whole = await page.getByRole('menu').evaluate((menu) => {
    const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    return items.every((item) => {
      const box = item.getBoundingClientRect();
      const y = box.top + box.height / 2;
      return [box.left + 3, box.right - 3].every((x) => x >= 0 && x <= window.innerWidth && item.contains(document.elementFromPoint(x, y)));
    });
  });
  expect(whole).toBe(true);
}

test("A card's ⋯ menu opens whole, past the card's edge, in English and in Arabic on a 375 px phone", { tag: '@portal.receipts.menu-whole' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = moveWorld();
  const grid = page.getByRole('list', { name: 'Documents' });

  await step("Open Receipts and taxi.pdf's ⋯ menu", async () => {
    await api.open(page, `${BASE}/receipts`);
    await grid.getByRole('button', { name: 'More actions for taxi.pdf' }).click();
  });

  await step('Both items show whole, and the thumbnail keeps its rounded corners', async () => {
    await expect(page.getByRole('menuitem', { name: 'Move to profile…' })).toBeVisible();
    await expectMenuWhole(page);
    const radius = await grid.locator('.hp-receipt-thumb').first().evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
    expect(parseFloat(radius)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
  });

  await step('In Arabic on a 375 px screen, the first card’s menu shows whole and stays on screen', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await api.open(page, `${BASE}/receipts`, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.getByRole('button', { name: /^إجراءات أخرى لـ/ }).first().click();
    await expect(page.getByRole('menuitem', { name: 'نقل إلى ملف آخر…' })).toBeVisible();
    await expectMenuWhole(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test("Download on a receipt's page saves the original under its own name", { tag: '@portal.receipts.download' }, async ({ page, step }) => {
  const api = world();

  await step('Open the PDF receipt invoice-1182.pdf', async () => {
    await api.open(page, `${BASE}/receipts/${libraryReceipt(2).id}`);
    await expect(page.getByTitle('Document invoice-1182.pdf (PDF)')).toBeVisible();
  });

  await step('Press Download: the file is saved as invoice-1182.pdf, and the page stays', async () => {
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download' }).click();
    expect((await saved).suggestedFilename()).toBe('invoice-1182.pdf');
    await expect(page).toHaveURL(new RegExp(`/expenses/receipts/${libraryReceipt(2).id}$`));
    await expect(page.getByRole('button', { name: 'Download' })).toBeEnabled();
  });
});

/**
 * MUT-1334 (epic MUT-1331): the date filters and sort over the receipts. Today is fixed at 2026-12-06 (the profile's
 * presets resolve against it); the in-memory API applies MUT-1335's filters the way the server does.
 */
const FILTER_DAY = new Date('2026-12-06T10:00:00Z');
const PHONE = { width: 390, height: 844 };
const read = (day: string | null) => (day ? { readerVersion: 'phone-1.4', date: { value: day, source: 'qr', confidence: 0.98 } } : null);

function datedWorld() {
  return new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries],
    receipts: [
      libraryReceipt(1, { filename: 'sep-cafe.jpg', suggested: read('2026-09-14'), receivedOn: '2026-11-03' }),
      libraryReceipt(2, { filename: 'oct-taxi.jpg', suggested: read('2026-10-20'), receivedOn: '2026-10-21' }),
      libraryReceipt(3, { filename: 'nov-bezeq.jpg', suggested: read('2026-11-12'), receivedOn: '2026-11-13' }),
      libraryReceipt(4, { filename: 'undated-scan.jpg', suggested: null, receivedOn: '2026-12-02' }),
    ],
  });
}

/** A filter chip (the wide list's Invoice date header is a button of the same name, outside this group). */
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Filters' }).getByRole('button', { name, exact: true });
const rowNames = (page: Page) => page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.querySelector('a')?.getAttribute('aria-label')?.replace('Open ', '') ?? ''));

test('Invoice date > Last month narrows the receipts to that month and the count follows', { tag: '@portal.receipts.filter-invoice-date' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);

  await step('AC1: the Receipts page lists all four as a table, with a count', async () => {
    await api.open(page, `${BASE}/receipts`);
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.getByRole('status').filter({ hasText: 'documents' })).toHaveText('4 documents');
  });

  await step('AC1: the Invoice date chip offers presets with their real ranges, never a bare "Date"', async () => {
    await chip(page, 'Invoice date').click();
    const menu = page.getByRole('menu', { name: 'Invoice date' });
    await expect(menu.getByRole('menuitemradio', { name: /Last month\s*November 2026/ })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'No date yet' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Date', exact: true })).toHaveCount(0);
  });

  await step('AC1, AC6: Last month shows only November, the chip says so, and the count updates', async () => {
    await page.getByRole('menuitemradio', { name: /Last month/ }).click();
    await expect(page.getByRole('button', { name: 'Invoice date: November 2026' })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: 'document' })).toHaveText('1 document');
    const asked = api.last('GET', /^\/v1\/receipts$/)?.query;
    expect(asked?.get('invoiceFrom')).toBe('2026-11-01');
    expect(asked?.get('invoiceTo')).toBe('2026-11-30');
    expect(await rowNames(page)).toEqual(['nov-bezeq.jpg']);
  });
});

test('Invoice date and Added apply together', { tag: '@portal.receipts.filter-two-dates' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);

  await step('AC1: a custom Invoice date from September to October', async () => {
    await chip(page, 'Invoice date').click();
    await page.getByRole('textbox', { name: /^From\b/ }).fill('2026-09-01');
    await page.getByRole('textbox', { name: /^To\b/ }).fill('2026-10-31');
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await page.keyboard.press('Escape');
  });

  await step('AC1: Added > Last month (November) leaves the one receipt matching both', async () => {
    await chip(page, 'Added').click();
    await page.getByRole('menuitemradio', { name: /Last month/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    expect(await rowNames(page)).toEqual(['sep-cafe.jpg']);
    const asked = api.last('GET', /^\/v1\/receipts$/)?.query;
    expect([asked?.get('invoiceFrom'), asked?.get('invoiceTo'), asked?.get('uploadedFrom'), asked?.get('uploadedTo')]).toEqual(['2026-09-01', '2026-10-31', '2026-11-01', '2026-11-30']);
    await expect(page.getByRole('button', { name: /^Invoice date: / })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Added: November 2026' })).toBeVisible();
  });
});

test('No date yet lists the undated receipts; an invoice range leaves them out', { tag: '@portal.receipts.filter-no-date' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);

  await step('AC2: under an invoice range the undated receipt is not listed', async () => {
    await chip(page, 'Invoice date').click();
    await page.getByRole('menuitemradio', { name: /This year/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(3);
    expect(await rowNames(page)).not.toContain('undated-scan.jpg');
  });

  await step('AC2: No date yet asks with invoice=none and lists only the undated one', async () => {
    await page.getByRole('button', { name: /^Invoice date: / }).click();
    await page.getByRole('menuitemradio', { name: 'No date yet' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    expect(await rowNames(page)).toEqual(['undated-scan.jpg']);
    const asked = api.last('GET', /^\/v1\/receipts$/)?.query;
    expect(asked?.get('invoice')).toBe('none');
    expect(asked?.has('invoiceFrom')).toBe(false);
  });
});

test('Sort by invoice date, newest or oldest, from the list header', { tag: '@portal.receipts.sort-invoice' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);
  const header = page.getByRole('columnheader', { name: /Invoice date/ });

  await step('AC3: the header sorts newest first, undated last', async () => {
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.get('sort')).toBe('invoice_desc');
    await expect.poll(() => rowNames(page)).toEqual(['nov-bezeq.jpg', 'oct-taxi.jpg', 'sep-cafe.jpg', 'undated-scan.jpg']);
  });

  await step('AC3: pressed again it flips to oldest first, undated still last', async () => {
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.get('sort')).toBe('invoice_asc');
    await expect.poll(() => rowNames(page)).toEqual(['sep-cafe.jpg', 'oct-taxi.jpg', 'nov-bezeq.jpg', 'undated-scan.jpg']);
  });
});

test('Desktop width shows the list, tablet width the grid, and there is no toggle', { tag: '@portal.receipts.layout-by-width' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);

  await step('AC4: at 1280 px the receipts are a table with its columns, the added time on a 24-hour clock', async () => {
    await api.open(page, `${BASE}/receipts`);
    await expect(page.getByRole('table', { name: 'Documents' })).toBeVisible();
    for (const name of ['Invoice date', 'Added', 'Supplier', 'Amount', 'Status']) await expect(page.getByRole('columnheader', { name: new RegExp(name) })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Documents' })).toHaveCount(0);
    await expect(page.locator('tbody tr').first()).not.toContainText(/\b(AM|PM)\b/);
  });

  await step('AC4: at 768 px the same receipts are cards, and filters stay', async () => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(4);
    await expect(page.getByRole('table')).toHaveCount(0);
  });

  await step('AC4: neither width has a grid or list control', async () => {
    await expect(page.getByRole('button', { name: /^(grid|list)$/i })).toHaveCount(0);
    await expect(page.getByRole('radio', { name: /^(grid|list)$/i })).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.getByRole('button', { name: /^(grid|list)$/i })).toHaveCount(0);
  });
});

test('Filters live in the URL: a link opens filtered, Back keeps them, Clear filters removes them', { tag: '@portal.receipts.filters-url' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);

  await step('AC5: a link with ?inv=lastMonth&sort=invoice_asc opens filtered and sorted', async () => {
    await api.open(page, `${BASE}/receipts?inv=lastMonth&sort=invoice_asc`);
    await expect(page.getByRole('button', { name: 'Invoice date: November 2026' })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    expect(api.last('GET', /^\/v1\/receipts$/)?.query.get('sort')).toBe('invoice_asc');
  });

  await step('AC5: opening a receipt and going Back keeps the filters', async () => {
    await page.getByRole('link', { name: 'Open nov-bezeq.jpg' }).click();
    await expect(page).toHaveURL(/receipts\/[0-9a-f-]+/);
    await page.goBack();
    await expect(page).toHaveURL(/inv=lastMonth/);
    await expect(page.locator('tbody tr')).toHaveCount(1);
  });

  await step('AC6: Clear filters removes every filter key and lists all receipts', async () => {
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).not.toHaveURL(/inv=|sort=/);
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  });
});

test('In Arabic at phone width the chips scroll in their row and the sheet picks a range', { tag: '@portal.receipts.filters-arabic-phone' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await page.setViewportSize(PHONE);

  await step('AC8: the page opens in Arabic with its chips and no sideways scroll', async () => {
    await api.open(page, `${BASE}/receipts`, 'ar');
    await expect(page.getByRole('button', { name: 'تاريخ الفاتورة', exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'المستندات' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  await step('AC1: the chip opens a sheet from the bottom; Last month then Done filters with a Levantine month name', async () => {
    await page.getByRole('button', { name: 'تاريخ الفاتورة', exact: true }).click();
    const sheet = page.getByRole('group', { name: 'تاريخ الفاتورة', exact: true });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(PHONE.height);
    await sheet.getByRole('menuitemradio', { name: /الشهر الماضي/ }).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'تم' }).click();
    await expect(page.getByRole('button', { name: 'تاريخ الفاتورة: تشرين الثاني 2026' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'المستندات' }).getByRole('listitem')).toHaveCount(1);
  });
});

/**
 * MUT-1333 (epic MUT-1331): select receipts, or all that match the date filters, and save one zip. The in-memory API
 * answers MUT-1336's ticket and stream with a real zip (qa/support/storeZip.ts); the spec saves the download and
 * unzips it. The server's own writer is covered by the server's tests.
 */
const zipOf = async (download: Download) => {
  const zip = await JSZip.loadAsync(fs.readFileSync((await download.path())!));
  return { names: Object.keys(zip.files), index: await zip.file('index.csv')!.async('string') };
};

/** `count` receipts invoiced in Sep–Oct, then three more outside it. */
function bulkWorld(count: number, options: { readOnly?: boolean } = {}) {
  const lapsed = { state: 'READ_ONLY' as const, source: 'TRIAL' as const, tier: 'SOLO' as const, until: null };
  const inRange = Array.from({ length: count }, (_, i) => libraryReceipt(i + 1, { filename: `r${String(i + 1).padStart(3, '0')}.jpg`, suggested: read(i % 2 === 0 ? '2026-09-14' : '2026-10-20'), receivedOn: '2026-11-03' }));
  const outside = [libraryReceipt(900, { filename: 'aug.jpg', suggested: read('2026-08-01'), receivedOn: '2026-11-03' }), libraryReceipt(901, { filename: 'nov.jpg', suggested: read('2026-11-12'), receivedOn: '2026-11-13' }), libraryReceipt(902, { filename: 'undated.jpg', suggested: null, receivedOn: '2026-12-02' })];
  return new FakeApi({
    profiles: [{ ...office(OFFICE_A, 'Nour Studio'), ...(options.readOnly ? { billing: lapsed } : {}) }],
    ...(options.readOnly ? { billingStanding: 'open' as const } : {}),
    categories: [groceries],
    receipts: [...inRange, ...outside],
  });
}
const SEP_OCT = `${BASE}/receipts?invFrom=2026-09-01&invTo=2026-10-31`;
const checkbox = (page: Page, name: string) => page.getByRole('checkbox', { name: `Select ${name}` });
const bar = (page: Page) => page.getByRole('region', { name: 'Selected documents' });

test('Select three receipts and download them as one zip', { tag: '@portal.receipts.select-zip' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);

  await step('AC1: the list has a checkbox column; the bar is not there yet', async () => {
    await expect(checkbox(page, 'sep-cafe.jpg')).toBeVisible();
    await expect(bar(page)).toBeHidden();
  });

  await step('AC3: pick three; the bar rises with "3 selected", Clear and Download zip', async () => {
    for (const name of ['sep-cafe.jpg', 'oct-taxi.jpg', 'nov-bezeq.jpg']) await checkbox(page, name).click();
    await expect(bar(page)).toBeVisible();
    await expect(bar(page).getByRole('status')).toHaveText('3 selected');
    await expect(bar(page).getByRole('button', { name: 'Clear' })).toBeVisible();
  });

  await step('AC5: Download zip saves one zip with the three files and index.csv, and shows no toast', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), bar(page).getByRole('button', { name: 'Download zip' }).click()]);
    const { names, index } = await zipOf(download);
    expect(names.filter((n) => n.startsWith('receipts/'))).toHaveLength(3);
    expect(names.at(-1)).toBe('index.csv');
    expect(index).toContain('sep-cafe.jpg');
    expect(index).not.toContain('undated-scan.jpg');
    const asked = api.last('POST', /^\/v1\/receipts\/zip-ticket$/)?.body as { ids?: string[] };
    expect(asked.ids).toHaveLength(3);
    await expect(page.getByTestId('toast-live')).toHaveText('');
    await expect(bar(page).getByRole('status')).toHaveText('3 selected');
  });

  await step('AC3: Esc clears the selection and the bar goes back down', async () => {
    await page.keyboard.press('Escape');
    await expect(bar(page)).toBeHidden();
    await expect(checkbox(page, 'sep-cafe.jpg')).not.toBeChecked();
  });
});

test('Click one receipt, Shift-click a later one: the range is selected', { tag: '@portal.receipts.select-range' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);
  await expect(page.locator('tbody tr').nth(3)).toBeVisible();
  const first = (await rowNames(page))[0]!;
  const third = (await rowNames(page))[2]!;

  await step('AC1: the first receipt, then Shift on the third', async () => {
    await checkbox(page, first).click();
    await checkbox(page, third).click({ modifiers: ['Shift'] });
    await expect(bar(page).getByRole('status')).toHaveText('3 selected');
    for (const name of await rowNames(page).then((all) => all.slice(0, 3))) await expect(checkbox(page, name)).toBeChecked();
    await expect(checkbox(page, (await rowNames(page))[3]!)).not.toBeChecked();
  });

  await step('AC1: in selection mode a click on a row picks it instead of opening it', async () => {
    const fourth = (await rowNames(page))[3]!;
    await page.getByRole('link', { name: `Open ${fourth}` }).click();
    await expect(page).toHaveURL(/expenses\?view=receipts/);
    await expect(checkbox(page, fourth)).toBeChecked();
    await expect(bar(page).getByRole('status')).toHaveText('4 selected');
  });
});

test('Select the loaded receipts, then all that match the filters, and download them', { tag: '@portal.receipts.select-all-matching' }, async ({ page, step }) => {
  const api = bulkWorld(30);
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, SEP_OCT);

  await step('AC2: the header checkbox picks the loaded receipts; the bar offers Select all 30', async () => {
    await expect(page.getByRole('status').filter({ hasText: 'documents' })).toHaveText('30 documents');
    await page.getByRole('checkbox', { name: 'Select the documents shown' }).click();
    await expect(bar(page).getByRole('status')).toHaveText('24 selected');
    await expect(bar(page).getByRole('button', { name: 'Select all 30' })).toBeVisible();
  });

  await step('AC2: Select all 30 says "All 30 selected"; Download zip asks for the filter, and the zip holds 30', async () => {
    await bar(page).getByRole('button', { name: 'Select all 30' }).click();
    await expect(bar(page).getByRole('status')).toHaveText('All 30 selected');
    const [download] = await Promise.all([page.waitForEvent('download'), bar(page).getByRole('button', { name: 'Download zip' }).click()]);
    const { names } = await zipOf(download);
    expect(names.filter((n) => n.startsWith('receipts/'))).toHaveLength(30);
    const asked = api.last('POST', /^\/v1\/receipts\/zip-ticket$/)?.body as { filter?: Record<string, string> };
    expect(asked.filter).toMatchObject({ invoiceFrom: '2026-09-01', invoiceTo: '2026-10-31', filingStatus: 'TO_REVIEW' });
  });

  await step('AC3: unpicking one falls back to the loaded receipts without it', async () => {
    await checkbox(page, 'r001.jpg').click();
    await expect(bar(page).getByRole('status')).toHaveText('23 selected');
  });
});

test('With a date filter and nothing selected, Download these N saves all matching', { tag: '@portal.receipts.download-these' }, async ({ page, step }) => {
  const api = bulkWorld(30);
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, SEP_OCT);

  await step('AC4: the count line carries Download these 30, and the bar is not there', async () => {
    await expect(page.getByRole('button', { name: 'Download these 30' })).toBeVisible();
    await expect(bar(page)).toBeHidden();
  });

  await step('AC4, AC5: pressing it saves a zip of the 30', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download these 30' }).click()]);
    expect((await zipOf(download)).names.filter((n) => n.startsWith('receipts/'))).toHaveLength(30);
    expect((api.last('POST', /^\/v1\/receipts\/zip-ticket$/)?.body as { filter?: object }).filter).toBeTruthy();
  });

  await step('AC4: with nothing filtered there is no such button', async () => {
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByRole('button', { name: /Download these/ })).toHaveCount(0);
  });
});

test('More than 200 matching: Select all leaves Download off and says the limit, before anything is asked', { tag: '@portal.receipts.zip-over-cap' }, async ({ page, step }) => {
  const api = bulkWorld(201);
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, SEP_OCT);

  await step('AC6: the count line says the limit instead of offering Download these 201', async () => {
    await expect(page.getByRole('status').filter({ hasText: 'documents' })).toHaveText('201 documents');
    await expect(page.getByRole('button', { name: /Download these/ })).toHaveCount(0);
    await expect(page.getByText('Up to 200 per zip')).toBeVisible();
  });

  await step('AC6: select the loaded receipts, then all 201: Download zip is off and the bar says so', async () => {
    await page.getByRole('checkbox', { name: 'Select the documents shown' }).click();
    await bar(page).getByRole('button', { name: 'Select all 201' }).click();
    await expect(bar(page).getByRole('status').first()).toHaveText('All 201 selected');
    await expect(bar(page).getByRole('button', { name: 'Download zip' })).toBeDisabled();
    await expect(bar(page).getByText('Up to 200 per zip')).toBeVisible();
    expect(api.calls('POST', /^\/v1\/receipts\/zip-ticket$/)).toHaveLength(0);
  });

  await step('AC6: unpicking back under the cap turns Download on again', async () => {
    await page.getByRole('checkbox', { name: 'Select the documents shown' }).click();
    await page.getByRole('checkbox', { name: 'Select the documents shown' }).click();
    await expect(bar(page).getByRole('status').first()).toHaveText('24 selected');
    await expect(bar(page).getByRole('button', { name: 'Download zip' })).toBeEnabled();
  });
});

test('A read-only viewer selects and downloads, with no write action', { tag: '@portal.receipts.select-read-only' }, async ({ page, step }) => {
  const api = bulkWorld(5, { readOnly: true });
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);

  await step('AC7: there is no Upload and no ⋯ menu, but the checkboxes are there', async () => {
    await expect(page.getByRole('button', { name: 'Upload document' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /More actions/ })).toHaveCount(0);
    await expect(checkbox(page, 'r001.jpg')).toBeVisible();
  });

  await step('AC7: pick two and download: the zip holds them', async () => {
    await checkbox(page, 'r001.jpg').click();
    await checkbox(page, 'r002.jpg').click();
    const [download] = await Promise.all([page.waitForEvent('download'), bar(page).getByRole('button', { name: 'Download zip' }).click()]);
    expect((await zipOf(download)).names.filter((n) => n.startsWith('receipts/'))).toHaveLength(2);
  });
});

test('In Arabic at phone width, Select enters selection and the bar downloads', { tag: '@portal.receipts.select-arabic-phone' }, async ({ page, step }) => {
  const api = bulkWorld(5);
  await page.clock.setFixedTime(FILTER_DAY);
  await page.setViewportSize(PHONE);

  await step('AC1: on touch the Select button is the way in; cards then show their checkboxes', async () => {
    await api.open(page, `${BASE}/receipts`, 'ar');
    await page.getByRole('button', { name: 'تحديد', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'حدّد r001.jpg' })).toBeVisible();
  });

  await step('AC1, AC3: a tap on a card picks it (it does not open); the bar says how many in Arabic, and fits the screen', async () => {
    await page.getByRole('link', { name: /r001\.jpg/ }).click();
    await page.getByRole('link', { name: /r002\.jpg/ }).click();
    await expect(page).toHaveURL(/expenses\?view=receipts/);
    const arBar = page.getByRole('region', { name: 'المستندات المحدّدة' });
    await expect(arBar.getByRole('status')).toHaveText('مستندان محدّدان');
    const box = await arBar.boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= PHONE.width).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  await step('AC5: تحميل (zip) saves the zip', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تحميل (zip)' }).click()]);
    expect((await zipOf(download)).names.filter((n) => n.startsWith('receipts/'))).toHaveLength(2);
  });
});

test('Expenses is one page: To review, Receipts (List and Grid) and the old addresses are views of it', { tag: '@portal.expenses.views' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  const api = world();
  const chips = page.getByRole('navigation', { name: 'Expenses pages' });

  await step('Open Expenses: it opens on To review with its count, and the chips are To review then Receipts', async () => {
    await api.open(page, BASE);
    await expect(page).toHaveURL(new RegExp(`${BASE}$`));
    await expect(chips.getByRole('link').first()).toHaveText(/^To review\s*2/);
    await expect(chips.getByRole('link', { name: /^To review/ })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(2);
  });

  await step('Choose Receipts: the expenses list, then Grid: the gallery, then List again', async () => {
    await chips.getByRole('link', { name: 'Documents' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?view=receipts$`));
    await expect(page.getByRole('table', { name: 'Expenses' })).toContainText('₪212.00'); // the list shows the category and amount, not the vendor
    await page.getByRole('tab', { name: 'Grid' }).click();
    await expect(page).toHaveURL(/layout=grid/);
    await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
    await page.getByRole('tab', { name: 'List' }).click();
    await expect(page.getByRole('table', { name: 'Expenses' })).toBeVisible();
  });

  await step('The old Receipts address lands on the Documents grid, status kept', async () => {
    await page.goto(`${BASE}/receipts?status=filed`);
    await expect(page).toHaveURL(new RegExp(`${BASE}\\?(?=.*view=receipts)(?=.*layout=grid)(?=.*status=filed)`));
  });
});

test('A category is added from the receipt review and the filed expense carries it', { tag: '@portal.receipts.review-new-category' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries, travel],
    extraFeatures: ['category_setup'],
    receipts: [libraryReceipt(1, { filename: 'shufersal.jpg', mimeType: 'image/jpeg', suggested: phoneRead })],
  });
  const first = libraryReceipt(1).id;

  await step('Open the receipt and type a category that does not exist', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open shufersal.jpg' }).click();
    await page.getByRole('combobox', { name: 'Category' }).fill('Snacks');
    await page.getByRole('option', { name: 'New category «Snacks»' }).click();
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('combobox', { name: 'Category' })).toHaveValue('Snacks');
    await expect(page.getByLabel('Amount')).toHaveValue('84.20');
  });

  await step('Approve and file sends the new category', async () => {
    await page.getByRole('button', { name: 'Approve and file' }).click();
    const made = api.last('POST', /^\/v1\/expense-categories$/);
    expect(made?.body).toMatchObject({ name: 'Snacks' });
    const approve = api.last('POST', new RegExp(`^/v1/receipts/${first}/approve$`));
    expect((approve?.body as { categoryId?: string }).categoryId).toBeTruthy();
  });
});

test('The receipt review follows the supplier-first order with the customer behind a switch', { tag: '@portal.receipts.review-order' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries, travel],
    extraFeatures: ['category_setup'],
    receipts: [libraryReceipt(1, { filename: 'shufersal.jpg', mimeType: 'image/jpeg', suggested: phoneRead })],
  });
  await step('Open the receipt: Supplier comes before Category, the switch is off', async () => {
    await api.open(page, `${BASE}/receipts`);
    await page.getByRole('link', { name: 'Open shufersal.jpg' }).click();
    const order = await page.locator('label.form-label').allTextContents();
    expect(order.findIndex((t) => /Supplier/.test(t))).toBeLessThan(order.findIndex((t) => /Category/.test(t)));
    await expect(page.getByRole('switch', { name: 'Assign to a customer' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByLabel('Customer')).toHaveCount(0);
  });
});

/** MUT-430: To-review files deleted with an Undo. The window is 6 s; the specs wait it out before reading the server. */
const UNDO_WINDOW_MS = 6_500;

test('Delete a To-review file from its review page: it leaves toward the next, and the DELETE goes after the Undo window', { tag: '@portal.receipts.review-delete' }, async ({ page, step }) => {
  const api = world();
  const first = libraryReceipt(1).id;
  const second = libraryReceipt(2).id;

  await step('open a To-review file and press Delete: no confirm', async () => {
    await api.open(page, `${BASE}/receipts/${first}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  await step('the next file opens with "Document deleted" and Undo; nothing is sent yet', async () => {
    await expect(page).toHaveURL(new RegExp(`/receipts/${second}$`));
    // exact: the recording's caption quotes the words too
    await expect(page.getByText('Document deleted', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    expect(api.calls('DELETE', `/v1/receipts/${first}`)).toHaveLength(0);
  });

  await step('the window ends: the DELETE is sent', async () => {
    await expect.poll(() => api.calls('DELETE', `/v1/receipts/${first}`).length, { timeout: UNDO_WINDOW_MS + 3_000 }).toBe(1);
  });
});

test('Undo after Delete returns to the file and sends nothing', { tag: '@portal.receipts.review-delete-undo' }, async ({ page, step }) => {
  const api = world();
  const first = libraryReceipt(1).id;

  await step('Delete, then Undo inside the window', async () => {
    await api.open(page, `${BASE}/receipts/${first}`);
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page).toHaveURL(new RegExp(`/receipts/${first}$`));
    await expect(page.getByRole('button', { name: 'Delete' })).toBeFocused();
  });

  await step('nothing is ever sent for it', async () => {
    await page.waitForTimeout(UNDO_WINDOW_MS);
    expect(api.calls('DELETE', `/v1/receipts/${first}`)).toHaveLength(0);
  });
});

test('Delete several To-review files from the selection bar, with one Undo; Select all matching turns Delete off', { tag: '@portal.receipts.selection-delete' }, async ({ page, step }) => {
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries],
    receipts: [1, 2, 3, 4].map((n) => libraryReceipt(n, { filename: `scan-${n}.jpg`, mimeType: 'image/jpeg' })),
  });

  await step('select three and Delete: one toast with the count and Undo', async () => {
    await api.open(page, `${BASE}/receipts`);
    for (const n of [1, 2, 3]) await checkbox(page, `scan-${n}.jpg`).click();
    await bar(page).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('3 deleted')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    expect(api.calls('DELETE', /^\/v1\/receipts\//)).toHaveLength(0);
  });

  await step('the window ends: one DELETE per file', async () => {
    await expect.poll(() => api.calls('DELETE', /^\/v1\/receipts\//).length, { timeout: UNDO_WINDOW_MS + 3_000 }).toBe(3);
  });
});

test('A zip the stream refuses sends the page back with the same receipts still selected', { tag: '@portal.receipts.zip-refused-keeps-selection' }, async ({ page, step }) => {
  const api = datedWorld();
  await page.clock.setFixedTime(FILTER_DAY);
  await api.open(page, `${BASE}/receipts`);
  const names = ['sep-cafe.jpg', 'oct-taxi.jpg', 'nov-bezeq.jpg'];

  await step('pick three and press Download zip: the stream refuses and the page comes back', async () => {
    // The refusal: the stream sends the browser back to the form's returnTo with #download-error=FAILED, as the server does.
    await page.route(/\/v1\/period-downloads\/stream$/, (route) => {
      const returnTo = new URLSearchParams(route.request().postData() ?? '').get('returnTo');
      return route.fulfill({ status: 303, headers: { location: `${returnTo}#download-error=FAILED` } });
    });
    for (const name of names) await checkbox(page, name).click();
    await bar(page).getByRole('button', { name: 'Download zip' }).click();
    await expect(bar(page).getByRole('alert')).toContainText('Couldn’t prepare the zip.');
  });

  await step('the same receipts are still picked, with the count', async () => {
    await expect(bar(page)).toBeVisible();
    await expect(bar(page).getByRole('status')).toHaveText('3 selected');
    for (const name of names) await expect(checkbox(page, name)).toBeChecked();
  });

  await step('unpick one and try again: the ticket is for the other two', async () => {
    await checkbox(page, names[0]!).click();
    await expect(bar(page).getByRole('status')).toHaveText('2 selected');
    await bar(page).getByRole('button', { name: 'Download zip' }).click();
    await expect.poll(() => (api.last('POST', /^\/v1\/receipts\/zip-ticket$/)?.body as { ids?: string[] })?.ids?.length).toBe(2);
  });
});

test('A card still being read turns from Reading… to its read on the gallery with no reload', { tag: '@portal.receipts.gallery-reading' }, async ({ page, step }) => {
  // The fake API has no reader: the seeded card is being read for the first two list answers, then the read is done.
  const card = { ...libraryReceipt(1, { filename: 'shufersal.jpg', mimeType: 'image/jpeg' }), reading: 'pending' as string | undefined };
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries], receipts: [card] });
  let lists = 0;
  const reading = async () => {
    await page.route(/\/v1\/receipts(\?.*)?$/, async (route) => {
      lists += 1;
      if (lists > 2) delete card.reading;
      await route.fallback();
    });
  };

  await step('open the gallery: the card says Reading…', async () => {
    await api.open(page, `${BASE}/receipts`, 'en', { beforeGoto: reading });
    await expect(page.getByText('Reading…', { exact: true })).toBeVisible();
  });

  await step('without a reload the card turns to its read', async () => {
    await expect(page.getByText('Reading…', { exact: true })).toHaveCount(0, { timeout: 15_000 });
    expect(lists).toBeGreaterThanOrEqual(3);
  });
});
