import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { BooksCheckComparison, BooksCheckFinding, BooksCheckLatest, BooksCheckSubjects, HostedProfile, Me } from '../../api/client';
import { resetBatches } from '../../data/booksCheckBatch';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2819 (option A): both records side by side, one choice per detail, one save, one Undo. */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const R = (n: number) => uuid(100 + n);
const E = (n: number) => uuid(200 + n);
const run = { id: uuid(1), trigger: 'ON_DEMAND', status: 'DONE', startedAt: '2026-12-02T14:30:00Z', finishedAt: '2026-12-02T14:32:00Z', counts: { byRule: { R7: 1 }, exact: 0, suggested: 1 } } as const;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetBatches();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const receipt = (n: number) => ({ id: R(n), vendorName: 'Olive Restaurant', totalMinor: '79800', currency: 'ILS', date: '2026-11-11', time: null, documentNumber: null, filingStatus: 'FILED', expenseId: E(1), hasPreview: true, kind: 'receipt' });
const expense = (n: number, vendorName: string, amountMinor: string, occurredOn: string) => ({ id: E(n), vendorName, amountMinor, currency: 'ILS', occurredOn, occurredTime: null, categoryId: null, hasReceipt: true, postedByBill: false });
const subjects = { receipts: { [R(1)]: receipt(1), [R(2)]: receipt(2) }, expenses: { [E(1)]: expense(1, 'Olive', '20000', '2026-11-10'), [E(2)]: expense(2, 'Olive Restaurant', '20000', '2026-11-11') } } as unknown as BooksCheckSubjects;

const picture = (n: number) => ({ id: R(n), mimeType: 'image/jpeg' as const, hasPreview: true });
const open = { amount: null, date: null, supplier: null };
type Side = BooksCheckComparison['sides'][number];
const side = (id: string, role: Side['role'], amountMinor: string, date: string, supplier: string, over: Partial<Side> = {}): Side => ({ id, role, amountMinor, currency: 'ILS', date, supplier, note: null, vatMinor: null, pictureIds: [], ...over });

const billOf = (over: Partial<BooksCheckComparison> = {}): BooksCheckFinding => ({
  id: uuid(301), subjectKey: 'R7:amount:1', rule: 'R7', confidence: 'SUGGESTED', action: 'SET_FIELD', actionArgs: { expenseId: E(1), field: 'amountMinor', value: '79800' }, receiptIds: [R(1)], expenseIds: [E(1)], candidates: [], subjectOn: '2026-11-10', status: 'OPEN',
  compare: { expenseId: E(1), sides: [side(E(1), 'expense', '20000', '2026-11-10', 'Olive', { note: 'My share' }), side(R(1), 'receipt', '79800', '2026-11-11', 'Olive Restaurant', { pictureIds: [R(1)] })], pictures: [picture(1)], locks: open, blocked: null, ...over },
});
const twinsOf = (over: Partial<BooksCheckComparison> = {}): BooksCheckFinding => ({
  id: uuid(302), subjectKey: 'R6:1', rule: 'R6', confidence: 'SUGGESTED', action: 'DELETE_EXTRA', actionArgs: { keepExpenseId: E(1), deleteExpenseId: E(2) }, receiptIds: [], expenseIds: [E(1), E(2)], candidates: [], subjectOn: '2026-11-10', status: 'OPEN',
  compare: { expenseId: E(1), sides: [side(E(1), 'original', '20000', '2026-11-10', 'Olive', { pictureIds: [R(1)] }), side(E(2), 'copy', '20000', '2026-11-11', 'Olive Restaurant', { pictureIds: [R(2)] })], pictures: [picture(1), picture(2)], locks: open, blocked: null, ...over },
});

function portal(finding: BooksCheckFinding, world: { routes?: Record<string, Handler>; readOnly?: boolean } = {}) {
  const profileOver: Partial<HostedProfile> = { access: { payments: 'read', expenses: 'read-write', capture: 'read-write' } };
  if (world.readOnly) profileOver.billing = { state: 'READ_ONLY', source: 'SUBSCRIPTION', until: null } as never;
  const account: Me = { ...me([profile(profileOver)]), booksCheck: { access: 'full' }, ...(world.readOnly ? { billingStanding: 'read-only' as never } : {}) };
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 2 }),
    'GET /v1/receipts': () => ok({ items: [], nextCursor: null }),
    [`GET /v1/receipts/${R(1)}`]: () => ok({ id: R(1), filename: 'olive.jpg', mimeType: 'image/jpeg', status: 'READY', filingStatus: 'FILED' }),
    [`GET /v1/receipts/${R(1)}/download`]: () => ok({ url: 'https://files.test/1.jpg', expiresAt: '2099-01-01T00:00:00Z' }),
    [`GET /v1/receipts/${R(2)}`]: () => ok({ id: R(2), filename: 'olive-2.jpg', mimeType: 'image/jpeg', status: 'READY', filingStatus: 'FILED' }),
    [`GET /v1/receipts/${R(2)}/download`]: () => ok({ url: 'https://files.test/2.jpg', expiresAt: '2099-01-01T00:00:00Z' }),
    'GET /v1/books-check/latest': () => ok({ access: 'full', window: 'M3', nextPlan: null, run, running: false, findings: [finding], dismissed: [], subjects } as unknown as BooksCheckLatest),
    'POST /v1/books-check/runs': () => ok({ run }, 202),
    [`POST /v1/books-check/findings/${finding.id}/resolve`]: () => ok({ finding: { ...finding, status: 'APPLIED' }, affected: { receipts: [], expenses: [] }, expenseId: E(1) }),
    [`POST /v1/books-check/findings/${finding.id}/dismiss`]: () => ok({ finding: { ...finding, status: 'DISMISSED' } }),
    [`POST /v1/books-check/findings/${finding.id}/restore`]: () => ok({ finding }),
    [`POST /v1/books-check/findings/${finding.id}/undo`]: () => ok({ undone: true }),
    ...world.routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/check`), api };
}
const pane = async () => within(await screen.findByRole('complementary'));
const sent = (api: ReturnType<typeof stubApi>, verb: string) => api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith(`/${verb}`));

describe('an expense and its receipt', () => {
  it('shows both, the note and the result; the ready answer is gone', async () => {
    portal(billOf());
    const p = await pane();
    expect(p.getByRole('radio', { name: /Expense.*200/ })).toBeChecked();
    expect(p.getByRole('radio', { name: /Receipt.*798/ })).not.toBeChecked();
    expect(p.getByText('My share')).toBeInTheDocument();
    expect(p.getByTestId('compare-result')).toHaveTextContent(/After saving.*Olive.*200/);
    expect(p.queryByRole('button', { name: /^Use/ })).toBeNull();
    expect(p.queryByRole('checkbox')).toBeNull();
  });

  it('₪200 stays, the date and supplier come from the receipt, in one save with Undo', async () => {
    const { user, api } = portal(billOf());
    const p = await pane();
    await user.click(within(p.getByRole('group', { name: 'Date' })).getByRole('radio', { name: /^Receipt/ }));
    await user.click(within(p.getByRole('group', { name: 'Supplier' })).getByRole('radio', { name: /^Receipt/ }));
    expect(p.getByTestId('compare-result')).toHaveTextContent(/Olive Restaurant.*200/);
    await user.click(p.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent(api, 'resolve')?.body).toEqual({ dateFrom: R(1), supplierFrom: R(1) }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent(api, 'undo')).toBeTruthy());
  });

  it('Keep, with nothing changed, settles the item and changes no record', async () => {
    const { user, api } = portal(billOf());
    await user.click((await pane()).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(sent(api, 'dismiss')).toBeTruthy());
    expect(sent(api, 'resolve')).toBeUndefined();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('a refused save says so and keeps the choices', async () => {
    const finding = billOf();
    const { user } = portal(finding, { routes: { [`POST /v1/books-check/findings/${finding.id}/resolve`]: () => new Response('{}', { status: 500 }) } });
    const p = await pane();
    await user.click(within(p.getByRole('group', { name: 'Date' })).getByRole('radio', { name: /^Receipt/ }));
    await user.click(p.getByRole('button', { name: 'Save' }));
    expect(await p.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    expect(within(p.getByRole('group', { name: 'Date' })).getByRole('radio', { name: /^Receipt/ })).toBeChecked();
  });

  it('a new check with the same records keeps the choices; a record that changed starts over', async () => {
    let finding = billOf();
    const { user, api } = portal(finding, { routes: { 'GET /v1/books-check/latest': () => ok({ access: 'full', window: 'M3', nextPlan: null, run, running: false, findings: [finding], dismissed: [], subjects } as unknown as BooksCheckLatest) } });
    const again = async (next: BooksCheckFinding) => {
      finding = next;
      const seen = api.count('GET /v1/books-check/latest');
      await user.click(screen.getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(api.count('GET /v1/books-check/latest')).toBeGreaterThan(seen));
      await waitFor(() => expect(document.querySelector(`[data-finding-id="${next.id}"]`)).not.toBeNull());
    };
    const receiptDate = () => within(screen.getByRole('group', { name: 'Date' })).getByRole('radio', { name: /^Receipt/ });
    await pane();
    await user.click(receiptDate());
    await again({ ...billOf(), id: uuid(401) });
    expect(receiptDate()).toBeChecked();
    const [mine, theirs] = billOf().compare!.sides;
    await again({ ...billOf({ sides: [{ ...mine!, supplier: 'Olive House' }, theirs!] }), id: uuid(402) });
    expect(receiptDate()).not.toBeChecked();
  });

  it('an amount matched to a statement is locked; the date stays open', async () => {
    portal(billOf({ locks: { ...open, amount: 'MATCHED_TO_STATEMENT' } }));
    const p = await pane();
    expect(within(p.getByRole('group', { name: 'Amount' })).queryByRole('radio')).toBeNull();
    expect(p.getByText('From a statement')).toBeInTheDocument();
    expect(within(p.getByRole('group', { name: 'Date' })).getAllByRole('radio')).toHaveLength(2);
  });

  it('a closed month has no choices, only Ignore', async () => {
    portal(billOf({ blocked: 'PERIOD_CLOSED' }));
    const p = await pane();
    expect(p.queryByRole('radio')).toBeNull();
    expect(p.getByText('That month is closed')).toBeInTheDocument();
    expect(p.queryByRole('button', { name: 'Keep' })).toBeNull();
    expect(p.getByRole('button', { name: 'Ignore' })).toBeInTheDocument();
  });

  it('read-only shows both records and no choice', async () => {
    portal(billOf(), { readOnly: true });
    const p = await pane();
    expect(p.getByText('Read-only')).toBeInTheDocument();
    expect(p.getAllByText(/798/).length).toBeGreaterThan(0);
    expect(p.queryByRole('radio')).toBeNull();
    expect(p.queryByRole('button', { name: /Keep|Save|Ignore/ })).toBeNull();
  });
});

describe('two expenses that look the same', () => {
  it('equal details ask nothing; the unticked picture is marked and sent; the picture opens large and the choices stay', async () => {
    const { user, api } = portal(twinsOf());
    const p = await pane();
    expect(within(p.getByRole('group', { name: 'Amount' })).queryByRole('radio')).toBeNull();
    const ticks = p.getAllByRole('checkbox', { name: 'Keep the picture' });
    expect(ticks).toHaveLength(2);
    await user.click(ticks[1]!);
    expect(p.getByText('Will be deleted')).toBeInTheDocument();
    await user.click(p.getByRole('button', { name: 'Original' }));
    const large = await screen.findByRole('dialog');
    await user.click(within(large).getByRole('button', { name: 'Close the receipt' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(p.getByText('Will be deleted')).toBeInTheDocument();
    await user.click(p.getByRole('button', { name: 'Record as one expense' }));
    await waitFor(() => expect(sent(api, 'resolve')?.body).toEqual({ removeReceiptIds: [R(2)] }));
    expect(await screen.findByText('Recorded as one expense')).toBeInTheDocument();
  });

  it('Both are right settles it', async () => {
    const { user, api } = portal(twinsOf());
    await user.click((await pane()).getByRole('button', { name: 'Both are right' }));
    await waitFor(() => expect(sent(api, 'dismiss')).toBeTruthy());
    expect(await screen.findByText('Ignored')).toBeInTheDocument();
  });

  it('a side with no picture says so', async () => {
    portal(twinsOf({ pictures: [picture(1)] }));
    const p = await pane();
    expect(p.getByText('No photo')).toBeInTheDocument();
    expect(p.queryByRole('checkbox')).toBeNull();
  });
});
