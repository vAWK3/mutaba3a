import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { trackPortal } from '../../analytics/portalAnalytics';

// The file here isn't a real PDF: its drawn preview (MUT-2504) has its own tests.
vi.mock('../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackPortal: vi.fn(() => Promise.resolve()) }));
const put = vi.fn(async (_url: string, _headers: Record<string, string>, _file: File, onProgress: (percent: number) => void) => onProgress(100));
vi.mock('../../data/receiptUpload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../data/receiptUpload')>()), putWithProgress: (...args: Parameters<typeof put>) => put(...args) }));

/**
 * MUT-1999 (MUT-1427 S4b, layout B): the plus in the conversation composer. A file from the computer or a document
 * already in MTB3A goes to a large preview with one line for a message; Send makes one message per file. The bubble shows
 * the file (checking, ready, blocked); both sides. Drives the real portal over a stubbed API.
 */
const THREAD = '77777777-7777-4777-8777-777777777777';
const CLIENT_BOOK = '55555555-5555-4555-8555-555555555555';
const MINE = { id: '99999999-9999-4999-8999-999999999999' };
const FILE_ID = 'f0000000-0000-4000-8000-000000000001';
const T = '2026-12-15T09:00:00.000Z';

const detail = (messages: unknown[] = [], over: Record<string, unknown> = {}) => ({ id: THREAD, kind: 'accountant', profileId: ORG_A, accountantUserId: 'a-1', accountantName: 'Rana', state: 'open', lastMessageAt: T, unread: false, messages, ...over });
const readyFile = (over: Record<string, unknown> = {}) => ({ id: FILE_ID, filename: 'march.pdf', mimeType: 'application/pdf', sizeBytes: 1_887_437, state: 'ready', ...over });
const message = (id: string, file: unknown, over: Record<string, unknown> = {}) => ({ id, from: 'accountant', mine: false, authorName: 'Rana', body: '', createdAt: T, file, ...over });
const SOURCE = { sourceId: 'mtb3a:aaaa', kind: 'receipt', title: 'Galilee Mills', date: '2026-11-02', mimeType: 'application/pdf', sizeBytes: 245_000 };

const pdf = (name = 'march.pdf', size = 2048) => {
  const file = new File(['%PDF-1.4'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};
const bodyOf = (request: StubRequest) => request.body as Record<string, unknown>;

interface Setup {
  thread?: Record<string, unknown>;
  extra?: Record<string, Handler>;
}

function clientPortal({ thread = detail(), extra = {} }: Setup = {}) {
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const sent: StubRequest[] = [];
  let n = 0;
  // What the server holds: the conversation as set up, plus every message written in the test.
  const written: unknown[] = [];
  const api = stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, features: ['accountant_threads'] }, accountantUnread: [] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    [`GET /v1/threads/${THREAD}`]: () => ok({ ...thread, messages: [...((thread.messages as unknown[]) ?? []), ...written] }),
    [`POST /v1/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    [`POST /v1/threads/${THREAD}/files`]: () => ok({ file: readyFile({ state: 'checking' }), upload: { url: 'https://bucket.test/put', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: T } }, 201),
    [`POST /v1/threads/${THREAD}/files/${FILE_ID}/complete`]: () => ok(readyFile({ state: 'checking' })),
    [`GET /v1/threads/${THREAD}/file-sources`]: () => ok({ items: [SOURCE], nextCursor: null }),
    [`POST /v1/threads/${THREAD}/files/from-source`]: () => ok(readyFile({ filename: 'Galilee Mills.pdf' }), 201),
    [`GET /v1/threads/${THREAD}/files/${FILE_ID}/download`]: () => ok({ url: 'https://bucket.test/get', expiresAt: T, filename: 'march.pdf', mimeType: 'application/pdf' }),
    [`POST /v1/threads/${THREAD}/messages`]: (request) => {
      sent.push(request);
      const { body, fileId } = bodyOf(request) as { body: string; fileId?: string };
      const stored = message(`m-${++n}`, fileId ? readyFile({ id: fileId, state: 'checking' }) : null, { from: 'client', mine: true, authorName: null, body });
      written.push(stored);
      return ok({ message: stored, deferredUntil: null }, 201);
    },
    ...extra,
  });
  return { ...renderPortal(`/p/${ORG_A}/owed?thread=${THREAD}`), api, sent };
}

type User = ReturnType<typeof clientPortal>['user'];
const drawer = async () => within(await screen.findByRole('dialog'));
const openMenu = async (user: User) => {
  const d = await drawer();
  await user.click(await d.findByTestId('attach-button'));
  return d;
};
const upload = async (user: User, ...files: File[]) => {
  await openMenu(user);
  await user.upload(await screen.findByTestId('attach-input'), files);
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  put.mockClear();
  vi.mocked(trackPortal).mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the plus menu', () => {
  it('offers a file from the computer and a document in MTB3A, nothing else', async () => {
    const { user } = clientPortal();
    const d = await openMenu(user);
    const rows = within(await d.findByRole('menu')).getAllByRole('menuitem');
    expect(rows.map((row) => row.textContent)).toEqual(['File from this computer', 'Document in MTB3A']);
  });

  it('Escape closes it without leaving the conversation', async () => {
    const { user } = clientPortal();
    const d = await openMenu(user);
    await user.keyboard('{Escape}');
    expect(d.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('is not there when the conversation has ended', async () => {
    clientPortal({ thread: detail([], { state: 'ended' }) });
    await screen.findByTestId('conversation-ended');
    expect(screen.queryByTestId('attach-button')).toBeNull();
  });

  it('is not there while the client has blocked the accountant', async () => {
    clientPortal({ thread: detail([], { youBlocked: true }) });
    await screen.findByTestId('conversation-blocked');
    expect(screen.queryByTestId('attach-button')).toBeNull();
  });
});

describe('a file from the computer', () => {
  it('shows it large with one line for a message; Send uploads it and sends one message with the text and the file', async () => {
    const { user, sent, api } = clientPortal();
    await upload(user, pdf());
    const step = await screen.findByTestId('file-preview-step');
    expect(within(step).getByText('march.pdf')).toBeInTheDocument();
    expect(within(step).getByText(/PDF · 2 KB/)).toBeInTheDocument();
    expect(await screen.findByTestId('file-preview-big')).toBeInTheDocument();
    await user.type(screen.getByTestId('preview-caption'), 'The March receipt');
    await user.click(screen.getByTestId('preview-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(bodyOf(sent[0]!)).toEqual({ body: 'The March receipt', fileId: FILE_ID });
    expect(put).toHaveBeenCalledOnce();
    expect(api.count(`POST /v1/threads/${THREAD}/files`)).toBe(1);
    expect(api.count(`POST /v1/threads/${THREAD}/files/${FILE_ID}/complete`)).toBe(1);
    // Back in the conversation: the bubble carries the text and the file, still being checked.
    expect(await screen.findByTestId('conversation-thread')).toBeVisible();
    expect(screen.queryByTestId('file-preview-step')).toBeNull();
    expect(await screen.findByTestId('conversation-file-checking')).toHaveTextContent('Checking this file…');
    expect(vi.mocked(trackPortal)).toHaveBeenCalledWith('accountant_thread_message_sent', { side: 'client', deferred: false, has_file: true, source: 'upload' });
  });

  it('a file alone is a valid message: no text, an empty body', async () => {
    const { user, sent } = clientPortal();
    await upload(user, pdf());
    await user.click(await screen.findByTestId('preview-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(bodyOf(sent[0]!)).toEqual({ body: '', fileId: FILE_ID });
  });

  it('Back returns to the conversation and sends nothing', async () => {
    const { user, sent, api } = clientPortal();
    await upload(user, pdf());
    await user.click(await screen.findByTestId('preview-back'));
    expect(screen.queryByTestId('file-preview-step')).toBeNull();
    expect(screen.getByTestId('conversation-thread')).toBeVisible();
    expect(sent).toHaveLength(0);
    expect(api.count(`POST /v1/threads/${THREAD}/files`)).toBe(0);
  });

  it('several files go as one message each, in order, the text on the first', async () => {
    const ids = ['f0000000-0000-4000-8000-0000000000a1', 'f0000000-0000-4000-8000-0000000000a2', 'f0000000-0000-4000-8000-0000000000a3'];
    let started = 0;
    const { user, sent } = clientPortal({
      extra: {
        [`POST /v1/threads/${THREAD}/files`]: () => ok({ file: readyFile({ id: ids[started++], state: 'checking' }), upload: { url: 'https://bucket.test/put', method: 'PUT', headers: {}, expiresAt: T } }, 201),
        ...Object.fromEntries(ids.map((id) => [`POST /v1/threads/${THREAD}/files/${id}/complete`, () => ok(readyFile({ id, state: 'checking' }))])),
      },
    });
    await upload(user, pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'));
    expect(within(await screen.findByTestId('file-strip')).getAllByRole('listitem')).toHaveLength(3);
    await user.type(screen.getByTestId('preview-caption'), 'All three');
    await user.click(screen.getByTestId('preview-send'));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.map((r) => bodyOf(r))).toEqual([
      { body: 'All three', fileId: ids[0] },
      { body: '', fileId: ids[1] },
      { body: '', fileId: ids[2] },
    ]);
  });

  it('keeps at most five files and says so', async () => {
    const { user } = clientPortal();
    await upload(user, ...Array.from({ length: 6 }, (_, i) => pdf(`f${i}.pdf`)));
    expect(within(await screen.findByTestId('file-strip')).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByTestId('attach-notice')).toHaveTextContent('Only 5 files at a time.');
  });

  it('a file over 10 MB is refused with its name, and nothing opens', async () => {
    const { user, api } = clientPortal();
    await upload(user, pdf('big.pdf', 11 * 1024 * 1024));
    expect(await screen.findByTestId('attach-notice')).toHaveTextContent('big.pdf: the file is larger than 10 MB.');
    expect(screen.queryByTestId('file-preview-step')).toBeNull();
    expect(api.count(`POST /v1/threads/${THREAD}/files`)).toBe(0);
  });

  it('a file of another type is refused with its name', async () => {
    const { user } = clientPortal();
    await openMenu(user);
    fireEvent.change(await screen.findByTestId('attach-input'), { target: { files: [new File(['x'], 'notes.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })] } });
    expect(await screen.findByTestId('attach-notice')).toHaveTextContent('notes.docx: choose a PDF, JPEG or PNG file.');
    expect(screen.queryByTestId('file-preview-step')).toBeNull();
  });

  it('a send that fails stays on the step with Not sent and Retry; the retry does not upload twice and sends once', async () => {
    const attempts: StubRequest[] = [];
    const { user, api } = clientPortal({
      extra: {
        [`POST /v1/threads/${THREAD}/messages`]: (request) => {
          attempts.push(request);
          if (attempts.length === 1) return fail(500, 'INTERNAL');
          return ok({ message: message('m-9', readyFile({ state: 'checking' }), { from: 'client', mine: true, authorName: null }), deferredUntil: null }, 201);
        },
      },
    });
    await upload(user, pdf());
    await user.click(await screen.findByTestId('preview-send'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent.');
    const retry = screen.getByTestId('preview-send');
    expect(retry).toHaveTextContent('Retry');
    await user.click(retry);
    await waitFor(() => expect(screen.queryByTestId('file-preview-step')).toBeNull());
    expect(api.count(`POST /v1/threads/${THREAD}/files`)).toBe(1);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]!.headers.get('Idempotency-Key')).toBe(attempts[1]!.headers.get('Idempotency-Key'));
  });

  it('a conversation that ended while the file was open says so and keeps the step', async () => {
    const { user } = clientPortal({ extra: { [`POST /v1/threads/${THREAD}/files`]: () => fail(409, 'THREAD_ENDED') } });
    await upload(user, pdf());
    await user.click(await screen.findByTestId('preview-send'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('file-preview-step')).toBeInTheDocument();
  });
});

describe('a document already in MTB3A', () => {
  it('lists the documents with their type, day and size; a pick becomes the preview, and Send sends it as a document', async () => {
    const { user, sent, api } = clientPortal();
    const d = await openMenu(user);
    await user.click(await d.findByTestId('attach-document'));
    const row = await screen.findByTestId('picker-row');
    expect(row).toHaveTextContent('Galilee Mills');
    expect(row).toHaveTextContent(/Receipt · .*2026 · PDF · 239 KB/);
    await user.click(row);
    const step = await screen.findByTestId('file-preview-step');
    expect(within(step).getByText('Galilee Mills.pdf')).toBeInTheDocument();
    expect(api.count(`POST /v1/threads/${THREAD}/files/from-source`)).toBe(1);
    expect(bodyOf(api.calls.find((c) => c.url.pathname.endsWith('/from-source'))!)).toEqual({ sourceId: 'mtb3a:aaaa' });
    await user.type(screen.getByTestId('preview-caption'), 'Flour');
    await user.click(screen.getByTestId('preview-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(bodyOf(sent[0]!)).toEqual({ body: 'Flour', fileId: FILE_ID });
    // A document in MTB3A is already in the bucket: nothing uploads.
    expect(put).not.toHaveBeenCalled();
    expect(api.count(`POST /v1/threads/${THREAD}/files`)).toBe(0);
    expect(vi.mocked(trackPortal)).toHaveBeenCalledWith('accountant_thread_message_sent', { side: 'client', deferred: false, has_file: true, source: 'document' });
  });

  it('says so when there are none', async () => {
    const { user } = clientPortal({ extra: { [`GET /v1/threads/${THREAD}/file-sources`]: () => ok({ items: [], nextCursor: null }) } });
    const d = await openMenu(user);
    await user.click(await d.findByTestId('attach-document'));
    expect(await screen.findByTestId('picker-empty')).toHaveTextContent('No documents yet');
  });

  it('pages with Show more', async () => {
    let page = 0;
    const { user } = clientPortal({
      extra: {
        [`GET /v1/threads/${THREAD}/file-sources`]: (request) => {
          page += 1;
          return request.url.searchParams.get('cursor') ? ok({ items: [{ ...SOURCE, sourceId: 'mtb3a:bbbb', title: 'Second' }], nextCursor: null }) : ok({ items: [SOURCE], nextCursor: 'next' });
        },
      },
    });
    const d = await openMenu(user);
    await user.click(await d.findByTestId('attach-document'));
    await screen.findByText('Galilee Mills');
    await user.click(screen.getByTestId('picker-more'));
    expect(await screen.findByText('Second')).toBeInTheDocument();
    expect(page).toBe(2);
  });

  it('a document that is no longer there stays on the list with Not sent', async () => {
    const { user } = clientPortal({ extra: { [`POST /v1/threads/${THREAD}/files/from-source`]: () => fail(404, 'NOT_FOUND') } });
    const d = await openMenu(user);
    await user.click(await d.findByTestId('attach-document'));
    await user.click(await screen.findByTestId('picker-row'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent.');
    expect(screen.getByTestId('document-picker')).toBeInTheDocument();
  });

  it('Back from the list returns to the conversation', async () => {
    const { user } = clientPortal();
    const d = await openMenu(user);
    await user.click(await d.findByTestId('attach-document'));
    await user.click(await screen.findByTestId('picker-back'));
    expect(screen.queryByTestId('document-picker')).toBeNull();
    expect(screen.getByTestId('conversation-thread')).toBeVisible();
  });
});

describe('the file in a bubble', () => {
  it('ready: a row with the name, type and size that opens the file large, and a Download beside it', async () => {
    const { user, api } = clientPortal({ thread: detail([message('m-1', readyFile())]) });
    const open = await screen.findByTestId('conversation-file-open');
    expect(open).toHaveTextContent('march.pdf');
    expect(open).toHaveTextContent('PDF · 1.8 MB');
    expect(screen.queryByTestId('conversation-file-checking')).toBeNull();
    await user.click(open);
    expect(await screen.findByTestId('conversation-file-viewer')).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname.endsWith('/download') && c.url.searchParams.get('disposition') === 'inline')).toBe(true));
    expect(screen.getByTestId('conversation-viewer-download')).toBeInTheDocument();
    expect(screen.getByTestId('conversation-file-download')).toBeInTheDocument();
  });

  it('checking: says so and does not open', async () => {
    clientPortal({ thread: detail([message('m-1', readyFile({ state: 'checking' }))]) });
    expect(await screen.findByTestId('conversation-file-checking')).toHaveTextContent('Checking this file…');
    expect(screen.queryByTestId('conversation-file-open') && screen.getByTestId('conversation-file').querySelector('button.hp-conv-file-open')).toBeNull();
    expect(screen.queryByTestId('conversation-file-download')).toBeNull();
  });

  it('blocked: names the file, says it is blocked, and does not open', async () => {
    clientPortal({ thread: detail([message('m-1', readyFile({ state: 'blocked' }))]) });
    expect(await screen.findByTestId('conversation-file-blocked')).toHaveTextContent('Blocked: this file may be harmful');
    expect(screen.getByTestId('conversation-file')).toHaveTextContent('march.pdf');
    expect(screen.getByTestId('conversation-file').querySelector('button.hp-conv-file-open')).toBeNull();
    expect(screen.queryByTestId('conversation-file-download')).toBeNull();
  });

  it('an image that is ready shows as a picture; the message text stays with it', async () => {
    clientPortal({
      thread: detail([message('m-1', readyFile({ filename: 'shot.png', mimeType: 'image/png' }), { body: 'The shop front' })]),
      extra: { [`GET /v1/threads/${THREAD}/files/${FILE_ID}/download`]: () => ok({ url: 'https://bucket.test/shot.png', expiresAt: T, filename: 'shot.png', mimeType: 'image/png' }) },
    });
    const picture = await screen.findByTestId('conversation-file-picture');
    expect(picture.querySelector('img')).toHaveAttribute('src', 'https://bucket.test/shot.png');
    expect(screen.getByText('The shop front')).toBeInTheDocument();
  });

  it('a file with no text shows no empty text line', async () => {
    clientPortal({ thread: detail([message('m-1', readyFile())]) });
    const bubble = await screen.findByTestId('conversation-bubble');
    expect(bubble.querySelectorAll('span[dir="auto"]')).toHaveLength(0);
  });
});

describe('the accountant’s side', () => {
  const BASE = `/v1/clients/${CLIENT_BOOK}/threads`;

  it('the same plus, the same step, on the accountant’s routes', async () => {
    const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
    const sent: StubRequest[] = [];
    stubApi({
      'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features: ['accountant_messages', 'accountant_threads'] }, clients: [] }),
      ...emptyProfileRoutes(),
      'GET /v1/billing': () => ok({ configured: false }),
      'GET /v1/clients': () => ok({ items: [] }),
      'GET /v1/clients/message-settings': () => ok({ officeName: null }),
      'GET /v1/clients/threads': () => ok({ threads: [], nextCursor: null }),
      'GET /v1/clients/messages': () => ok({ items: [] }),
      'GET /v1/clients/message-templates': () => ok({ items: [] }),
      [`GET ${BASE}`]: () => ok(detail([], { profileId: CLIENT_BOOK })),
      [`POST ${BASE}/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
      [`POST ${BASE}/${THREAD}/files`]: () => ok({ file: readyFile({ state: 'checking' }), upload: { url: 'https://bucket.test/put', method: 'PUT', headers: {}, expiresAt: T } }, 201),
      [`POST ${BASE}/${THREAD}/files/${FILE_ID}/complete`]: () => ok(readyFile({ state: 'checking' })),
      [`POST ${BASE}/${THREAD}/messages`]: (request) => {
        sent.push(request);
        return ok({ message: message('m-1', readyFile({ state: 'checking' }), { mine: true, authorName: null, from: 'accountant' }), deferredUntil: null }, 201);
      },
    });
    const { user } = renderPortal(`/client-books?view=messages&tab=conversations&talk=${CLIENT_BOOK}`);
    await upload(user, pdf('vat.pdf'));
    await user.click(await screen.findByTestId('preview-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(bodyOf(sent[0]!)).toEqual({ body: '', fileId: FILE_ID });
    expect(vi.mocked(trackPortal)).toHaveBeenCalledWith('accountant_thread_message_sent', expect.objectContaining({ side: 'accountant', has_file: true, source: 'upload' }));
  });
});

describe('text only', () => {
  it('a plain message still goes without a file and says has_file false', async () => {
    const { user, sent } = clientPortal();
    const d = await drawer();
    await user.type(await d.findByLabelText('Reply'), 'Hello');
    await user.click(d.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(bodyOf(sent[0]!)).toEqual({ body: 'Hello' });
    expect(vi.mocked(trackPortal)).toHaveBeenCalledWith('accountant_thread_message_sent', { side: 'client', deferred: false, has_file: false });
  });
});
void MINE;
