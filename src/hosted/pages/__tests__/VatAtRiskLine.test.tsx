import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-1796: the VAT line on Needs receipt (epic MUT-1402, Basel's pick A). */

const BASE = `/p/${ORG_A}/expenses/needs-receipt`;
const PERIOD = { key: '2026-11', start: '2026-11-01', end: '2026-12-31' };
const RISK = { state: 'OK', period: PERIOD, count: 7, vatMinor: '77900', recordedMinor: '40000', estimatedMinor: '37900', unknownCount: 0, fx: [], later: false };
const item = (id: string, occurredOn: string, title: string, amount: string) => ({ id, occurredOn, title, vendor: null, amount, currency: 'ILS', categoryId: null });
const ITEMS = [item('e1', '2026-12-05', 'Nazareth Paper', '2360.00'), item('e2', '2026-11-02', 'Cellcom', '99.00'), item('e3', '2026-10-18', 'HOT', '249.00')];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(risk: Handler, { expenses = 'read-write' as 'read-write' | 'read', extra = {} as Record<string, Handler> } = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ writerOfRecord: null, owned: true, access: { payments: 'read-write', expenses, capture: 'read-write' } })])),
    ...emptyProfileRoutes(),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/expenses/needs-receipt': () => ok({ groups: [{ statementMonth: '2026-11', items: ITEMS }], needsInvoice: null, nextCursor: null, counts: { receipts: 3, invoices: 0, byCurrency: [{ currency: 'ILS', count: 3 }] } }),
    'GET /v1/expenses/vat-at-risk': risk,
    ...extra,
  });
  return { ...renderPortal(BASE), api };
}

describe('the VAT line on Needs receipt (MUT-1796)', () => {
  it('S1: shows the figure in whole shekels, the count and the period, with Add receipts and Later', async () => {
    portal(() => ok(RISK));
    const line = await screen.findByTestId('vat-at-risk-line');
    expect(within(line).getByTestId('vat-at-risk-figure').getAttribute('aria-label')?.replace(/[\u2066\u2068\u2069]/g, '')).toBe('You might miss ₪779 VAT on 7 expenses, November 2026–December 2026');
    expect(within(line).getByTestId('vat-at-risk-meta').textContent).toBe('7 expenses · Nov–Dec');
    expect(within(line).getByRole('button', { name: /Add receipts/ })).toBeTruthy();
    expect(within(line).getByRole('button', { name: 'Later' })).toBeTruthy();
  });

  it('the figure narrows the list to the period and the line stays', async () => {
    const { user, router } = portal(() => ok(RISK));
    await user.click(await screen.findByTestId('vat-at-risk-figure'));
    await waitFor(() => expect(locationOf(router)).toContain('from=2026-11-01'));
    expect(locationOf(router)).toContain('to=2026-12-31');
    expect(screen.getByTestId('vat-at-risk-line')).toBeTruthy();
  });

  it('S5: a missing rate says the count only, never ₪0', async () => {
    portal(() => ok({ ...RISK, state: 'RATE_MISSING', vatMinor: null, recordedMinor: null, estimatedMinor: null }));
    const line = await screen.findByTestId('vat-at-risk-line');
    expect(line.textContent).toContain('7 expenses need a receipt · Nov–Dec');
    expect(line.textContent).not.toContain('₪0');
  });

  it('S6/S7/S14: nothing for a profile that files no VAT, after Later, or while the flag is off', async () => {
    const closed = portal(() => ok({ ...RISK, state: 'NO_PERIOD', period: null, count: 0, vatMinor: null, recordedMinor: null, estimatedMinor: null }));
    await screen.findAllByTestId('needs-receipt-row');
    expect(screen.queryByTestId('vat-at-risk-line')).toBeNull();
    closed.unmount();
    const later = portal(() => ok({ ...RISK, later: true }));
    await screen.findAllByTestId('needs-receipt-row');
    expect(screen.queryByTestId('vat-at-risk-line')).toBeNull();
    later.unmount();
    portal(() => fail(404, 'NOT_FOUND'));
    await screen.findAllByTestId('needs-receipt-row');
    expect(screen.queryByTestId('vat-at-risk-line')).toBeNull();
  });

  it('S10: a read-only view gets the figure button only', async () => {
    portal(() => ok(RISK), { expenses: 'read' });
    const line = await screen.findByTestId('vat-at-risk-line');
    expect(within(line).getByTestId('vat-at-risk-figure')).toBeTruthy();
    expect(within(line).queryByRole('button', { name: /Add receipts/ })).toBeNull();
    expect(within(line).queryByRole('button', { name: 'Later' })).toBeNull();
  });

  it('Later posts the period, the line goes, and Undo sends it back', async () => {
    const calls: Array<{ method: string; body: unknown }> = [];
    let later = false;
    const { user } = portal(() => ok({ ...RISK, later }), {
      extra: {
        'POST /v1/expenses/vat-at-risk/later': ({ body }) => {
          calls.push({ method: 'POST', body });
          later = true;
          return ok({ periodKey: '2026-11', later: true });
        },
        'DELETE /v1/expenses/vat-at-risk/later': ({ body }) => {
          calls.push({ method: 'DELETE', body });
          later = false;
          return ok({ periodKey: '2026-11', later: false });
        },
      },
    });
    await user.click(await screen.findByTestId('vat-at-risk-later'));
    await waitFor(() => expect(calls).toEqual([{ method: 'POST', body: { periodKey: '2026-11' } }]));
    await waitFor(() => expect(screen.queryByTestId('vat-at-risk-line')).toBeNull());
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls[1]).toEqual({ method: 'DELETE', body: { periodKey: '2026-11' } }));
    expect(await screen.findByTestId('vat-at-risk-line')).toBeTruthy();
  });

  it('Share list copies the period’s rows as supplier · day · amount where the browser cannot share', async () => {
    const written: string[] = [];
    const { user } = portal(() => ok(RISK));
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async (v: string) => void written.push(v));
    await user.click(await screen.findByRole('button', { name: /Add receipts/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Share list' }));
    await waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toBe(['Receipts needed · Nov–Dec', 'Cellcom · Nov 2, 2026 · ₪99.00', 'Nazareth Paper · Dec 5, 2026 · ₪2,360.00'].join('\n'));
    expect(await screen.findByText('List copied')).toBeTruthy();
  });
});
