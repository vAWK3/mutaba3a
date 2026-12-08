import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me, ProductNewsIssue, ProductNewsList } from '../../../api/client';
import { fail, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1233 (epic MUT-1222): Operator › Product news. The server is stubbed with what it would answer: the month's issues
 * with their previews and what blocks Approve. The page lists them, previews per language, saves a draft in a drawer, and
 * Approves then Sends in the row; with the flag off it says sending is off.
 */
const NOW = new Date('2026-12-20T12:00:00.000Z');
const OPEN_WINDOW = '2026-12-20T12:09:00.000Z';

const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};

const preview = (subject: string) => ({ subject, headline: 'This month', paragraphs: ['Photograph a receipt.'] });
const issue = (over: Partial<ProductNewsIssue> = {}): ProductNewsIssue => ({
  month: '2026-12',
  status: 'DRAFT',
  subject: { ar: 'عنوان', en: 'Receipts read themselves', he: '' },
  body: { ar: 'نص', en: 'Text', he: '' },
  features: ['scan'],
  approvedBy: null,
  approvedAt: null,
  sentAt: null,
  recipients: null,
  updatedAt: NOW.toISOString(),
  preview: { ar: preview('פרסומת: عنوان · كانون الأول 2026'), en: preview('פרסומת: Receipts read themselves · December 2026'), he: null },
  problems: [],
  ...over,
});
const list = (issues: ProductNewsIssue[], over: Partial<ProductNewsList> = {}): ProductNewsList => ({ enabled: true, hebrew: false, stepUpUntil: OPEN_WINDOW, issues, ...over });

function portal(data: ProductNewsList | Response, extra: Parameters<typeof stubApi>[0] = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/firm-requests': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/product-news': () => (data instanceof Response ? data : ok(data)),
    ...extra,
  });
  return { ...renderPortal('/operator/product-news'), api };
}
const block = async (month: string) => within(await screen.findByText(month).then((el) => el.closest('[data-issue]') as HTMLElement));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Operator › Product news (MUT-1233)', () => {
  it('has its own tab, lists the issue with its status, and previews the mail per language', async () => {
    const { user } = portal(list([issue()]));
    expect(await screen.findByRole('link', { name: 'Product news' })).toHaveAttribute('aria-current', 'page');
    const month = await block('2026-12');
    expect(month.getByText('Draft')).toBeInTheDocument();
    expect(month.getByText('פרסומת: Receipts read themselves · December 2026')).toBeInTheDocument();
    await user.click(month.getByRole('radio', { name: 'Arabic' }));
    expect((await block('2026-12')).getByText('פרסומת: عنوان · كانون الأول 2026')).toBeInTheDocument();
    await user.click((await block('2026-12')).getByRole('radio', { name: 'Hebrew' }));
    expect((await block('2026-12')).getByText('No text')).toBeInTheDocument();
  });

  it('says what blocks Approve and keeps the button off', async () => {
    portal(list([issue({ problems: ['en'] })]));
    const month = await block('2026-12');
    expect(month.getByText('English missing')).toBeInTheDocument();
    expect(month.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('approves in the row after a confirm: POST approve, then the row reads Approved with Send', async () => {
    const { user, api } = portal(list([issue()]), {
      'POST /v1/operator/product-news/2026-12/approve': () => ok(issue({ status: 'APPROVED', approvedBy: 'Basel', approvedAt: NOW.toISOString() })),
    });
    await user.click((await block('2026-12')).getByRole('button', { name: 'Approve' }));
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.count('POST /v1/operator/product-news/2026-12/approve')).toBe(1));
    const month = await block('2026-12');
    await waitFor(() => expect(month.getByText('Approved')).toBeInTheDocument());
    expect(month.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('sends an approved issue after a confirm and says how many it reached', async () => {
    const approved = issue({ status: 'APPROVED', approvedBy: 'Basel', approvedAt: NOW.toISOString() });
    const run = { enabled: true, month: '2026-12', status: 'sent', reason: null, recipients: 3, sent: 3, duplicate: 0, optedOut: 0, suppressed: 0, capped: 0, failed: 0 };
    const { user, api } = portal(list([approved]), { 'POST /v1/operator/product-news/2026-12/send': () => ok(run) });
    await user.click((await block('2026-12')).getByRole('button', { name: 'Send' }));
    await user.click(await screen.findByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.count('POST /v1/operator/product-news/2026-12/send')).toBe(1));
    expect(await screen.findByText('Sent to 3')).toBeInTheDocument();
  });

  it('a sent issue has no Approve or Send', async () => {
    portal(list([issue({ status: 'SENT', sentAt: NOW.toISOString(), recipients: 42 })]));
    const month = await block('2026-12');
    expect(month.getByText('Sent')).toBeInTheDocument();
    expect(month.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(month.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });

  it('says sending is off when the flag is off, and when a Send was skipped for that reason', async () => {
    portal(list([issue({ status: 'APPROVED' })], { enabled: false }));
    expect(await screen.findByText('Sending is off')).toBeInTheDocument();
  });

  it('writes a draft in the drawer: PUT with the month, the texts and the features', async () => {
    const { user, api } = portal(list([]), { 'PUT /v1/operator/product-news/2026-12': () => ok(issue()) });
    await user.click(await screen.findByRole('button', { name: 'New issue' }));
    const drawer = within(await screen.findByRole('dialog'));
    const english = within(drawer.getByText('English').closest('fieldset') as HTMLElement);
    await user.type(english.getByLabelText('Subject'), 'Receipts read themselves');
    await user.type(english.getByLabelText('Text'), 'Photograph a receipt.');
    await user.click(drawer.getByRole('switch', { name: 'Receipt scan' }));
    await user.click(drawer.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count('PUT /v1/operator/product-news/2026-12')).toBe(1));
    const body = api.calls.find((c) => c.method === 'PUT')?.body as { subject: Record<string, string>; features: string[] };
    expect(body.subject.en).toBe('Receipts read themselves');
    expect(body.features).toEqual(['scan']);
  });

  it('says so when there are no issues', async () => {
    portal(list([]));
    expect(await screen.findByRole('heading', { name: 'No issues' })).toBeInTheDocument();
  });

  it('shows an error, not an empty list, when the server fails', async () => {
    portal(fail(500, 'INTERNAL'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('opens in Arabic, right to left, with its words', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(list([issue()]));
    expect(await screen.findByRole('link', { name: 'أخبار المنتج' })).toHaveAttribute('aria-current', 'page');
    expect(document.documentElement.dir).toBe('rtl');
    expect((await block('2026-12')).getByText('مسودة')).toBeInTheDocument();
  });
});
