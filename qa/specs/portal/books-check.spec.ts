import { test, expect } from '../../support/qa';
import { OFFICE_A, office, type StubProfile } from '../../support/portal';
import { FakeApi, category, libraryReceipt } from '../../support/portalApi';
import { BC, booksCheckR8World, booksCheckReviewWorld, booksCheckWorld } from '../../support/booksCheckStub';

/**
 * Books check on the portal (MUT-1062, layout A): the report, the batch banner, Fix all, one-tap fixes with Undo, Not a
 * match and Restore, the changed-since row, the free plan's counts, the first run, and a submitter's absence. The
 * in-memory API (qa/support/booksCheckStub.ts) plays the server's books-check routes.
 */

const groceries = category(1, 'Office');
const BASE = `/p/${OFFICE_A}`;
const PDF = { mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 qa') };
const world = (over: Parameters<typeof booksCheckWorld>[0] = {}, profiles: StubProfile[] = [office(OFFICE_A, 'Nour Studio')]) =>
  new FakeApi({ profiles, categories: [groceries], receipts: [], booksCheck: booksCheckWorld(over) });

test('A batch is checked: the banner opens the report; Fix all, a one-tap fix and Not a match each have their way back', { tag: '@portal.books-check.report' }, async ({ page, step }) => {
  const api = world();
  const fixCalls = () => api.calls('POST', /^\/v1\/books-check\/runs\/[^/]+\/fix-all$/);

  await step('Upload three receipts at once on Expenses › Receipts', async () => {
    await api.open(page, `${BASE}/expenses/receipts`);
    await page.getByTestId('receipts-upload-input').setInputFiles([1, 2, 3].map((n) => ({ name: `r${n}.pdf`, ...PDF })));
    await expect.poll(() => api.calls('POST', /^\/v1\/receipts\/uploads$/).length).toBe(3);
    const batches = new Set(api.calls('POST', /^\/v1\/receipts\/uploads$/).map((c) => (c.body as { batchId?: string }).batchId));
    expect(batches.size).toBe(1);
    expect([...batches][0]).toMatch(/^[0-9a-f-]{36}$/);
  });

  await step('The banner says what the check found and View opens Books check', async () => {
    const banner = page.getByTestId('books-check-banner');
    await expect(banner).toContainText('2 matched · 1 need you');
    await expect(page.getByTestId('toast-live')).not.toHaveText(/added to To review/);
    await banner.getByRole('button', { name: 'View' }).click();
    await expect(page).toHaveURL(new RegExp(`${BASE}/check$`));
    await expect(page.getByRole('heading', { level: 2, name: 'Books check' })).toBeVisible();
  });

  await step('The counts, the group with the possible match first, and Fix all', async () => {
    await expect(page.getByText('2 exact', { exact: true })).toBeVisible();
    await expect(page.getByText('2 need you', { exact: true })).toBeVisible();
    const group = page.getByRole('region', { name: /Receipts for recorded expenses/ });
    await expect(group.getByRole('button').first()).toHaveAttribute('data-confidence', 'SUGGESTED');
    await expect(page.getByRole('button', { name: 'Fix 2 exact' })).toBeEnabled();
  });

  await step('Fix all: the rows leave and the toast has Undo', async () => {
    await page.getByRole('button', { name: 'Fix 2 exact' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/2 fixed/);
    await expect(page.getByRole('button', { name: /AWS.*Exact/ })).toHaveCount(0);
    expect(fixCalls()).toHaveLength(1);
    expect(fixCalls()[0]!.headers['idempotency-key']).toBeTruthy();
  });

  await step('Undo takes both back, in place', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: /AWS.*Exact/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Netlify.*Exact/ })).toBeVisible();
    expect(api.calls('POST', /^\/v1\/books-check\/fix-alls\/[^/]+\/undo$/)).toHaveLength(1);
  });

  await step('File the possible match onto its second candidate: the row leaves; Undo brings it back', async () => {
    await page.getByRole('button', { name: /Bezeq.*Possible/ }).click();
    const pane = page.getByRole('complementary');
    await pane.getByRole('radio').nth(1).check();
    await pane.getByRole('button', { name: 'File onto expense' }).click();
    const call = api.last('POST', new RegExp(`^/v1/books-check/findings/${BC.bezeq}/apply$`));
    expect(call?.body).toEqual({ expenseId: BC.e(4) });
    await expect(page.getByRole('button', { name: /Bezeq.*Possible/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByRole('button', { name: /Bezeq.*Possible/ })).toBeVisible();
  });

  await step('Not a match moves it to Ignored; Restore lists it again', async () => {
    await page.getByRole('button', { name: /Bezeq.*Possible/ }).click();
    await page.getByRole('complementary').getByRole('button', { name: 'Ignore', exact: true }).click();
    await expect(page.getByRole('button', { name: /Bezeq.*Possible/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ignored · 1' }).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByRole('button', { name: /Bezeq.*Possible/ })).toBeVisible();
  });

  await step('Home shows Books check with what needs the person', async () => {
    await page.goto(`${BASE}`);
    const group = page.getByRole('region', { name: 'Books check' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('link', { name: 'Books check' })).toHaveAttribute('href', `${BASE}/check`);
  });
});

test('A fix refused because the records changed says so on the row and offers Check again', { tag: '@portal.books-check.changed-since' }, async ({ page, step }) => {
  const api = world({ changed: [BC.aws] });
  await step('Open Books check and file the first exact match', async () => {
    await api.open(page, `${BASE}/check`);
    await page.getByRole('button', { name: /AWS.*Exact/ }).click();
    await page.getByRole('complementary').getByRole('button', { name: 'File onto expense' }).click();
  });
  await step('The row says Changed since the check and its button is Check again', async () => {
    const pane = page.getByRole('complementary');
    await expect(pane.getByText('Changed since the check')).toBeVisible();
    await expect(pane.getByRole('button', { name: 'File onto expense' })).toHaveCount(0);
    await pane.getByRole('button', { name: 'Check again' }).click();
    await expect.poll(() => api.calls('POST', /^\/v1\/books-check\/runs$/).length).toBe(1);
  });
});

test('A free plan sees the counts and See plans, never a row', { tag: '@portal.books-check.teaser' }, async ({ page, step }) => {
  const free = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries], receipts: [], booksCheck: booksCheckWorld({ access: 'counts', counts: { R1: 2, R2: 0, R3: 3, R4: 4, R5: 5, R6: 0, R7: 1 } }) });
  await step('Open Books check: counts per kind and the paid-plans chip, no row', async () => {
    await free.open(page, `${BASE}/check`);
    await expect(page.getByText('15 to fix')).toBeVisible();
    await expect(page.getByText('On paid plans')).toBeVisible();
    await expect(page.getByText('Copies and doubles')).toBeVisible();
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Fix/ })).toHaveCount(0);
  });
  await step('See plans opens Billing', async () => {
    await page.getByRole('button', { name: 'See plans' }).click();
    await expect(page).toHaveURL(/billing=true/);
  });
});

test('First run, then nothing to fix', { tag: '@portal.books-check.empty' }, async ({ page, step }) => {
  const api = world({ ran: false, findings: [] });
  await step('Open Books check on a profile never checked', async () => {
    await api.open(page, `${BASE}/check`);
    await expect(page.getByRole('button', { name: 'Check now' })).toBeVisible();
  });
  await step('Check now: the check finds nothing, with its time and Check again', async () => {
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing to fix' })).toBeVisible();
    await expect(page.getByText(/Checked .+ · \d{2}:\d{2}/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();
  });
});

test('A firm’s submitter has no Books check tab and the page sends them away', { tag: '@portal.books-check.role' }, async ({ page, step }) => {
  const submitter: StubProfile = { id: OFFICE_A, name: 'Sader & Partners', type: 'BUSINESS', owned: false, writerOfRecord: null, firm: true, role: 'SUBMITTER' };
  const api = world({}, [submitter]);
  await step('Open Expenses: no Books check tab, no request', async () => {
    await api.open(page, `${BASE}/expenses`);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Books check/ })).toHaveCount(0);
    expect(api.calls('GET', /^\/v1\/books-check\//)).toHaveLength(0);
  });
  await step('The Books check address leads back to Expenses', async () => {
    await page.goto(`${BASE}/check`);
    await expect(page).toHaveURL(new RegExp(`${BASE}/expenses`));
  });
});

/**
 * MUT-1053/1054 (layout C, ux.md §13): a receipt the books check matched asks one question first on its review page, a
 * copy and a pair ask theirs, and the library cards carry the kind's words. The in-memory API plays the receipts library
 * with each receipt's `checks`, and moves it the way the server does when a fix is applied or undone.
 */
const lib = (n: number, over: NonNullable<Parameters<typeof libraryReceipt>[1]> = {}) => libraryReceipt(0, { id: BC.r(n), filename: `r${n}.pdf`, mimeType: 'application/pdf', ...over });
const reviewWorld = (receipts: ReturnType<typeof lib>[], seed: Parameters<typeof booksCheckReviewWorld>[0] = {}) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries], receipts, booksCheck: booksCheckReviewWorld(seed) });
const applyCalls = (api: FakeApi, finding: string) => api.calls('POST', new RegExp(`^/v1/books-check/findings/${finding}/apply$`));
const REVIEW = (n: number) => `${BASE}/expenses/receipts/${BC.r(n)}`;

test('A matched receipt asks «Is it this expense?» first: Yes files it with Undo, a possible one pages through its candidates, No opens today’s form', { tag: '@portal.books-check.review-match' }, async ({ page, step }) => {
  const api = reviewWorld([lib(1), lib(2, { filename: 'plain.pdf' }), lib(3)]);
  const question = page.getByTestId('review-match');

  await step('Open the AWS receipt the check matched: the question comes before the form', async () => {
    await api.open(page, REVIEW(1));
    await expect(question.getByRole('heading', { name: 'Is it this expense?' })).toBeVisible();
    await expect(question.getByText('Exact', { exact: true })).toBeVisible();
    await expect(question.getByText('By recorded exchange')).toBeVisible();
    await expect(page.getByLabel('Amount')).toHaveCount(0);
  });

  await step('Press Yes, file onto it: the next receipt opens and the toast says Filed with Undo', async () => {
    await question.getByRole('button', { name: 'Yes, file onto it' }).click();
    await expect(page).toHaveURL(new RegExp(`${REVIEW(2)}$`));
    expect(applyCalls(api, BC.aws)).toHaveLength(1);
    expect(applyCalls(api, BC.aws)[0]!.headers['idempotency-key']).toBeTruthy();
    await expect(page.getByTestId('toast-live')).toHaveText(/Filed/);
  });

  await step('Press Undo: the receipt is back with its question', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page).toHaveURL(new RegExp(`${REVIEW(1)}$`));
    await expect(question.getByRole('heading', { name: 'Is it this expense?' })).toBeVisible();
    expect(api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.aws}/undo$`))).toHaveLength(1);
  });

  await step('Open the possible Bezeq receipt, page to its second candidate and file onto it', async () => {
    await page.goto(REVIEW(3));
    await expect(question.getByText('Possible', { exact: true })).toBeVisible();
    await expect(question.getByText('1 of 2')).toBeVisible();
    await question.getByRole('button', { name: 'Next match' }).click();
    await expect(question.getByText('2 of 2')).toBeVisible();
    await question.getByRole('button', { name: 'Yes, file onto it' }).click();
    await expect.poll(() => applyCalls(api, BC.bezeq)).toHaveLength(1);
    expect(applyCalls(api, BC.bezeq)[0]!.body).toEqual({ expenseId: BC.e(4) });
  });

  await step('Open AWS again and press No, new expense: today’s form with a recall line, Approve files a new expense', async () => {
    await page.goto(REVIEW(1));
    await question.getByRole('button', { name: 'No, new expense' }).click();
    await expect(page.getByTestId('review-match-recall')).toBeVisible();
    await page.getByLabel('Amount').fill('111.52');
    await page.getByLabel('Category').selectOption(groceries.id);
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/receipts/${BC.r(1)}/approve$`))).toHaveLength(1);
    expect(applyCalls(api, BC.aws)).toHaveLength(1);
  });
});

test('Copies and invoice + receipt pairs are flagged in the library and in review, and fixed in one tap with Undo', { tag: '@portal.books-check.review-flags' }, async ({ page, step }) => {
  const api = reviewWorld([lib(5, { filename: 'aws (1).pdf' }), lib(6, { filename: 'aws.pdf', filingStatus: 'FILED', expenseId: BC.e(6) }), lib(7, { filename: 'invoice.pdf' }), lib(8, { filename: 'receipt.pdf' })]);
  const flag = (n: number) => page.locator(`[data-receipt-id="${BC.r(n)}"] [data-books-check-flag]`);
  const question = page.getByTestId('review-match');

  await step('Open Receipts: the copy says Copy, the pair says Same payment, nothing else is flagged', async () => {
    await api.open(page, `${BASE}/expenses/receipts`);
    await expect(flag(5)).toHaveText('Copy');
    await expect(flag(7)).toHaveText('Same payment');
    await expect(flag(8)).toHaveText('Same payment');
    await expect(page.locator('[data-books-check-flag]')).toHaveCount(3);
  });

  await step('Open the copy: the original beside it; Delete copy removes it with Undo', async () => {
    await page.getByRole('link', { name: /Open aws \(1\)\.pdf/ }).click();
    await expect(question.getByRole('heading', { name: 'This file was uploaded before' })).toBeVisible();
    await expect(question.getByText('Original', { exact: true })).toBeVisible();
    await expect(question.getByRole('link', { name: 'Open original' })).toBeVisible();
    await question.getByRole('button', { name: 'Delete copy' }).click();
    await expect.poll(() => applyCalls(api, BC.copy)).toHaveLength(1);
    await expect(page.getByTestId('toast-live')).toHaveText(/Copy deleted/);
    // The review moved on to the next receipt and has no Expenses tabs: its back link returns to the library.
    await page.getByRole('link', { name: /^\W*Documents$/ }).click();
    await expect(flag(5)).toHaveCount(0);
  });

  await step('Undo brings the copy back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.copy}/undo$`))).toHaveLength(1);
    // Undo returns to the copy's own review, with its question again.
    await expect(question.getByRole('heading', { name: 'This file was uploaded before' })).toBeVisible();
    await page.getByRole('link', { name: /^\W*Documents$/ }).click();
    await expect(flag(5)).toHaveText('Copy');
  });

  await step('Open the invoice: Two documents, one payment; Record as one expense opens the form', async () => {
    await page.goto(REVIEW(7));
    await expect(question.getByRole('heading', { name: 'Two documents, one payment' })).toBeVisible();
    await expect(question.getByText('Same number · UESWCH-00020')).toBeVisible();
    await question.getByRole('button', { name: 'Record as one expense' }).click();
    await page.getByLabel('Amount').fill('19.00');
    await page.getByLabel('Category').selectOption(groceries.id);
  });

  await step('Approve files both onto one expense (fileWith) and the toast has Undo', async () => {
    await page.getByRole('button', { name: 'Approve and file' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/receipts/${BC.r(7)}/approve$`))).toHaveLength(1);
    expect(api.last('POST', new RegExp(`^/v1/receipts/${BC.r(7)}/approve$`))?.body).toMatchObject({ fileWith: [BC.r(8)] });
    await expect(page.getByTestId('toast-live')).toHaveText(/Recorded as one expense/);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.pair}/undo$`))).toHaveLength(1);
  });
});

test('A match changed since the check says so and offers Check again; a free plan sees the kind and See plans, no expense', { tag: '@portal.books-check.review-states' }, async ({ page, step }) => {
  const changed = reviewWorld([lib(1), lib(2)], { changed: [BC.aws] });
  await step('Press Yes on a match that changed: the chip says so and the button is Check again', async () => {
    await changed.open(page, REVIEW(1));
    const question = page.getByTestId('review-match');
    await question.getByRole('button', { name: 'Yes, file onto it' }).click();
    await expect(question.getByText('Changed since the check')).toBeVisible();
    await expect(question.getByRole('button', { name: 'Yes, file onto it' })).toHaveCount(0);
    await question.getByRole('button', { name: 'Check again' }).click();
    await expect.poll(() => changed.calls('POST', /^\/v1\/books-check\/runs$/).length).toBe(1);
  });

  const free = reviewWorld([lib(1), lib(2)], { access: 'counts' });
  await step('On a free plan the review shows the kind and the paid-plans note above the form, and no expense', async () => {
    await free.open(page, REVIEW(1));
    const teaser = page.getByTestId('review-match-teaser');
    await expect(teaser).toContainText('Matching expense found');
    await expect(teaser).toContainText('On paid plans');
    await expect(page.getByTestId('review-match')).toHaveCount(0);
    await expect(page.getByLabel('Amount')).toBeVisible();
  });

  await step('See plans opens Billing', async () => {
    await page.getByTestId('review-match-teaser').getByRole('button', { name: 'See plans' }).click();
    await expect(page).toHaveURL(/billing=true/);
  });
});

test('The same file in two profiles is a pair card: Keep in Personal deletes this profile’s copy, with an Undo', { tag: '@portal.books-check.r8-pair' }, async ({ page, step }) => {
  const api = world({ ...booksCheckR8World() });
  const card = () => page.getByRole('article').filter({ hasText: 'Shufersal' });

  await step('Open Books check: the group In two profiles lists the pair with both profile names', async () => {
    await api.open(page, `${BASE}/check`);
    const group = page.getByRole('region', { name: /In two profiles/ });
    await expect(group).toContainText('· 2');
    await expect(card()).toContainText('Same file');
    await expect(card()).toContainText('Nour Studio');
    await expect(card()).toContainText('Personal');
    // MUT-2091: each record in the card is also a button that opens it over the page; the card's choices are the rest.
    await expect(card().getByRole('button', { name: /^(Keep in|Both are right)/ })).toHaveText([/Keep in Nour Studio/, /Keep in Personal/, /Both are right/]);
  });

  await step('Press Keep in Personal: the card collapses and the toast names the deleted copy', async () => {
    await card().getByRole('button', { name: 'Keep in Personal' }).click();
    expect(api.last('POST', new RegExp(`^/v1/books-check/findings/${BC.twin}/apply$`))?.body).toEqual({ keepIn: 'other' });
    await expect(page.getByTestId('toast-live')).toHaveText(/Copy in Nour Studio deleted/);
    await expect(card()).toHaveCount(0);
  });

  await step('Press Undo: the pair is back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(card()).toBeVisible();
  });

  await step('The other copy is already gone: the card says No longer applies, with no Keep in', async () => {
    const gone = page.getByRole('article').filter({ hasText: 'AWS' });
    await gone.getByRole('button', { name: 'Keep in Personal' }).click();
    await expect(gone).toContainText('No longer applies');
    await expect(gone.getByRole('button', { name: /Keep in/ })).toHaveCount(0);
  });
});

test('Both are right dismisses a pair and the check does not ask again', { tag: '@portal.books-check.r8-both-right' }, async ({ page, step }) => {
  const api = world({ ...booksCheckR8World() });
  const card = () => page.getByRole('article').filter({ hasText: 'Shufersal' });

  await step('Open Books check and press Both are right', async () => {
    await api.open(page, `${BASE}/check`);
    await card().getByRole('button', { name: 'Both are right' }).click();
    expect(api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.twin}/dismiss$`))).toHaveLength(1);
    await expect(page.getByTestId('toast-live')).toHaveText(/Ignored/);
    await expect(card()).toHaveCount(0);
  });

  await step('Check again: the pair is not asked about again', async () => {
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect.poll(() => api.calls('POST', /^\/v1\/books-check\/runs$/).length).toBe(1);
    await expect(card()).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ignored · 1' })).toBeVisible();
  });
});

test('The Books check period is chosen at the top and remembered; a finding 5 months old shows on 12 months only', { tag: '@portal.books-check.window' }, async ({ page, step }) => {
  const base = booksCheckWorld();
  const fiveMonthsAgo = new Date();
  fiveMonthsAgo.setMonth(fiveMonthsAgo.getMonth() - 5, 15);
  const old = fiveMonthsAgo.toISOString().slice(0, 10);
  const api = world({ findings: base.findings.map((f) => (f.id === BC.aws ? { ...f, subjectOn: old } : f)) });
  const period = (name: string) => page.getByRole('tablist', { name: 'Period' }).getByRole('tab', { name });
  const aws = () => page.getByRole('button', { name: /AWS.*Exact/ });

  await step('Open Expenses › Books check: Last 3 months is picked and the 5-month-old finding is not listed', async () => {
    await api.open(page, `${BASE}/check`);
    await expect(page.getByRole('button', { name: /Netlify.*Exact/ })).toBeVisible();
    await expect(aws()).toHaveCount(0);
  });

  await step('Pick Last 12 months: the finding is listed', async () => {
    await period('Last 12 months').click();
    await expect(aws()).toBeVisible();
    expect(api.calls('PATCH', /^\/v1\/me\/books-check-window$/).map((c) => c.body)).toEqual([{ window: 'M12' }]);
  });

  await step('Reload: Last 12 months is still picked', async () => {
    await page.reload();
    await expect(aws()).toBeVisible();
    await expect(period('Last 12 months')).toHaveAttribute('aria-selected', 'true');
  });

  await step('Pick Last 3 months again: the finding leaves', async () => {
    await period('Last 3 months').click();
    await expect(aws()).toHaveCount(0);
  });
});

test('VAT at risk is one Books check row; Open lands on Needs receipt for the period', { tag: '@portal.books-check.r17-vat-at-risk' }, async ({ page, step }) => {
  // MUT-1796 (R17, MUT-1795's finding): the same seven expenses as Needs receipt's VAT line.
  const ids = [1, 2, 3, 4, 5, 6, 7].map((n) => BC.e(n));
  const api = new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    categories: [groceries],
    receipts: [],
    booksCheck: booksCheckWorld({
      findings: [{ id: 'aaaaaaaa-0000-4000-8000-0000000000f7', rule: 'R17', confidence: 'SUGGESTED', action: 'OPEN_NEEDS_RECEIPT', actionArgs: { periodKey: '2026-11', from: '2026-11-01', to: '2026-12-31' }, receiptIds: [], expenseIds: ids, candidates: [], subjectOn: '2026-12-31' }],
      // MUT-2089: the server names every expense a finding lists; one it leaves out reads as gone (Changed since the check).
      subjects: {
        receipts: {},
        expenses: Object.fromEntries(ids.map((id, i) => [id, { id, vendorName: `Supplier ${i + 1}`, amountMinor: '11700', currency: 'ILS', occurredOn: '2026-11-10', occurredTime: null, categoryId: null, hasReceipt: false, postedByBill: false }])),
      },
    }),
  });
  await step('Open Books check', async () => {
    await api.open(page, `${BASE}/check`);
    await expect(page.getByRole('heading', { level: 2, name: 'Books check' })).toBeVisible();
  });
  await step('One row says how many expenses need a receipt in the period', async () => {
    const row = page.locator('button[data-rule="R17"]');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('7 expenses need a receipt · Nov–Dec');
  });
  await step('Open lands on Needs receipt narrowed to the period', async () => {
    await page.locator('button[data-rule="R17"]').click();
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(page).toHaveURL(/view=needs/);
    await expect(page).toHaveURL(/from=2026-11-01/);
    await expect(page).toHaveURL(/to=2026-12-31/);
  });
});
