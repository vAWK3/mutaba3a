import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect, type Step } from '../../support/qa';
import { person } from '../../support/agent';
import { chooseLanguage, grantCoverage, grantPlan, liveState } from '../../support/selfService';
import { openYou } from '../../support/you';

/** MUT-1334: Receipts is a table from 1024 px; these flows open cards, which are the grid below it. */
const GRID_VIEWPORT = { width: 820, height: 1100 };

/**
 * MUT-441 (AC8): our own server reads an uploaded receipt, against the live dev API (support/selfservice-live.mjs) and
 * the receipt-ocr sidecar it starts. The upload is a synthetic MUT-253 fixture (an English bookshop receipt photo:
 * 52.470 JOD on 2026-06-25). The API waits QA_READ_DELAY_MS before reading, as a queued task would, so the
 * "Reading…" states are on screen before the fields fill.
 */

const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'server', 'ocr', 'tests', 'fixtures', 'syn-025-en-photo.jpg');
const FILE_NAME = 'bookshop-receipt.jpg';
/** The read itself (delay, sidecar, extraction) plus the review page's 3 s poll; well under its 2-minute give-up. */
const READ_TIMEOUT_MS = 60_000;

/**
 * MUT-2150: with To review an inbox of its own, the receipts grid opens on Filed and a fresh upload is not filed yet; All
 * shows it.
 */
async function openReceiptsGrid(page: Page, profileId: string): Promise<void> {
  await page.goto(`/p/${profileId}/expenses/receipts`);
  await page.getByRole('tab', { name: 'All', exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await chooseLanguage(page, 'en');
});

test('I upload a receipt photo and the server reads it; the review page fills in the amount and date', { tag: '@portal-selfservice.receipts.server-reading' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  expect(liveState().ocr, 'the env runs the receipt-ocr sidecar (Tesseract on PATH: brew install tesseract)').toBe(true);
  const me = await person(page, { agentAccess: false });
  // The live API gates writes on billing (ADR-181). MUT-659: reading needs no grant, so none is given.
  await grantCoverage(me.id);
  const grid = page.getByRole('list', { name: 'Documents' });
  const card = grid.getByRole('link', { name: `Open ${FILE_NAME}` });

  await step('Open Expenses › Receipts', async () => {
    await openReceiptsGrid(page, me.profileId);
    await expect(page.getByTestId('receipts-upload-input')).toBeAttached();
  });
  await step('Upload a photo of a bookshop receipt', async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: FILE_NAME, mimeType: 'image/jpeg', buffer: fs.readFileSync(FIXTURE) });
    await expect(card).toBeVisible();
  });
  await step('The new card says "Reading…"', async () => {
    await expect(card).toContainText('Reading…');
  });
  await step('Open the receipt while the server reads it', async () => {
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Reading the document…' })).toBeVisible();
    await expect(page.getByLabel('Amount')).toBeEditable();
  });
  await step('The amount and date fill in from the receipt', async () => {
    await expect(page.getByLabel('Amount')).toHaveValue('52.470', { timeout: READ_TIMEOUT_MS });
    await expect(page.getByLabel('Currency')).toHaveValue('JOD');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('25/06/2026');
    await expect(page.getByLabel('Amount')).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByText('Reading the document…')).toHaveCount(0);
  });
});

/** MUT-540 (ADR-244): the same bookshop photo turned 90° (`sips -r 90`), lying on its side. */
const SIDEWAYS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'receipts', 'syn-025-en-photo-sideways.jpg');
const SIDEWAYS_NAME = 'bookshop-receipt-sideways.jpg';

test('A receipt photographed on its side is turned and read; the review page fills in the amount and date', { tag: '@portal-selfservice.receipts.sideways-photo' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  expect(liveState().ocr, 'the env runs the receipt-ocr sidecar (Tesseract on PATH: brew install tesseract)').toBe(true);
  const me = await person(page, { agentAccess: false });
  await grantCoverage(me.id);
  const card = page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${SIDEWAYS_NAME}` });

  await step('Open Expenses › Receipts', async () => {
    await openReceiptsGrid(page, me.profileId);
    await expect(page.getByTestId('receipts-upload-input')).toBeAttached();
  });
  await step('Upload the bookshop receipt photo lying on its side', async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: SIDEWAYS_NAME, mimeType: 'image/jpeg', buffer: fs.readFileSync(SIDEWAYS) });
    await expect(card).toBeVisible();
  });
  await step('Open the receipt and wait for the reading to finish', async () => {
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
  });
  await step('The amount and date fill in from the receipt, as for the upright photo', async () => {
    await expect(page.getByLabel('Amount')).toHaveValue('52.470', { timeout: READ_TIMEOUT_MS });
    await expect(page.getByLabel('Currency')).toHaveValue('JOD');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('25/06/2026');
    await expect(page.getByLabel('Amount')).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByText('Reading the document…')).toHaveCount(0);
  });
});

/** MUT-590: a vendor-made invoice PDF (synthetic; its label and amount drawn apart on one line), read from its text layer. */
const VENDOR_PDF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'server', 'ocr', 'tests', 'fixtures', 'syn-vendor-invoice-en.pdf');
const VENDOR_PDF_NAME = 'studio-invoice.pdf';

test("I upload an invoice PDF a vendor's software made and the server reads it; the review page fills in the amount, date and vendor", { tag: '@portal-selfservice.receipts.vendor-pdf' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  expect(liveState().ocr, 'the env runs the receipt-ocr sidecar (Tesseract on PATH: brew install tesseract)').toBe(true);
  const me = await person(page, { agentAccess: false });
  await grantCoverage(me.id);
  const card = page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${VENDOR_PDF_NAME}` });

  await step('Open Expenses › Receipts', async () => {
    await openReceiptsGrid(page, me.profileId);
    await expect(page.getByTestId('receipts-upload-input')).toBeAttached();
  });
  await step("Upload a design studio's invoice PDF", async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: VENDOR_PDF_NAME, mimeType: 'application/pdf', buffer: fs.readFileSync(VENDOR_PDF) });
    await expect(card).toBeVisible();
  });
  await step('Open the receipt and wait for the reading to finish', async () => {
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
    await expect(page.getByLabel('Amount')).toHaveValue('200.00', { timeout: READ_TIMEOUT_MS });
  });
  await step('The amount, date and vendor are filled in from the receipt', async () => {
    await expect(page.getByLabel('Currency')).toHaveValue('USD');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('09/11/2026');
    const vendor = page.getByLabel('Supplier', { exact: true });
    await expect(vendor).toHaveValue('Studio Shubak Ltd');
    for (const field of [page.getByLabel('Amount'), page.getByRole('textbox', { name: /^Date\b/ })]) await expect(field).toHaveAttribute('data-suggested', 'true');
    // The vendor picker's mark sits on its wrapper.
    await expect(page.locator('[data-suggested="true"]').filter({ has: vendor })).toHaveCount(1);
    await expect(page.getByText('Reading the document…')).toHaveCount(0);
  });
});

/**
 * MUT-490 (ADR-353): a Jordan JoFotara / Saudi ZATCA e-invoice's QR is read on the sidecar and parsed by the API's TLV
 * reader, and its fields win over the printed text. The fixture (made once from uqr, a JoFotara-style TLV) is a receipt
 * page whose printed lines say TOTAL 22.40 and DATE 05/11/2026 while its QR says seller Al Noor Pharmacy, 115.000
 * (three decimals: JOD) and 2026-11-20. Needs the sidecar's zxing-cpp (server/ocr/requirements.txt): a venv made before
 * MUT-557 must be rebuilt (`rm -rf server/ocr/.venv`, then run_local.sh builds it again).
 */
const QR_RECEIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'receipts', 'syn-qr-jofotara.png');
const QR_RECEIPT_NAME = 'pharmacy-einvoice.png';

test('An e-invoice with a JoFotara QR is read from the QR: its seller, date and JOD total win over the printed text', { tag: '@portal-selfservice.receipts.qr-einvoice' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  expect(liveState().ocr, 'the env runs the receipt-ocr sidecar (Tesseract on PATH: brew install tesseract)').toBe(true);
  const me = await person(page, { agentAccess: false });
  await grantCoverage(me.id);
  const card = page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${QR_RECEIPT_NAME}` });

  await step('Open Expenses › Receipts', async () => {
    await openReceiptsGrid(page, me.profileId);
    await expect(page.getByTestId('receipts-upload-input')).toBeAttached();
  });
  await step('Upload the pharmacy e-invoice photo (printed total 22.40, a QR saying 115.000 JOD)', async () => {
    await page.getByTestId('receipts-upload-input').setInputFiles({ name: QR_RECEIPT_NAME, mimeType: 'image/png', buffer: fs.readFileSync(QR_RECEIPT) });
    await expect(card).toBeVisible();
  });
  await step('Open the receipt and wait for the reading to finish', async () => {
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
    await expect(page.getByLabel('Amount')).toHaveValue('115.000', { timeout: READ_TIMEOUT_MS });
  });
  await step('The amount, currency, date and vendor come from the QR, not from the printed lines', async () => {
    await expect(page.getByLabel('Currency')).toHaveValue('JOD');
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue('20/11/2026');
    const vendor = page.getByLabel('Supplier', { exact: true });
    await expect(vendor).toHaveValue('Al Noor Pharmacy');
    for (const field of [page.getByLabel('Amount'), page.getByRole('textbox', { name: /^Date\b/ })]) await expect(field).toHaveAttribute('data-suggested', 'true');
    await expect(page.getByLabel('Amount')).not.toHaveValue('22.40');
    await expect(page.getByText('Reading the document…')).toHaveCount(0);
  });
});

/**
 * MUT-1009/1010 (epic MUT-1006): AI receipt reading on the live API, with the fake model selfservice-live.mjs turns on
 * with the sidecar (RECEIPT_AI_FAKE: no call leaves the machine). The fake reads every receipt as uploaded that day at
 * "AI Test Vendor" for 42.00 ILS, and picks the first category it is given (server/src/receipts/ai/fake-model.ts). The
 * person is on Solo and turns AI reading on under You › App, as the gate requires (MUT-1013). The portal's side of the
 * same feature, on a stubbed API, is portal.receipts.ai-opt-in-fills and ai-switch.
 */
const FAKE_AI_VENDOR = 'AI Test Vendor';
/** A thermal slip faded blank: the OCR reads no vendor, no date and no total from it. */
const FADED_SLIP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'receipts', 'syn-faded-slip.png');
const FADED_SLIP_NAME = 'faded-slip.png';
/** MUT-590's vendor invoice (Studio Shubak Ltd, 200.00 USD, 2026-11-09), read completely from its text layer. */
const STUDIO_PDF_NAME = 'studio-invoice-ai.pdf';
/** The same kind of invoice from Dar Al Kutub Ltd, with its company no. 516667276 (a valid Israeli number): 80.00 USD on 2026-11-12. */
const KUTUB_PDF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures', 'receipts', 'syn-vendor-invoice-reg-en.pdf');
const KUTUB_PDF_NAME = 'dar-al-kutub-invoice.pdf';
const KUTUB_REGISTRATION = '516667276';
/** The OCR read and then the AI read, each after QA_READ_DELAY_MS, plus the review page's 3 s poll. */
const AI_READ_TIMEOUT_MS = 90_000;
const RECEIPT_PATH = /^\/v1\/receipts\/([0-9a-f-]{36})$/;

interface ReceiptWire {
  id: string;
  receivedOn: string;
  reading: 'pending' | 'done' | 'failed' | null;
  suggested: Record<string, { value: string | number; source: string } | undefined> | null;
  vendorDefaults: { categoryId: string | null } | null;
}

const sessionHeaders = (profileId: string) => ({ origin: liveState().origin, 'x-mutaba3a-profile': profileId });

async function receiptOf(page: Page, profileId: string, id: string): Promise<ReceiptWire> {
  const res = await page.request.get(`/v1/receipts/${id}`, { headers: sessionHeaders(profileId) });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as ReceiptWire;
}

async function aiReadsUsed(page: Page): Promise<{ used: number; limit: number }> {
  const me = (await (await page.request.get('/v1/me')).json()) as { receiptAi?: { cap: { used: number; limit: number } | null } };
  expect(me.receiptAi?.cap, 'a Solo person has an AI-read cap on /v1/me').toBeTruthy();
  return me.receiptAi!.cap!;
}

/** A Solo person signed in, with "Read receipts with AI" turned on under You › App (the switch's own route). */
async function soloWithAiReading(page: Page, step: Step): Promise<{ id: string; profileId: string; limit: number }> {
  expect(liveState().receiptAi, 'the env reads receipts with the fake AI model (the sidecar runs: brew install tesseract)').toBe(true);
  const me = await person(page, { agentAccess: false });
  await grantPlan(me.id, 'SOLO');
  const toggle = page.getByRole('switch', { name: /Read receipts with AI/ });
  let limit = 0;
  await step('Under You › App, turn on "Read receipts with AI": none of this month\'s AI reads are used', async () => {
    // The grant came after sign-in: a reload reads /v1/me again, with the switch available.
    await page.reload();
    await openYou(page, 'privacy');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    // MUT-1253: turning it on needs a yes to the AI agreement first; it opens over the screen.
    await page.getByRole('complementary', { name: 'Read receipts with AI?' }).getByRole('button', { name: 'Agree and turn on' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    limit = (await aiReadsUsed(page)).limit;
    await expect(page.getByText(`0 of ${limit} this month`)).toBeVisible();
  });
  return { ...me, limit };
}

/** Uploads `file` in Expenses › Receipts and opens it; returns its id, from the review's address. */
async function uploadAndOpen(page: Page, profileId: string, file: { name: string; mimeType: string; buffer: Buffer }): Promise<string> {
  await openReceiptsGrid(page, profileId);
  await page.getByTestId('receipts-upload-input').setInputFiles(file);
  const card = page.getByRole('list', { name: 'Documents' }).getByRole('link', { name: `Open ${file.name}` });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review document' })).toBeVisible();
  return new URL(page.url()).pathname.split('/').at(-1)!;
}

test('With AI reading on, a receipt OCR read no vendor or date from comes back with both filled from the receipt, marked to check', { tag: '@portal-selfservice.receipts.ai-fills-missing' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  test.setTimeout(240_000);
  await chooseLanguage(page, 'en');
  const me = await soloWithAiReading(page, step);
  // Every answer the review page's poll gets for this receipt, in order.
  const readings: Array<ReceiptWire['reading']> = [];
  page.on('response', async (res) => {
    const url = new URL(res.url());
    if (res.request().method() !== 'GET' || !RECEIPT_PATH.test(url.pathname) || !res.ok()) return;
    readings.push(((await res.json().catch(() => ({}))) as Partial<ReceiptWire>).reading ?? null);
  });
  let receiptId = '';

  await step('Upload a faded slip in Expenses › Receipts and open it: "Reading the document…"', async () => {
    receiptId = await uploadAndOpen(page, me.profileId, { name: FADED_SLIP_NAME, mimeType: 'image/png', buffer: fs.readFileSync(FADED_SLIP) });
    await expect(page.getByRole('status').filter({ hasText: 'Reading the document…' })).toBeVisible();
  });
  await step('Wait while it reads: the vendor fills in as AI Test Vendor', async () => {
    await expect(page.getByLabel('Supplier', { exact: true })).toHaveValue(FAKE_AI_VENDOR, { timeout: AI_READ_TIMEOUT_MS });
    await expect(page.getByText('Reading the document…')).toHaveCount(0);
  });
  await step('GET /v1/receipts/{id} answered reading "pending", then "done"; the vendor and date are the AI\'s', async () => {
    expect(readings).toContain('pending');
    await expect.poll(() => readings.at(-1)).toBe('done');
    const receipt = await receiptOf(page, me.profileId, receiptId);
    expect(receipt.reading).toBe('done');
    expect(receipt.suggested?.vendorName).toMatchObject({ value: FAKE_AI_VENDOR, source: 'ai' });
    expect(receipt.suggested?.date).toMatchObject({ value: receipt.receivedOn, source: 'ai' });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    expect(receipt.receivedOn, 'the upload day').toBe(today);
  });
  await step('The vendor and the date (the upload day) each say "From the document — check it"', async () => {
    const receipt = await receiptOf(page, me.profileId, receiptId);
    await expect(page.getByRole('textbox', { name: /^Date\b/ })).toHaveValue(receipt.receivedOn.split('-').reverse().join('/'));
    for (const field of ['vendor', 'date']) await expect(page.locator(`[data-hint-for="${field}"]`)).toHaveText('From the document — check it');
  });
  await step('Under You › App, one of this month\'s AI reads is used', async () => {
    // The read is counted when the AI reads (server/src/receipts/ai/meter.ts). The portal keeps /v1/me for a minute
    // (ME_STALE_MS), so You › App is reloaded, as a person coming back to it later would see it.
    expect((await aiReadsUsed(page)).used).toBe(1);
    await openYou(page, 'privacy');
    await page.reload();
    await expect(page.getByText(`1 of ${me.limit} this month`)).toBeVisible();
  });
});

test('With AI reading on, a receipt read completely gets a category from my own list, unless its vendor already has one', { tag: '@portal-selfservice.receipts.ai-suggests-category' }, async ({ page, step }) => {
  await page.setViewportSize(GRID_VIEWPORT);
  test.setTimeout(240_000);
  await chooseLanguage(page, 'en');
  const me = await soloWithAiReading(page, step);
  const headers = sessionHeaders(me.profileId);
  let live: Array<{ id: string; name: string }> = [];
  let picked = '';

  await step('The profile has at least two categories of its own', async () => {
    const list = async () =>
      ((await (await page.request.get('/v1/expense-categories', { headers })).json()) as { items: Array<{ id: string; name: string; presetKey: string | null; archived: boolean }> }).items.filter(
        (c) => !c.archived && c.presetKey !== 'other',
      );
    live = await list();
    for (const name of ['Books', 'Printing'].slice(0, Math.max(0, 2 - live.length))) {
      const res = await page.request.post('/v1/expense-categories', { headers: { ...headers, 'idempotency-key': `qa-ai-category-${randomUUID()}` }, data: { name } });
      expect(res.status(), await res.text()).toBe(201);
    }
    live = await list();
    expect(live.length).toBeGreaterThanOrEqual(2);
  });
  await step('Upload the design studio\'s invoice PDF, open it and wait for the reading to finish', async () => {
    const id = await uploadAndOpen(page, me.profileId, { name: STUDIO_PDF_NAME, mimeType: 'application/pdf', buffer: fs.readFileSync(VENDOR_PDF) });
    await expect(page.getByLabel('Amount')).toHaveValue('200.00', { timeout: AI_READ_TIMEOUT_MS });
    await expect(page.getByLabel('Supplier', { exact: true })).toHaveValue('Studio Shubak Ltd');
    await expect
      .poll(async () => (await receiptOf(page, me.profileId, id)).suggested?.categoryId?.source, { message: 'the AI\'s category pick', timeout: 30_000 })
      .toBe('ai');
    picked = String((await receiptOf(page, me.profileId, id)).suggested!.categoryId!.value);
  });
  await step('GET /v1/receipts/{id} carries suggested.categoryId from the AI, one of the profile\'s live categories; reloaded, the review prefills it', async () => {
    expect(live.map((c) => c.id)).toContain(picked);
    await page.reload();
    await expect(page.getByLabel('Category')).toHaveValue(live.find((c) => c.id === picked)!.name);
  });
  await step('This month\'s AI reads are still none: a category pick is not an AI read', async () => {
    expect((await aiReadsUsed(page)).used).toBe(0);
    await openYou(page, 'privacy');
    await expect(page.getByText(`0 of ${me.limit} this month`)).toBeVisible();
  });
  const own = live.find((c) => c.id !== picked)!;
  await step(`Save an expense at Dar Al Kutub Ltd (company no. ${KUTUB_REGISTRATION}) under another category`, async () => {
    const res = await page.request.post('/v1/expenses', {
      headers: { ...headers, 'idempotency-key': `qa-ai-category-${randomUUID()}` },
      data: { occurredOn: '2026-11-01', amount: '120.00', currency: 'USD', vendor: 'Dar Al Kutub Ltd', vendorDetails: { registrationNo: KUTUB_REGISTRATION }, categoryId: own.id },
    });
    expect(res.status(), await res.text()).toBe(201);
  });
  let second: ReceiptWire | null = null;
  await step('Upload an invoice carrying that company no., open it and wait for the reading to finish', async () => {
    const id = await uploadAndOpen(page, me.profileId, { name: KUTUB_PDF_NAME, mimeType: 'application/pdf', buffer: fs.readFileSync(KUTUB_PDF) });
    await expect(page.getByLabel('Amount')).toHaveValue('80.00', { timeout: AI_READ_TIMEOUT_MS });
    await expect.poll(async () => (second = await receiptOf(page, me.profileId, id)).reading, { timeout: 30_000 }).toBe('done');
    expect(second!.suggested?.registrationNo).toMatchObject({ value: KUTUB_REGISTRATION });
  });
  await step("It carries no suggested.categoryId; its vendorDefaults.categoryId is the vendor's own, which the review prefills", async () => {
    expect(second!.suggested?.categoryId).toBeUndefined();
    expect(second!.vendorDefaults?.categoryId).toBe(own.id);
    await page.reload();
    await expect(page.getByLabel('Category')).toHaveValue(own.name);
  });
});
