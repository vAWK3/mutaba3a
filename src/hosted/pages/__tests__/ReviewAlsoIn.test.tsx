import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { REVIEW_ID, reviewItem } from './reviewFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1365 (epic MUT-1362): the «Also in {profile}» chip on a To review row, its Open, and the drawer's Keep here and Remove. */

const REVIEW = `/p/${ORG_A}/review`;
const PERSONAL = '00000000-0000-4000-8000-0000000000bb';
const ALSO = reviewItem({ id: `receipt:${REVIEW_ID[1]}`, alsoIn: { profileId: PERSONAL, profileName: 'Personal' } });
const CLEAN = reviewItem({ id: `receipt:${REVIEW_ID[2]}`, opens: { kind: 'RECEIPT', id: REVIEW_ID[2] }, read: { party: 'Pharma', amountMinor: '1200', currency: 'ILS', date: '2026-12-01' } });

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, items: ReturnType<typeof reviewItem>[], routes: Record<string, Handler> = {}) {
  const account = me();
  account.user.features = ['review_inbox'];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/review': () => ok({ items, nextCursor: null }),
    'GET /v1/review/counts': () => ok({ total: items.length, unknownDirection: 0, byDirection: { IN: 0, OUT: items.length } }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

describe('a To review row whose file is in another profile', () => {
  it('carries the chip «Also in Personal» and Open instead of Confirm, and bulk confirm skips it', async () => {
    portal(REVIEW, [ALSO, CLEAN]);
    expect(await screen.findByText('Also in Personal')).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    const row = rows.find((r) => within(r).queryByText('Also in Personal'))!;
    expect(within(row).getByRole('button', { name: 'Open' })).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Confirm' })).toBeNull();
    expect(within(row).queryByRole('checkbox')).toBeNull();
    const clean = rows.find((r) => within(r).queryByText(/Pharma/))!;
    expect(within(clean).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('Open shows the drawer notice, counts the event once per place and offers Keep here and Remove', async () => {
    portal(REVIEW, [ALSO]);
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('note')).toHaveTextContent('Also in Personal');
    expect(within(dialog).getByRole('link', { name: 'Open' })).toHaveAttribute('href', `/p/${PERSONAL}/expenses/receipts`);
    expect(within(dialog).getByRole('button', { name: 'Keep here' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('review_also_in_opened', { place: 'row' });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('review_also_in_opened', { place: 'drawer' }));
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'review_also_in_opened' && ((c as unknown[])[1] as { place: string }).place === 'drawer')).toHaveLength(1);
  });

  it('Keep here confirms the row (filed once, in this profile)', async () => {
    const { api } = portal(`${REVIEW}?item=${encodeURIComponent(ALSO.id)}`, [ALSO], {
      'POST /v1/review/confirm': () => ok({ results: [{ id: ALSO.id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: REVIEW_ID[4] } }], confirmed: 1 }),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Keep here' }));
    await waitFor(() => expect(api.count('POST /v1/review/confirm')).toBe(1));
    expect(api.calls.find((c) => c.url.pathname === '/v1/review/confirm')!.body).toEqual({ items: [{ id: ALSO.id, version: 1 }] });
  });

  it('Remove deletes this copy and says Removed', async () => {
    const { api } = portal(`${REVIEW}?item=${encodeURIComponent(ALSO.id)}`, [ALSO], { [`DELETE /v1/receipts/${REVIEW_ID[1]}`]: () => new Response(null, { status: 204 }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.count(`DELETE /v1/receipts/${REVIEW_ID[1]}`)).toBe(1));
    expect(await screen.findByText('Removed')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('review_item_dismissed', { source: 'scan' });
  });
});
