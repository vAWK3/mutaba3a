import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { AccountantClientWithStats, MessageTemplate } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-982: the desk's Messages tab: hidden while the server's switch is off, Ready-made → Copy → editor, chips, preview, save. */

const STUDIO = '55555555-5555-4555-8555-555555555555';
const TEMPLATE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const studio: AccountantClientWithStats = {
  profileId: STUDIO,
  name: 'Studio',
  ownerName: 'Rana Haddad',
  sharedSince: '2026-10-12T09:00:00.000Z',
  profileType: 'business',
  status: 'active',
  endedReason: null,
  endedAt: null,
  needsPlan: false,
  entriesThisMonth: 1,
  lastActivityAt: null,
  ownerEmail: null,
  ownerPhone: null,
  contactPhone: null,
  lastFiled: null,
  invoicesSince: 0,
  receiptsSince: 0,
  receiptsCantClaim: 0,
} as AccountantClientWithStats;

const template = (over: Partial<MessageTemplate> = {}): MessageTemplate => ({
  id: TEMPLATE_ID,
  name: 'Receipts',
  currentVersion: 1,
  version: 1,
  bodies: { en: 'Hi {{clientName}}, send receipts for {{vatPeriod}}.' },
  copiedFromStarter: 'receipts',
  createdAt: '2026-12-03T09:00:00.000Z',
  updatedAt: '2026-12-03T09:00:00.000Z',
  ...over,
});

const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [studio] }),
    'GET /v1/clients/message-settings': () => ok({ officeName: null }),
    'GET /v1/clients/message-templates': () => ok({ items: [] }),
    'GET /v1/clients/message-templates/starters': () =>
      ok({ items: [{ key: 'receipts', name: { ar: 'أرسل لي الإيصالات', en: 'Send me the receipts', he: 'שליחת קבלות' }, bodies: { ar: 'مرحبا', en: 'Hi {{clientName}}', he: 'שלום' } }] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Messages page (MUT-1818: its own entry in the desk pill)', () => {
  it('is not offered while the server answers 404 (the switch is off)', async () => {
    portal('/client-books', { 'GET /v1/clients/message-settings': () => fail(404, 'NOT_FOUND') });
    await screen.findByRole('table', { name: 'Client books' });
    expect(screen.queryByTestId('desk-pill-messages')).toBeNull();
  });

  it('opens Templates with the empty state and the way to a ready-made one', async () => {
    const { user } = portal('/client-books');
    await user.click(await screen.findByTestId('desk-pill-messages'));
    expect(await screen.findByText('No messages yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy a ready-made message' }));
    expect(await screen.findByText('Send me the receipts')).toBeInTheDocument();
  });

  it('copies a ready-made template, inserts a chip at the caret, previews for a client and saves with If-Match and tokens', async () => {
    let saved: { body: unknown; ifMatch: string | null } | null = null;
    const copied = template({ bodies: { en: 'Hi, send receipts.' } });
    const { user } = portal('/client-books', {
      'GET /v1/clients/message-templates': () => ok({ items: saved ? [template({ version: 2, currentVersion: 2 })] : [copied] }),
      'POST /v1/clients/message-templates/starters/receipts/copy': () => ok(copied, 201),
      [`PATCH /v1/clients/message-templates/${TEMPLATE_ID}`]: (request) => {
        saved = { body: request.body, ifMatch: request.headers.get('If-Match') };
        return ok(template({ version: 2, currentVersion: 2 }));
      },
      'POST /v1/clients/messages/preview': () => ok({ locale: 'en', text: 'Hi Rana, send receipts.', missing: ['vatPeriod'] }),
    });
    await user.click(await screen.findByTestId('desk-pill-messages'));
    await user.click(await screen.findByTestId('msg-part-ready'));
    await user.click(await screen.findByRole('button', { name: 'Copy' }));
    const body = (await screen.findByLabelText('Text')) as HTMLTextAreaElement;
    await waitFor(() => expect(body.value).toBe('Hi, send receipts.'));
    body.focus();
    body.setSelectionRange(2, 2);
    await user.click(screen.getByTestId('msg-chip-clientName'));
    await waitFor(() => expect(body.value).toBe('Hi[Client name], send receipts.'));
    await user.selectOptions(screen.getByLabelText('For client'), STUDIO);
    expect(await screen.findByTestId('msg-preview-missing')).toHaveTextContent('1 missing');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).not.toBeNull());
    expect(saved!.ifMatch).toBe('1');
    expect(saved!.body).toEqual({ name: 'Receipts', bodies: { en: 'Hi{{clientName}}, send receipts.' } });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('acct_msg_template_saved', { from_starter: true });
    expect(ORG_A).toBeTruthy();
  });

  it('MUT-1198: Send me a test needs a client, posts the typed text to the test route only, and says so', async () => {
    let posted: unknown = null;
    let sends = 0;
    const { user } = portal('/client-books', {
      'GET /v1/clients/message-templates': () => ok({ items: [template({ bodies: { en: 'Hi, send receipts.' } })] }),
      'POST /v1/clients/messages/preview': () => ok({ locale: 'en', text: 'Hi Rana, send receipts.', missing: [] }),
      'POST /v1/clients/messages/test': (request) => {
        posted = request.body;
        return ok({ messageId: '11111111-1111-4111-8111-111111111111', locale: 'en', missing: [], channels: ['app', 'email'] }, 201);
      },
      'POST /v1/clients/messages': () => {
        sends += 1;
        return ok({}, 201);
      },
    });
    trackPortal.mockClear();
    await user.click(await screen.findByTestId('desk-pill-messages'));
    await user.click(await screen.findByText('Receipts'));
    const button = await screen.findByTestId('msg-test-send');
    expect(button).toBeDisabled();
    await user.selectOptions(await screen.findByLabelText('For client'), STUDIO);
    await user.click(button);
    expect(await screen.findByText('Test sent')).toBeInTheDocument();
    expect(posted).toEqual({ profileId: STUDIO, locale: 'en', bodies: { en: 'Hi, send receipts.' } });
    expect(sends).toBe(0);
    expect(trackPortal).toHaveBeenCalledWith('acct_msg_test_sent', {});
  });

  it('says so when the template changed in another window', async () => {
    const { user } = portal('/client-books', {
      'GET /v1/clients/message-templates': () => ok({ items: [template()] }),
      [`PATCH /v1/clients/message-templates/${TEMPLATE_ID}`]: () => fail(409, 'CONFLICT'),
    });
    await user.click(await screen.findByTestId('desk-pill-messages'));
    await user.click(await screen.findByText('Receipts'));
    await user.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Changed in another window')).toBeInTheDocument();
  });
});
