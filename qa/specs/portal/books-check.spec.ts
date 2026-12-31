import { test, expect } from '../../support/qa';
import { OFFICE_A, office, type StubProfile } from '../../support/portal';
import { FakeApi, category, expense, libraryReceipt, type FakeApiSeed } from '../../support/portalApi';
import { BC, booksCheckR8World, booksCheckReviewWorld, booksCheckWorld, type BooksCheckSeed, type StubFinding } from '../../support/booksCheckStub';
import { pickCategory } from '../../support/categoryPicker';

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
    // MUT-2540: Home names it on its "Needs you" line, with the count
    await expect(page.getByRole('link', { name: /Books check/ })).toHaveAttribute('href', `${BASE}/check`);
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
    await pickCategory(page.getByLabel('Category'), groceries.name);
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
    await page.getByRole('tab', { name: /^All/ }).click();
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
    await page.getByRole('main').getByRole('link', { name: /^\W*(Documents|Back)$/ }).click();
    await expect(page).toHaveURL(/view=receipts/);
    await page.getByRole('tab', { name: /^All/ }).click();
    await expect(flag(7)).toHaveText('Same payment');
    await expect(flag(5)).toHaveCount(0);
  });

  await step('Undo brings the copy back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.copy}/undo$`))).toHaveLength(1);
    // Undo returns to the copy's own review, with its question again.
    await expect(question.getByRole('heading', { name: 'This file was uploaded before' })).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: /^\W*(Documents|Back)$/ }).click();
    await page.getByRole('tab', { name: /^All/ }).click();
    await expect(flag(5)).toHaveText('Copy');
  });

  await step('Open the invoice: Two documents, one payment; Record as one expense opens the form', async () => {
    await page.goto(REVIEW(7));
    await expect(question.getByRole('heading', { name: 'Two documents, one payment' })).toBeVisible();
    await expect(question.getByText('Same number · UESWCH-00020')).toBeVisible();
    await question.getByRole('button', { name: 'Record as one expense' }).click();
    await page.getByLabel('Amount').fill('19.00');
    await pickCategory(page.getByLabel('Category'), groceries.name);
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

/**
 * MUT-2089/2091/2093/2206/2207: records opened, changed and deleted from a finding. The findings name the FakeApi's own
 * expenses, so what a drawer saves is what the report reads next. A record that is deleted leaves the report as the
 * server leaves it (the finding goes with it), so the spec takes it out of the seed.
 */
type Spent = ReturnType<typeof expense>;
const spent = (n: number, vendor: string, amount: string, extra: Partial<Spent> = {}): Spent => ({ ...expense(n, { amount, vendor, title: vendor, categoryId: groceries.id, occurredOn: '2026-11-06' }), ...extra });
const subjectOf = (x: Spent) => ({
  id: x.id,
  vendorName: x.vendor,
  get amountMinor() {
    return String(Math.round(Number(x.amount) * 100));
  },
  currency: 'ILS',
  occurredOn: x.occurredOn,
  occurredTime: null,
  categoryId: x.categoryId,
  hasReceipt: false,
  postedByBill: false,
});
const noReceipt = (n: number, x: Spent): StubFinding => ({ id: BC.r(500 + n), rule: 'R4', confidence: 'SUGGESTED', action: 'ADD_RECEIPT', actionArgs: { expenseId: x.id }, receiptIds: [], expenseIds: [x.id], candidates: [], subjectOn: x.occurredOn });
const recordsWorld = (rows: Spent[], findings: StubFinding[] = rows.map((x, i) => noReceipt(i, x)), receipts: Record<string, Record<string, unknown>> = {}): BooksCheckSeed => ({
  findings,
  subjects: { receipts, expenses: Object.fromEntries(rows.map((x) => [x.id, subjectOf(x)])) },
});
const recordsApi = (seed: BooksCheckSeed, expenses: Spent[], extra: Partial<FakeApiSeed> = {}) =>
  new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries], receipts: [], expenses, booksCheck: seed, ...extra });
const forget = (seed: BooksCheckSeed, ids: string[]) => {
  seed.findings.splice(0, seed.findings.length, ...seed.findings.filter((f) => ![...f.expenseIds, ...f.receiptIds].some((id) => ids.includes(id))));
};
const runs = (api: FakeApi) => api.calls('POST', /^\/v1\/books-check\/runs$/);
/** MUT-361: the gate is on only while /v1/me sends `billingStanding`; without it the portal ignores the profile's state. */
const lapsed: Partial<FakeApiSeed> = { profiles: [{ ...office(OFFICE_A, 'Nour Studio'), billing: { state: 'READ_ONLY', source: 'NONE', tier: null, until: null } }], billingStanding: 'read-only' };
/** The «{n} of one payment» group: three receipts of one amount with an expense to file them onto. */
const groupWorld = () => {
  const target = spent(1, 'Netlify', '19.00');
  const receipts = [1, 2, 3].map((n) => libraryReceipt(0, { id: BC.r(n), filename: `r${n}.pdf`, mimeType: 'application/pdf' }));
  const vendors = ['Netlify Invoice', 'Netlify Receipt', 'Netlify Slip'];
  const subjects = Object.fromEntries(receipts.map((r, i) => [r.id, { id: r.id, vendorName: vendors[i], totalMinor: '1900', currency: 'ILS', date: '2026-11-06', time: null, documentNumber: 'UESWCH-00020', filingStatus: 'TO_REVIEW', expenseId: null, kind: i === 0 ? 'invoice' : 'receipt', mimeType: 'application/pdf', hasPreview: false }]));
  const finding: StubFinding = { id: BC.pair, rule: 'R2', confidence: 'EXACT', action: 'FILE_TOGETHER', actionArgs: { receiptIds: receipts.map((r) => r.id), expenseId: target.id }, receiptIds: receipts.map((r) => r.id), expenseIds: [target.id], candidates: [], subjectOn: '2026-11-06' };
  return { target, receipts, seed: recordsWorld([target], [finding], subjects) };
};

test('A record deleted since the check never leaves an empty row', { tag: '@portal.books-check.gone-record' }, async ({ page, step }) => {
  const aws = spent(1, 'AWS', '111.52');
  const netlify = spent(2, 'Netlify', '70.68');
  const match: StubFinding = { id: BC.aws, rule: 'R5', confidence: 'EXACT', action: 'FILE_ONTO', actionArgs: { receiptId: BC.r(1), expenseId: aws.id }, receiptIds: [BC.r(1)], expenseIds: [aws.id], candidates: [{ expenseId: aws.id, score: 1, amountMatch: 'exact' }], subjectOn: '2026-11-05' };
  const seed = recordsWorld([aws, netlify], [match, noReceipt(0, aws), noReceipt(1, netlify)], { [BC.r(1)]: { id: BC.r(1), vendorName: 'AWS', totalMinor: '11152', currency: 'ILS', date: '2026-11-05', time: null, documentNumber: null, filingStatus: 'TO_REVIEW', expenseId: null, kind: 'invoice', mimeType: 'application/pdf', hasPreview: false } });
  seed.changed = [BC.aws];
  const api = recordsApi(seed, [aws, netlify]);
  const group = page.getByRole('region', { name: /Expense with no receipt/ });

  await step('Open Books check with two expenses without a receipt', async () => {
    await api.open(page, `${BASE}/check`);
    await expect(group).toContainText('· 2');
  });
  await step('Delete the AWS expense from Spent in another tab', async () => {
    const other = await page.context().newPage();
    await api.open(other, `${BASE}/expenses?expense=${aws.id}`);
    const drawer = other.getByRole('dialog', { name: 'Edit expense' });
    await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
    await drawer.getByRole('group', { name: /^Delete/ }).getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => api.calls('DELETE', /^\/v1\/expenses\//)).toHaveLength(1);
    await other.close();
  });
  await step('Come back to Books check: the row still open reads Changed since the check', async () => {
    await page.bringToFront();
    await page.locator(`button[data-finding-id="${BC.aws}"]`).click();
    const pane = page.getByRole('complementary');
    await pane.getByRole('button', { name: 'File onto expense' }).click();
    await expect(pane.getByText('Changed since the check')).toBeVisible();
  });
  await step('Press Check again: the deleted expense’s rows are gone and the count is one lower', async () => {
    forget(seed, [aws.id]);
    await page.getByRole('complementary').getByRole('button', { name: 'Check again' }).click();
    await expect(group).toContainText('· 1');
    await expect(group.getByRole('button', { name: /AWS/ })).toHaveCount(0);
    await expect(group.getByRole('button', { name: /Netlify/ })).toBeVisible();
    await expect(page.getByText('— — —')).toHaveCount(0);
  });
});

test('A record a row names opens over the page, and a save re-checks the row', { tag: '@portal.books-check.open-record' }, async ({ page, step }) => {
  const aws = spent(1, 'AWS', '111.52');
  const seed = recordsWorld([aws]);
  const api = recordsApi(seed, [aws]);
  const row = page.locator(`button[data-finding-id="${seed.findings[0]!.id}"]`);
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });

  await step('Open Books check and pick the Expense with no receipt row', async () => {
    await api.open(page, `${BASE}/check`);
    await row.click();
  });
  await step('Press the expense in the pane: its drawer opens over the page', async () => {
    await page.getByRole('complementary').getByRole('button', { name: /^Open Expense: AWS/ }).click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('111.52');
    await expect(row).toBeVisible();
  });
  const release = api.hold('POST', /^\/v1\/books-check\/runs$/);
  await step('Change its amount and press Save: Saved, and the row says Checking…', async () => {
    await drawer.getByLabel('Amount').fill('200.00');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Saved/);
    await expect(row).toContainText('Checking…');
  });
  await step('The row shows the new amount', async () => {
    release();
    await expect(row).not.toContainText('Checking…');
    await expect(row).toContainText('200.00');
  });
});

test('An expense or a receipt can be deleted from Books check, after its confirm', { tag: '@portal.books-check.delete-record' }, async ({ page, step }) => {
  const aws = spent(1, 'AWS', '111.52');
  const group = groupWorld();
  const receipts = group.receipts.slice(0, 2);
  const pair: StubFinding = { ...group.seed.findings[0]!, actionArgs: { receiptIds: receipts.map((r) => r.id), expenseId: null }, receiptIds: receipts.map((r) => r.id), expenseIds: [] };
  const seed = recordsWorld([aws], [noReceipt(0, aws), pair], group.seed.subjects.receipts);
  const api = recordsApi(seed, [aws], { receipts });
  const pane = page.getByRole('complementary');

  await step('Open the expense from its row and press Delete, then Delete in the confirm', async () => {
    await api.open(page, `${BASE}/check`);
    await page.locator(`button[data-finding-id="${seed.findings[0]!.id}"]`).click();
    await pane.getByRole('button', { name: /^Open Expense: AWS/ }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit expense' });
    await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
    await drawer.getByRole('group', { name: /^Delete/ }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Expense deleted/);
    // A pointer resting on the toast would hold it; the delete goes when it goes.
    await page.mouse.move(0, 0);
  });
  await step('The row re-checks and leaves', async () => {
    const before = runs(api).length;
    forget(seed, [aws.id]);
    await expect.poll(() => api.calls('DELETE', new RegExp(`^/v1/expenses/${aws.id}$`)), { timeout: 15_000 }).toHaveLength(1);
    await expect.poll(() => runs(api).length).toBeGreaterThan(before);
    await expect(page.locator('button[data-rule="R4"]')).toHaveCount(0);
  });
  await step('Open a receipt from the same-number group and press Delete, then Delete in the confirm', async () => {
    await page.locator(`button[data-finding-id="${BC.pair}"]`).click();
    await pane.getByRole('button', { name: /^Open Invoice: Netlify Invoice/ }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
    const before = runs(api).length;
    forget(seed, [receipts[0]!.id]);
    await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Receipt deleted/);
    await expect.poll(() => runs(api).length).toBeGreaterThan(before);
  });
  await step('Nothing is left to fix', async () => {
    await expect(page.getByRole('heading', { name: 'Nothing to fix' })).toBeVisible();
  });
});

test('Remove takes a receipt out of a same-number group before filing it', { tag: '@portal.books-check.remove-from-group' }, async ({ page, step }) => {
  const group = groupWorld();
  const api = recordsApi(group.seed, [group.target], { receipts: group.receipts });
  const pane = page.getByRole('complementary');

  await step('Open the same-number group of three receipts with an expense', async () => {
    await api.open(page, `${BASE}/check`);
    await page.locator(`button[data-finding-id="${BC.pair}"]`).click();
    await expect(pane.getByRole('button', { name: /^Remove / })).toHaveCount(3);
  });
  await step('Press Remove on one receipt: it leaves the pane, with Undo', async () => {
    await pane.getByRole('button', { name: 'Remove Netlify Slip from the group' }).click();
    await expect(pane.getByText('Netlify Slip')).toHaveCount(0);
    await expect(page.getByTestId('toast-live')).toHaveText(/Removed from the group/);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });
  await step('Press File onto expense: the other two are filed', async () => {
    await pane.getByRole('button', { name: 'File onto expense' }).click();
    await expect.poll(() => api.calls('POST', new RegExp(`^/v1/books-check/findings/${BC.pair}/apply$`))).toHaveLength(1);
    expect(api.last('POST', new RegExp(`^/v1/books-check/findings/${BC.pair}/apply$`))?.body).toMatchObject({ excludeReceiptIds: [BC.r(3)] });
  });
  await step('The removed one is still to review in Documents', async () => {
    await page.goto(`${BASE}/expenses?view=receipts&layout=grid`);
    await page.getByRole('tab', { name: /^All/ }).click();
    const toReview = (n: number) => page.locator(`[data-receipt-id="${BC.r(n)}"][data-status="to_review"]`);
    await expect(toReview(3)).toBeVisible();
    await expect(toReview(1)).toHaveCount(0);
    await expect(toReview(2)).toHaveCount(0);
  });
});

test('A read-only profile opens records to read, with nothing to change', { tag: '@portal.books-check.read-only-records' }, async ({ page, step }) => {
  const group = groupWorld();
  const api = recordsApi(group.seed, [group.target], { receipts: group.receipts, ...lapsed });
  const pane = page.getByRole('complementary');

  await step('On a lapsed profile, open Books check', async () => {
    await api.open(page, `${BASE}/check`);
    await page.locator(`button[data-finding-id="${BC.pair}"]`).click();
    await expect(pane.getByRole('button', { name: /^Remove |^File onto expense$|^Ignore$/ })).toHaveCount(0);
  });
  await step('Press a record in the pane: it opens with no Save and no Delete', async () => {
    await pane.getByRole('button', { name: /^Open Expense: Netlify/ }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByLabel('Amount')).toHaveValue('19.00');
    await expect(drawer.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  });
});

test('The open record is in the page address; Back closes it, a reload opens it again', { tag: '@portal.books-check.record-address' }, async ({ page, step }) => {
  const aws = spent(1, 'AWS', '111.52');
  const seed = recordsWorld([aws]);
  const api = recordsApi(seed, [aws]);
  const row = page.locator(`button[data-finding-id="${seed.findings[0]!.id}"]`);
  const open = page.getByRole('complementary').getByRole('button', { name: /^Open Expense: AWS/ });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const inAddress = new RegExp(`record=expense(%3A|:)${aws.id}`);

  await step('Open Books check from Expenses, pick the row and press the expense', async () => {
    await api.open(page, `${BASE}/expenses`);
    await page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: /Books check/ }).click();
    await row.click();
    await open.click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(inAddress);
  });
  await step('Reload the page: the same expense drawer is open', async () => {
    await page.reload();
    await expect(drawer.getByLabel('Amount')).toHaveValue('111.52');
  });
  await step('Press the browser’s Back: the drawer closes, the findings as they were', async () => {
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BASE}/check$`));
    await expect(row).toBeVisible();
  });
  await step('Open the expense again and close it with its own Close', async () => {
    await open.click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${BASE}/check$`));
  });
  await step('Back then leaves Books check', async () => {
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${BASE}/expenses`));
  });
  await step('Load an address naming an expense that does not exist: nothing opens and the record leaves the address', async () => {
    await page.goto(`${BASE}/check?record=expense:${expense(99, { amount: '1.00' }).id}`);
    await expect(row).toBeVisible();
    await expect(page).not.toHaveURL(/record=/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test('Undo after an edit or a delete from a finding', { tag: '@portal.books-check.undo-record' }, async ({ page, step }) => {
  const aws = spent(1, 'AWS', '111.52');
  const seed = recordsWorld([aws]);
  const api = recordsApi(seed, [aws]);
  const row = page.locator(`button[data-finding-id="${seed.findings[0]!.id}"]`);
  const open = page.getByRole('complementary').getByRole('button', { name: /^Open Expense: AWS/ });
  const drawer = page.getByRole('dialog', { name: 'Edit expense' });
  const deletes = () => api.calls('DELETE', /^\/v1\/expenses\//);
  const remove = async () => {
    await open.click();
    await drawer.getByRole('button', { name: 'Delete', exact: true }).click();
    await drawer.getByRole('group', { name: /^Delete/ }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Expense deleted/);
  };

  await step('Open the expense from its row, change its amount and press Save', async () => {
    await api.open(page, `${BASE}/check`);
    await row.click();
    await open.click();
    await drawer.getByLabel('Amount').fill('200.00');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(row).toContainText('200.00');
  });
  await step('Press Undo on the toast: Undone, the old amount and the row are back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('toast-live')).toHaveText(/Undone/);
    await expect(row).toContainText('111.52');
  });
  await step('Delete it, then Undo on the toast: the row is back and nothing was deleted', async () => {
    await remove();
    await expect(row).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(row).toBeVisible();
    await open.click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('111.52');
    await drawer.getByRole('button', { name: 'Close' }).click();
    expect(deletes()).toHaveLength(0);
  });
  await step('Delete it again and leave the toast: it is deleted when the toast goes', async () => {
    await remove();
    await page.mouse.move(0, 0);
    await expect.poll(() => deletes(), { timeout: 15_000 }).toHaveLength(1);
  });
  await step('On a lapsed profile, open the same expense: no Save and no Delete', async () => {
    const readOnly = recordsApi(recordsWorld([aws]), [aws], lapsed);
    await readOnly.open(page, `${BASE}/check`);
    await row.click();
    await open.click();
    await expect(drawer.getByLabel('Amount')).toHaveValue('111.52');
    await expect(drawer.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  });
});

test('Business type not set is fixed over Books check, and the list is still there', { tag: '@portal.books-check.fix-business-details' }, async ({ page, step }) => {
  const r9: StubFinding = { id: 'aaaaaaaa-0000-4000-8000-000000000009', rule: 'R9', confidence: 'SUGGESTED', action: 'NONE', actionArgs: {}, receiptIds: [], expenseIds: [], candidates: [], subjectOn: null };
  const api = new FakeApi({ profiles: [office(OFFICE_A, 'Nour Studio')], categories: [groceries], receipts: [], extraFeatures: ['portal_nav'], identity: { [OFFICE_A]: { businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber: '123456782', version: 3 } }, booksCheck: booksCheckWorld({ findings: [r9] }) });
  const set = page.getByRole('complementary').getByRole('button', { name: 'Set', exact: true });
  const drawer = page.getByRole('dialog');

  await step('Press Set: Business details opens over the list', async () => {
    await api.open(page, `${BASE}/check`);
    await set.click();
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/check\?.*fix=business/);
  });
  await step('Back closes it and the list is there', async () => {
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    await expect(set).toBeVisible();
  });
  await step('Save the legal name: a new check is asked for, on the same page', async () => {
    await set.click();
    await drawer.getByLabel('Legal name').fill('Nour Studio Ltd');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => api.calls('POST', /^\/v1\/books-check\/runs$/).length).toBe(1);
    await expect(page).toHaveURL(new RegExp(`${BASE}/check`));
  });
});

/** MUT-2819: the person's ₪200 share of a ₪798 bill, and two expenses for one purchase, each with its picture. */
const compareWorld = () => {
  const share = spent(1, 'Olive', '200.00', { occurredOn: '2026-11-10' });
  const first = spent(2, 'Hikma', '126.00', { occurredOn: '2026-11-03' });
  const second = spent(3, 'Hikma Books', '126.00', { occurredOn: '2026-11-04' });
  const receipts = [1, 2, 3].map((n) => libraryReceipt(0, { id: BC.r(n), filename: `picture-${n}.jpg`, filingStatus: 'FILED', expenseId: [share, first, second][n - 1]!.id }));
  const picture = (n: number) => ({ id: BC.r(n), mimeType: 'image/jpeg', hasPreview: true });
  const side = (id: string, role: string, amountMinor: string, date: string, supplier: string, pictures: number[], note: string | null = null) => ({ id, role, amountMinor, currency: 'ILS', date, supplier, note, vatMinor: null, pictureIds: pictures.map((n) => BC.r(n)) });
  const free = { locks: { amount: null, date: null, supplier: null }, blocked: null };
  const bill: StubFinding = {
    id: BC.detail, rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: share.id, field: 'amountMinor', value: '79800' }, receiptIds: [BC.r(1)], expenseIds: [share.id], candidates: [], subjectOn: share.occurredOn,
    compare: { expenseId: share.id, sides: [side(share.id, 'expense', '20000', '2026-11-10', 'Olive', [], 'My share'), side(BC.r(1), 'receipt', '79800', '2026-11-11', 'Olive Restaurant', [1])], pictures: [picture(1)], ...free },
  };
  const twins: StubFinding = {
    id: BC.copy, rule: 'R6', confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: { keepExpenseId: first.id, deleteExpenseId: second.id }, receiptIds: [], expenseIds: [first.id, second.id], candidates: [], subjectOn: first.occurredOn,
    compare: { expenseId: first.id, sides: [side(first.id, 'original', '12600', '2026-11-03', 'Hikma', [2]), side(second.id, 'copy', '12600', '2026-11-04', 'Hikma Books', [3])], pictures: [picture(2), picture(3)], ...free },
  };
  const subjects = { [BC.r(1)]: { id: BC.r(1), vendorName: 'Olive Restaurant', totalMinor: '79800', currency: 'ILS', date: '2026-11-11', time: null, documentNumber: null, filingStatus: 'FILED', expenseId: share.id, hasPreview: true, kind: 'receipt' } };
  return { rows: [share, first, second], receipts, first, second, seed: recordsWorld([share, first, second], [bill, twins], subjects) };
};

test('Two records side by side: the person chooses what to keep of each, sees the result, and one Undo takes it back', { tag: '@portal.books-check.compare' }, async ({ page, step }) => {
  const world = compareWorld();
  const api = recordsApi(world.seed, world.rows, { receipts: world.receipts });
  const pane = page.getByRole('complementary');
  const result = pane.getByTestId('compare-result');
  const resolved = (id: string) => api.last('POST', new RegExp(`^/v1/books-check/findings/${id}/resolve$`))?.body;
  const row = (id: string) => page.locator(`button[data-finding-id="${id}"]`);

  await step('Open the expense that differs from its receipt: both are shown with the picture and the note', async () => {
    await api.open(page, `${BASE}/check`);
    await row(BC.detail).click();
    await expect(pane.getByRole('radio', { name: /^Expense.*200/ })).toBeChecked();
    await expect(pane.getByRole('radio', { name: /^Receipt.*798/ })).not.toBeChecked();
    await expect(pane.getByText('My share')).toBeVisible();
    await expect(pane.getByRole('button', { name: 'Keep', exact: true })).toBeVisible();
  });
  await step("Keep ₪200 and take the receipt's date: the result shows it and the button is Save", async () => {
    await pane.getByRole('group', { name: 'Date' }).getByRole('radio', { name: /^Receipt/ }).check();
    await expect(result).toContainText('200.00');
    await expect(result).toContainText('11');
    await pane.getByRole('button', { name: 'Save', exact: true }).click();
    expect(resolved(BC.detail)).toEqual({ dateFrom: BC.r(1) });
    await expect(page.getByTestId('toast-live')).toHaveText(/Saved/);
    await expect(row(BC.detail)).toHaveCount(0);
  });
  await step('Undo brings the item back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(row(BC.detail)).toBeVisible();
  });
  await step("Open two expenses that look the same: take the second's supplier and untick its picture", async () => {
    await row(BC.copy).click();
    await expect(pane.getByRole('group', { name: 'Amount' }).getByRole('radio')).toHaveCount(0);
    await pane.getByRole('group', { name: 'Supplier' }).getByRole('radio', { name: /^Copy/ }).check();
    await pane.getByRole('checkbox', { name: 'Keep the picture' }).nth(1).click();
    await expect(pane.getByText('Will be deleted')).toBeVisible();
  });
  await step('Open a picture large and close it: the choices are kept', async () => {
    await pane.getByRole('button', { name: 'Original', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close the receipt' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(pane.getByText('Will be deleted')).toBeVisible();
    await expect(result).toContainText('Hikma Books');
  });
  await step('Record as one expense: one call with every choice', async () => {
    await pane.getByRole('button', { name: 'Record as one expense' }).click();
    await expect.poll(() => resolved(BC.copy)).toEqual({ supplierFrom: world.second.id, removeReceiptIds: [BC.r(3)] });
    await expect(page.getByTestId('toast-live')).toHaveText(/Recorded as one expense/);
    await expect(row(BC.copy)).toHaveCount(0);
  });
});
