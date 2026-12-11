import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { bulkSentProps, reasonCounts, retryable } from '../../../data/issuedBulkSend';
import { countBucket } from '../../../data/issuedZip';

const submitted: string[] = [];
vi.mock('../../../data/periodDownload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../data/periodDownload')>()), submitDownload: (ticket: string) => submitted.push(ticket) }));
vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));

/** MUT-1595: select documents, send them in bulk through a confirmation, download them as one zip. */
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } } as never);
const meWith = (features: string[]) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', ...features] } }))(me([OWN]));
const id = (n: number) => `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const doc = (n: number) => ({
  id: id(n), docType: 'TAX_INVOICE', number: n, displayNumber: String(n), documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS', customer: { name: `Client ${n}` }, lines: [], gross: '100.00', subtotal: '100.00', vat: '0.00', net: '100.00', discount: '0.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true, settled: '0.00', settlement: 'OPEN', outstanding: '100.00', dueDate: null, overdue: false, delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null },
});
const COUNTS = { all: 120, unpaid: 120, overdue: 0, paid: 0, cancelled: 0, notSent: 100, months: [{ month: '2026-11', count: 120 }] };

function setup(features: string[], extra: Record<string, Handler> = {}, hasMore = false) {
  const stub = stubApi({
    'GET /v1/me': () => ok(meWith(features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    'GET /v1/issued-documents': () => ok({ items: [doc(1), doc(2), doc(3)], nextCursor: hasMore ? 'more' : null }),
    'GET /v1/issued-documents/counts': () => ok(COUNTS),
    ...Object.fromEntries([1, 2, 3].map((n) => [`GET /v1/issued-documents/${id(n)}`, () => ok(doc(n))])),
    ...extra,
  });
  return { stub, ...renderPortal(`/p/${ORG_A}/owed?view=documents`) };
}

beforeEach(() => {
  submitted.length = 0;
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('bulk send and zip (MUT-1595)', () => {
  it('confirms with the skip count and the already-sent line, sends, then shows the skipped ones with their reason', async () => {
    const plan = { toSend: 2, skipped: [{ id: id(3), reason: 'NO_EMAIL' }], alreadySent: [{ id: id(1), docType: 'TAX_INVOICE', number: 1, to: 'dana@example.com', at: '2026-12-01T10:00:00Z' }], capped: false, rateLimited: null };
    const sentBodies: unknown[] = [];
    const { stub, user } = setup(['document_send'], {
      'POST /v1/issued-documents/send-batch': (req) => {
        sentBodies.push({ body: req.body, key: req.headers.get('Idempotency-Key') });
        return (req.body as { dryRun?: boolean }).dryRun ? ok(plan) : ok({ sent: [{ id: id(1), copyIndex: 1, channel: 'EMAIL', to: 'dana@example.com' }, { id: id(2), copyIndex: 0, channel: 'EMAIL', to: 'omar@example.com' }], skipped: [{ id: id(3), reason: 'NO_EMAIL' }] });
      },
    });
    await user.click(await screen.findByTestId('issued-check-all'));
    expect(screen.getByTestId('issued-selbar')).toHaveTextContent('3 selected');
    await user.click(screen.getByTestId('issued-send'));
    expect(await screen.findByTestId('bulk-skip-line')).toHaveTextContent('1 skipped: 1 no email');
    expect(screen.getByTestId('bulk-sent-one')).toHaveTextContent('Tax invoice 1 already sent to dana@example.com on');
    expect(screen.getByTestId('bulk-confirm')).toHaveTextContent('Send 2, skip 1');
    expect(sentBodies[0]).toMatchObject({ body: { ids: [id(1), id(2), id(3)], dryRun: true }, key: null });
    await user.click(screen.getByTestId('bulk-confirm'));
    const result = await screen.findByTestId('bulk-result');
    expect(result).toHaveTextContent('2 sent');
    expect(result).toHaveTextContent('1 skipped');
    expect(sentBodies[1]).toMatchObject({ body: { ids: [id(1), id(2), id(3)] } });
    expect((sentBodies[1] as { key: string }).key).toMatch(/^[0-9a-f-]{36}$/);
    await user.click(within(result).getByTestId('bulk-show-skipped'));
    expect(await screen.findByTestId('issued-skipped-chip')).toHaveTextContent('Skipped · 1');
    await waitFor(() => expect(screen.getAllByTestId('issued-row')).toHaveLength(1));
    expect(screen.getByTestId('issued-skip-reason')).toHaveTextContent('No email');
    expect(stub.calls.filter((c) => c.url.pathname === '/v1/issued-documents/send-batch')).toHaveLength(2);
  });

  it('has Download only, no Send, while sending is off; the first call is the zip ticket with the ids', async () => {
    const { user, stub } = setup([], { 'POST /v1/issued-documents/zip-ticket': () => ok({ ticket: 'tkt', expiresAt: '2026-12-10T10:02:00Z', count: 2 }) });
    await user.click((await screen.findAllByTestId('issued-check'))[0]!);
    await user.click(screen.getAllByTestId('issued-check')[1]!);
    expect(screen.queryByTestId('issued-send')).toBeNull();
    await user.click(screen.getByTestId('issued-download'));
    await waitFor(() => expect(submitted).toEqual(['tkt']));
    const mint = stub.calls.find((c) => c.url.pathname === '/v1/issued-documents/zip-ticket')!;
    expect(mint.body).toMatchObject({ ids: [id(1), id(2)], locale: 'en' });
  });

  it('offers Select all {n} when more match than are loaded, and the zip then asks by the filter', async () => {
    const { user, stub } = setup([], { 'POST /v1/issued-documents/zip-ticket': () => ok({ ticket: 'tkt2', expiresAt: '2026-12-10T10:02:00Z', count: 120 }) }, true);
    await user.click(await screen.findByTestId('issued-check-all'));
    await user.click(await screen.findByTestId('issued-select-all'));
    expect(screen.getByTestId('issued-selbar')).toHaveTextContent('All 120 selected');
    await user.click(screen.getByTestId('issued-download'));
    await waitFor(() => expect(submitted).toEqual(['tkt2']));
    expect(stub.calls.find((c) => c.url.pathname === '/v1/issued-documents/zip-ticket')!.body).toMatchObject({ filter: {} });
  });

  it('a selection over 200 turns Download off and says the cap before anything is asked', async () => {
    const { user, stub } = setup([], { 'GET /v1/issued-documents/counts': () => ok({ ...COUNTS, all: 250 }) }, true);
    await user.click(await screen.findByTestId('issued-check-all'));
    await user.click(await screen.findByTestId('issued-select-all'));
    expect(screen.getByTestId('issued-download')).toBeDisabled();
    expect(screen.getByTestId('issued-selbar')).toHaveTextContent('Up to 200 per zip');
    expect(stub.calls.some((c) => c.url.pathname === '/v1/issued-documents/zip-ticket')).toBe(false);
  });
});

describe('the bulk send helpers', () => {
  it('counts skip reasons in order, keeps what can be tried again, and sends only closed values to analytics', () => {
    const skipped = [{ id: 'a', reason: 'FAILED' as const }, { id: 'b', reason: 'NO_EMAIL' as const }, { id: 'c', reason: 'NO_EMAIL' as const }, { id: 'd', reason: 'RATE_LIMITED' as const }];
    expect(reasonCounts(skipped)).toEqual([{ reason: 'NO_EMAIL', n: 2 }, { reason: 'RATE_LIMITED', n: 1 }, { reason: 'FAILED', n: 1 }]);
    expect(retryable(skipped)).toEqual(['a', 'd']);
    expect(bulkSentProps({ sent: [1, 2, 3].map((n) => ({ id: String(n), copyIndex: 0, channel: 'EMAIL' as const, to: 'x' })), skipped }, true, false)).toEqual({ sent_bucket: 'two_to_five', skipped_no_contact: true, skipped_no_consent: false, skipped_cancelled: false, resent: true, failed: true, capped: false });
    expect([1, 2, 5, 6, 20, 21].map(countBucket)).toEqual(['one', 'two_to_five', 'two_to_five', 'six_to_twenty', 'six_to_twenty', 'over_twenty']);
  });
});
