import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';
import { bill, firmProfile } from './billFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1809 (pick A): a supplier's credit note applies inside the To review drawer. */

const REVIEW = `/p/${ORG_A}/review`;
const BILL = ['', 'b1111111-1111-4111-8111-111111111111', 'b2222222-2222-4222-8222-222222222222', 'b3333333-3333-4333-8333-333333333333', 'b4444444-4444-4444-8444-444444444444'];
const CN = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE', read: { party: 'Bezeq', amountMinor: '23400', currency: 'ILS', date: '2026-12-01' }, opens: { kind: 'RECEIPT', id: REVIEW_ID[1] } });
const NEXT = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-12-02' }, opens: { kind: 'RECEIPT', id: REVIEW_ID[2] } });

const suggestion = (n: number, matchedBy: 'reference' | 'vendor_amount' | 'filed', over: Record<string, unknown> = {}) => ({
  target: { kind: 'bill', id: BILL[n] },
  matchedBy,
  left: '936.00',
  vendor: 'Bezeq',
  reference: `44${70 + n}`,
  date: '2026-11-01',
  amount: '1170.00',
  title: null,
  ...over,
});
// Created now, so the unapply event's age bucket is "today" whatever day the suite runs on.
const CREATED_AT = new Date().toISOString();
const read = { vendor: 'Bezeq', vendorId: null, currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471' };
const credit = (over: Record<string, unknown> = {}) => ({
  id: 'c1111111-1111-4111-8111-111111111111',
  vendorId: 'v1',
  vendor: 'Bezeq',
  currency: 'ILS',
  amount: '234.00',
  applied: '234.00',
  left: '0.00',
  issueDate: '2026-12-01',
  reference: 'CN-1043',
  referencedNumber: '4471',
  status: 'APPLIED',
  receiptId: REVIEW_ID[1],
  applications: [{ id: 'a1111111-1111-4111-8111-111111111111', target: { kind: 'bill', id: BILL[1] }, amount: '234.00', appliedOn: '2026-12-01', createdAt: CREATED_AT, reversedAt: null }],
  version: 2,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
  ...over,
});

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, suggestions: ReturnType<typeof suggestion>[], routes: Record<string, Handler> = {}, opts: { features?: string[]; profiles?: Parameters<typeof me>[0]; read?: typeof read } = {}) {
  const account = me(opts.profiles ?? [firmProfile()]);
  account.user.features = opts.features ?? ['review_inbox', 'supplier_credits'];
  const items = [CN, NEXT];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items, nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: items.length, unknownDirection: 0, byDirection: { IN: 0, OUT: items.length } }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/supplier-credits/suggest': () => ok({ read: opts.read ?? read, creditId: null, suggestions }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const open = `${REVIEW}?item=${encodeURIComponent(CN.id)}`;
const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

describe('the credit note drawer (pick A)', () => {
  it('lists up to three suggestions and chooses only the bill whose number the note names', async () => {
    portal(open, [suggestion(2, 'vendor_amount'), suggestion(1, 'reference'), suggestion(3, 'vendor_amount'), suggestion(4, 'vendor_amount')]);
    const group = await screen.findByRole('radiogroup');
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios.filter((r) => (r as HTMLInputElement).checked)).toHaveLength(1);
    expect(within(group).getByRole('radio', { name: /Bill 4471/ })).toBeChecked();
    expect(within(group).getByText('Ref 4471')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue('234.00');
    expect(screen.getByRole('button', { name: 'Apply ₪234.00' })).toBeEnabled();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_suggested', { match: 'reference', candidates: 3, place: 'review' });
  });

  it('applies in one write, says so with Undo, and walks on', async () => {
    const reverse = vi.fn(() => ok(credit({ applied: '0.00', left: '234.00', status: 'OPEN' })));
    const { api, router, user } = portal(open, [suggestion(1, 'reference')], {
      'POST /v1/supplier-credits': () => ok(credit(), 201),
      [`POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/applications/a1111111-1111-4111-8111-111111111111/reverse`]: reverse,
    });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    const call = lastCall(api, 'POST /v1/supplier-credits')!;
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call.body).toEqual({ receiptId: REVIEW_ID[1], vendor: 'Bezeq', currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471', apply: { billId: BILL[1], amount: '234.00' } });
    expect(await screen.findByText('Applied to bill 4471')).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toContain(`item=${encodeURIComponent(NEXT.id)}`));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', { match: 'reference', target: 'bill', place: 'review', currency: 'ILS', partial: false, settled: false });
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(reverse).toHaveBeenCalledTimes(1));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_unapplied', { via: 'toast', target: 'bill', age_days_bucket: 'today' });
  });

  it('chooses nothing without a number match: Keep as credit is the one action until a pick', async () => {
    const { user } = portal(open, [suggestion(1, 'vendor_amount'), suggestion(2, 'vendor_amount')]);
    const group = await screen.findByRole('radiogroup');
    within(group).getAllByRole('radio').forEach((r) => expect(r).not.toBeChecked());
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Apply/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
    await user.click(within(group).getByRole('radio', { name: /Bill 4472/ }));
    expect(screen.getByRole('button', { name: 'Apply ₪234.00' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
  });

  it('caps the amount at what fits: more is refused at the field, less is applied', async () => {
    const { api, user } = portal(open, [suggestion(1, 'reference', { left: '100.00' })], { 'POST /v1/supplier-credits': () => ok(credit({ applied: '60.00', left: '174.00', status: 'OPEN' }), 201) });
    const amount = await screen.findByLabelText('Amount');
    expect(amount).toHaveValue('100.00');
    await user.clear(amount);
    await user.type(amount, '150');
    expect(await screen.findByText('No more than ₪100.00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply ₪150.00' })).toBeDisabled();
    await user.clear(amount);
    await user.type(amount, '60');
    await user.click(screen.getByRole('button', { name: 'Apply ₪60.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ amount: '234.00', apply: { billId: BILL[1], amount: '60.00' } });
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', expect.objectContaining({ partial: true }));
  });

  it('shows the server’s refusal at the field and counts it', async () => {
    const { user } = portal(open, [suggestion(1, 'reference')], { 'POST /v1/supplier-credits': () => fail(409, 'CONFLICT', { reason: 'AMOUNT_OVER_LEFT', left: '120.00' }) });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    expect(await screen.findByText('No more than ₪120.00')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_refused', { reason: 'over_outstanding', place: 'review' });
  });

  it('shows another refusal in the drawer’s banner', async () => {
    const { user } = portal(open, [suggestion(1, 'reference')], { 'POST /v1/supplier-credits': () => fail(409, 'CONFLICT', { reason: 'ALREADY_APPLIED' }) });
    await user.click(await screen.findByRole('button', { name: 'Apply ₪234.00' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Already applied');
  });

  it('keeps the credit on the supplier with nothing applied, and counts it', async () => {
    const { api, user } = portal(open, [suggestion(1, 'vendor_amount')], { 'POST /v1/supplier-credits': () => ok(credit({ applied: '0.00', left: '234.00', status: 'OPEN', applications: [] }), 201) });
    await user.click(await screen.findByRole('button', { name: 'Keep as credit' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).not.toHaveProperty('apply');
    expect(await screen.findByText('Kept as credit')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('credit_note_kept', { source: 'scan', currency: 'ILS', had_suggestions: true, partial: false });
  });

  it('with no suggestion says so and offers Keep as credit', async () => {
    portal(open, []);
    expect(await screen.findByText('No open bill from Bezeq')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeEnabled();
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_suggested', { match: 'none', candidates: 0, place: 'review' });
  });

  it('lists an expense with its Paid tag and sends it as expenseId', async () => {
    const { api, user } = portal(open, [{ ...suggestion(1, 'vendor_amount'), target: { kind: 'expense', id: 'e1111111-1111-4111-8111-111111111111' }, reference: null, title: 'Router' }], { 'POST /v1/supplier-credits': () => ok(credit(), 201) });
    const group = await screen.findByRole('radiogroup');
    expect(within(group).getByText('Paid')).toBeInTheDocument();
    await user.click(within(group).getByRole('radio', { name: /Router/ }));
    await user.click(screen.getByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ apply: { expenseId: 'e1111111-1111-4111-8111-111111111111', amount: '234.00' } });
  });

  it('asks for the supplier first when the read lacks it, then lists and applies as usual', async () => {
    const { api, user } = portal(open, [], {
      'GET /v1/supplier-credits/suggest': ({ url }) => {
        const vendor = url.searchParams.get('vendor');
        return ok({ read: { ...read, vendor: vendor ?? null }, creditId: null, suggestions: vendor ? [suggestion(1, 'reference')] : [] });
      },
      'POST /v1/supplier-credits': () => ok(credit(), 201),
    });
    const field = await screen.findByLabelText('Supplier');
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep as credit' })).toBeDisabled();
    await user.type(field, 'Bezeq');
    const group = await screen.findByRole('radiogroup', undefined, { timeout: 3000 });
    expect(within(group).getByRole('radio', { name: /Bill 4471/ })).toBeChecked();
    expect(lastCall(api, 'GET /v1/supplier-credits/suggest')!.url.searchParams.get('vendor')).toBe('Bezeq');
    await user.click(screen.getByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ vendor: 'Bezeq', currency: 'ILS', amount: '234.00', apply: { billId: BILL[1] } });
  });

  it('asks for amount, currency and day too when the read lacks them', async () => {
    const { user } = portal(open, [], {
      'GET /v1/supplier-credits/suggest': ({ url }) => {
        const q = url.searchParams;
        const whole = q.get('currency') && q.get('amount') && q.get('issueDate');
        return ok({ read: { ...read, currency: q.get('currency'), amount: q.get('amount'), issueDate: q.get('issueDate') }, creditId: null, suggestions: whole ? [suggestion(1, 'reference')] : [] });
      },
    });
    await user.type(await screen.findByLabelText('Amount'), '234');
    await user.selectOptions(screen.getByLabelText('Currency'), 'ILS');
    expect(screen.getByLabelText('Date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Supplier')).not.toBeInTheDocument();
  });

  it('offers the supplier’s other open bills beside the suggestions, and applies to the one picked', async () => {
    const other = bill({ id: BILL[3], vendor: 'Bezeq', vendorId: 'v9', reference: '4499', outstanding: '500.00', amount: '500.00' });
    const elsewhere = bill({ id: BILL[4], vendor: 'Partner', vendorId: 'v8', reference: '1', outstanding: '90.00' });
    const { api, user } = portal(open, [suggestion(1, 'vendor_amount')], {
      'GET /v1/bills': () => ok({ items: [other, elsewhere, bill({ id: BILL[1], vendor: 'Bezeq', reference: '4471', outstanding: '936.00' })], nextCursor: null }),
      'POST /v1/supplier-credits': () => ok(credit(), 201),
    });
    const picker = await screen.findByRole('combobox', { name: 'Other bill…' });
    expect(within(picker).queryByRole('option', { name: /Partner|Bill 1 /i })).not.toBeInTheDocument();
    expect(within(picker).queryByRole('option', { name: /Bill 4471/ })).not.toBeInTheDocument();
    await user.selectOptions(picker, within(picker).getByRole('option', { name: /Bill 4499/ }));
    const group = screen.getByRole('radiogroup');
    expect(within(group).getByRole('radio', { name: /Bill 4499/ })).toBeChecked();
    expect(screen.getByLabelText('Amount')).toHaveValue('234.00');
    await user.click(screen.getByRole('button', { name: 'Apply ₪234.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(lastCall(api, 'POST /v1/supplier-credits')!.body).toMatchObject({ apply: { billId: BILL[3], amount: '234.00' } });
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', expect.objectContaining({ match: 'picked', target: 'bill' }));
  });

  it('applied in part, it stays here with what is left; the rest goes through its credit, and Keep files it', async () => {
    let made = false;
    const { api, router, user } = portal(open, [suggestion(1, 'vendor_amount'), suggestion(2, 'vendor_amount')], {
      'GET /v1/supplier-credits/suggest': () =>
        ok(made ? { read: { ...read, amount: '134.00' }, creditId: credit().id, creditVersion: 3, suggestions: [suggestion(2, 'vendor_amount')] } : { read, creditId: null, creditVersion: null, suggestions: [suggestion(1, 'vendor_amount'), suggestion(2, 'vendor_amount')] }),
      'POST /v1/supplier-credits': () => {
        made = true;
        return ok(credit({ applied: '100.00', left: '134.00', status: 'OPEN', version: 3, applications: [{ ...credit().applications[0], amount: '100.00' }] }), 201);
      },
      'POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/applications': () => ok(credit({ applied: '234.00', left: '0.00', version: 4 }), 201),
      'POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/keep': () => ok(credit({ applied: '100.00', left: '134.00', status: 'OPEN' })),
    });
    const group = await screen.findByRole('radiogroup');
    await user.click(within(group).getByRole('radio', { name: /Bill 4471/ }));
    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '100');
    await user.click(screen.getByRole('button', { name: 'Apply ₪100.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits')).toBe(1));
    expect(await screen.findByText('Applied to bill 4471')).toBeInTheDocument();
    // Still on the credit note: the drawer did not walk on, and it now speaks for the credit.
    expect(locationOf(router)).toContain(`item=${encodeURIComponent(CN.id)}`);
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', expect.objectContaining({ partial: true }));
    await user.click(await screen.findByRole('radio', { name: /Bill 4472/ }));
    expect(screen.getByLabelText('Amount')).toHaveValue('134.00');
    await user.click(screen.getByRole('button', { name: 'Apply ₪134.00' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/applications')).toBe(1));
    const second = lastCall(api, 'POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/applications')!;
    expect(second.headers.get('If-Match')).toBe('3');
    expect(second.body).toEqual({ billId: BILL[2], amount: '134.00' });
    expect(api.count('POST /v1/supplier-credits')).toBe(1);
    await waitFor(() => expect(locationOf(router)).toContain(`item=${encodeURIComponent(NEXT.id)}`));
  });

  it('Keep as credit on a credit applied in part files it through the credit', async () => {
    const { api, user } = portal(open, [suggestion(2, 'vendor_amount')], {
      'GET /v1/supplier-credits/suggest': () => ok({ read: { ...read, amount: '134.00' }, creditId: credit().id, creditVersion: 3, suggestions: [suggestion(2, 'vendor_amount')] }),
      'POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/keep': () => ok(credit({ applied: '100.00', left: '134.00', status: 'OPEN' })),
    });
    await user.click(await screen.findByRole('button', { name: 'Keep as credit' }));
    await waitFor(() => expect(api.count('POST /v1/supplier-credits/c1111111-1111-4111-8111-111111111111/keep')).toBe(1));
    expect(api.count('POST /v1/supplier-credits')).toBe(0);
    expect(trackPortal).toHaveBeenCalledWith('credit_note_kept', { source: 'scan', currency: 'ILS', had_suggestions: true, partial: true });
  });

  it('the row and the drawer show what is left on a credit note applied in part', async () => {
    const left = { ...CN, creditLeft: { amountMinor: '13400', currency: 'ILS' } };
    const { api } = portal(open, [], { 'GET /v1/review': () => ok({ items: [left, NEXT], nextCursor: null }) });
    expect(api).toBeTruthy();
    expect((await screen.findAllByText('Credit left ₪134.00')).length).toBeGreaterThanOrEqual(2);
  });
});

describe('where it is not offered', () => {
  it('leaves the plain Open while the server has supplier credits off, and asks for nothing', async () => {
    const { api } = portal(open, [], {}, { features: ['review_inbox'] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
    expect(screen.queryByRole('button', { name: 'Keep as credit' })).not.toBeInTheDocument();
  });

  it('leaves the plain Open for a role that only reads bills', async () => {
    const { api } = portal(open, [], {}, { profiles: [firmProfile('read')] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
  });

  it('leaves the plain Open on a profile without bills', async () => {
    const { api } = portal(open, [], {}, { profiles: [profile()] });
    expect(await within(await screen.findByRole('dialog', { name: 'Bezeq' })).findByRole('link', { name: 'Review' })).toBeInTheDocument();
    expect(api.count('GET /v1/supplier-credits/suggest')).toBe(0);
  });
});
