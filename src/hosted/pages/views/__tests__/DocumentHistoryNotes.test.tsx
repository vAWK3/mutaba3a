import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const tracked = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: tracked }));
vi.mock('../../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pdf-pages" /> }));

/** MUT-1909 (epic MUT-1586): History and Internal notes in the issued document's rail. */
const DOC = '9c000000-0000-4000-8000-000000000001';
const SELF = 'a0000000-0000-4000-8000-000000000001';
const SAMI = 'a0000000-0000-4000-8000-000000000002';
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true } });
const ACCOUNTANT = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: false, role: null, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read', expenses: 'read', capture: 'read' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true } });
const meFor = (own: typeof OWN) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'document_actions', 'document_send'] } }))(me([own]));

const document = {
  id: DOC, docType: 'TAX_INVOICE', number: 1047, displayNumber: '1047', documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'USD',
  customer: { name: 'Acme Ltd' }, lines: [], gross: '1250.00', subtotal: '1250.00', vat: '0.00', net: '1250.00', discount: '0.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true,
  settled: '0.00', settlement: 'OPEN', outstanding: '1250.00', dueDate: '2026-12-30', overdue: false,
  delivery: { state: 'SENT', at: '2026-12-09T09:15:00Z', channel: 'EMAIL', to: 'rami@galil-build.co.il', emailState: 'BOUNCED' },
};

const event = (kind: string, at: string, o: Record<string, unknown> = {}) => ({ at, kind, actorUserId: SELF, actor: { id: SELF, name: 'Rana' }, isSelf: true, channel: null, to: null, copyIndex: null, copyMark: null, source: null, amount: null, number: null, docType: null, ...o });
const note = (id: string, body: string, o: Record<string, unknown> = {}) => ({ id, body, author: { id: SELF, name: 'Rana' }, createdAt: '2026-12-09T18:05:00Z', editedAt: null, mine: true, ...o });

const ISSUED = event('ISSUED', '2026-12-09T09:00:00Z');
const SENT = event('SENT', '2026-12-09T09:15:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', copyIndex: 0, copyMark: 'ORIGINAL' });
const BOUNCED = event('BOUNCED', '2026-12-09T09:16:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', actorUserId: null, actor: null, isSelf: false, copyIndex: 0, copyMark: 'ORIGINAL' });

type Note = ReturnType<typeof note>;
/** A POST of a note: the page also asks, with a POST, what a download would give (MUT-2800). */
const savesNote = (c: { method: string; url: URL }) => c.method === 'POST' && c.url.pathname.endsWith('/notes');
/** The notes routes over a list the writes change, so the refetch after a save reads what the server would. */
function notesApi(initial: Note[], failFirstPost = false) {
  let list = [...initial];
  let posts = 0;
  const base = `/v1/issued-documents/${DOC}/notes`;
  const routes: Record<string, Handler> = {
    [`GET ${base}`]: () => ok({ items: list }),
    [`POST ${base}`]: (r) => {
      if (failFirstPost && ++posts === 1) return fail(500, 'INTERNAL');
      const added = note(`n${list.length + 10}`, (r.body as { body: string }).body, { createdAt: `2026-12-10T08:0${list.length}:00Z` });
      list = [...list, added];
      return ok(added, 201);
    },
  };
  for (const n of initial) {
    routes[`PATCH ${base}/${n.id}`] = (r) => {
      const edited = { ...list.find((x) => x.id === n.id)!, body: (r.body as { body: string }).body, editedAt: '2026-12-10T09:00:00Z' };
      list = list.map((x) => (x.id === n.id ? edited : x));
      return ok(edited);
    };
    routes[`DELETE ${base}/${n.id}`] = () => ((list = list.filter((x) => x.id !== n.id)), new Response(null, { status: 204 }));
    routes[`POST ${base}/${n.id}/restore`] = () => ((list = [...list, n]), ok(n));
  }
  return routes;
}

function portal(opts: { events?: unknown[]; notes?: Note[]; failFirstPost?: boolean; own?: typeof OWN; extra?: Record<string, Handler> } = {}) {
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(meFor(opts.own ?? OWN)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    [`GET /v1/issued-documents/${DOC}`]: () => ok(document),
    [`GET /v1/issued-documents/${DOC}/events`]: () => ok({ items: opts.events ?? [ISSUED] }),
    ...notesApi(opts.notes ?? [], opts.failFirstPost),
    ...opts.extra,
  };
  const api = stubApi(routes);
  return { ...renderPortal(`/p/${ORG_A}/documents/issued/${DOC}`), ...api };
}

const openHistory = async (user: ReturnType<typeof portal>['user']) => {
  await user.click(await screen.findByTestId('history-toggle'));
  return screen.getByTestId('history-panel');
};
const track = (name: string) => tracked.mock.calls.filter((c) => (c as unknown[])[0] === name).map((c) => (c as unknown[])[1]);

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  tracked.mockClear();
});
afterEach(() => localStorage.clear());

describe('History row (MUT-1909, layout A)', () => {
  it('is one closed row with the count and no error mark while nothing went wrong; the entries wait until it opens', async () => {
    portal({ events: [ISSUED, event('SENT', '2026-12-09T09:15:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', copyIndex: 0, copyMark: 'ORIGINAL' })] });
    expect(await screen.findByTestId('history-count')).toHaveTextContent('2');
    expect(screen.getByTestId('history-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('history-problem')).toBeNull();
    expect(within(screen.getByTestId('history-panel')).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('shows the error mark on the closed row while the last send is bounced, and drops it after a send that went through', async () => {
    const { unmount } = portal({ events: [ISSUED, SENT, BOUNCED] });
    expect(await screen.findByTestId('history-problem')).toBeInTheDocument();
    unmount();
    portal({ events: [ISSUED, SENT, BOUNCED, event('SENT', '2026-12-09T09:30:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', copyIndex: 1, copyMark: 'COPY' })] });
    expect(await screen.findByTestId('history-count')).toHaveTextContent('4');
    expect(screen.queryByTestId('history-problem')).toBeNull();
  });

  it('opens in place, newest first, with the mark, the time and the person line (You, a name, nobody)', async () => {
    const { user } = portal({
      events: [
        ISSUED,
        event('SENT', '2026-12-09T09:15:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', copyIndex: 0, copyMark: 'ORIGINAL' }),
        event('DOWNLOADED', '2026-12-09T09:20:00Z', { actorUserId: SAMI, actor: { id: SAMI, name: 'Sami' }, isSelf: false, copyIndex: 1, copyMark: 'COPY' }),
        event('PAYMENT', '2026-12-09T09:40:00Z', { actorUserId: null, actor: null, isSelf: false, amount: '400.00' }),
        event('SHARED', '2026-12-09T09:50:00Z', { actorUserId: SAMI, actor: null, isSelf: false, copyMark: 'COPY' }),
      ],
    });
    const panel = await openHistory(user);
    const entries = within(panel).getAllByRole('listitem');
    expect(entries.map((e) => e.textContent)).toEqual([
      expect.stringContaining('Shared · Copy'),
      expect.stringContaining('Payment $400.00'),
      expect.stringContaining('Downloaded · Copy'),
      expect.stringContaining('rami@galil-build.co.il'),
      expect.stringContaining('Issued'),
    ]);
    expect(entries[0]).toHaveTextContent('Former member');
    expect(entries[1]).not.toHaveTextContent(/You|Former|Sami|Rana/);
    expect(entries[2]).toHaveTextContent('Sami');
    expect(entries[3]).toHaveTextContent('Original');
    expect(entries[4]).toHaveTextContent('You');
    expect(screen.getByTestId('history-toggle')).toHaveAttribute('aria-expanded', 'true');
  });

  it('prints every kind in the document’s own currency: write-off, its undo by a payment, a credit note, a cancellation', async () => {
    const { user } = portal({
      events: [
        event('WRITTEN_OFF', '2026-12-09T10:00:00Z', { amount: '400.00' }),
        event('WRITE_OFF_UNDONE', '2026-12-09T10:05:00Z', { amount: '400.00', source: 'payment' }),
        event('CREDITED', '2026-12-09T10:10:00Z', { amount: '120.00', number: 1060 }),
        event('PAYMENT', '2026-12-09T10:12:00Z', { amount: '50.00', number: 2051, docType: 'RECEIPT' }),
        event('PAYMENT_REVERSED', '2026-12-09T10:13:00Z', { amount: '50.00' }),
        event('CANCELLED', '2026-12-09T10:15:00Z', { number: 9 }),
      ],
    });
    const panel = await openHistory(user);
    const text = within(panel).getAllByRole('listitem').map((e) => e.textContent ?? '');
    expect(text[5]).toContain('Written off $400.00');
    expect(text[4]).toContain('Write-off undone $400.00 · by a payment');
    expect(text[3]).toContain('Credit note 1060 · $120.00');
    expect(text[2]).toContain('Payment $50.00 · Receipt 2051');
    expect(text[1]).toContain('Payment reversed $50.00');
    expect(text[0]).toContain('Cancelled');
  });

  it('marks only a bounced or failed entry as a problem', async () => {
    const { user } = portal({ events: [ISSUED, SENT, BOUNCED] });
    const panel = await openHistory(user);
    const entries = within(panel).getAllByRole('listitem');
    expect(entries[0]).toHaveAttribute('data-problem', 'true');
    expect(entries[0]).toHaveTextContent('Bounced');
    expect(entries[1]).not.toHaveAttribute('data-problem');
    expect(entries[2]).not.toHaveAttribute('data-problem');
  });

  it('an accountant sees no address: Sent by email, Email bounced', async () => {
    const { user } = portal({
      own: ACCOUNTANT,
      events: [ISSUED, event('SENT', '2026-12-09T09:15:00Z', { channel: 'EMAIL', to: null, copyIndex: 0, copyMark: 'ORIGINAL' }), event('BOUNCED', '2026-12-09T09:16:00Z', { channel: 'EMAIL', to: null, copyIndex: 0, copyMark: 'ORIGINAL' })],
    });
    const panel = await openHistory(user);
    expect(panel).toHaveTextContent('Sent by email · Original');
    expect(panel).toHaveTextContent('Email bounced');
    expect(panel.textContent).not.toMatch(/@/);
  });

  it('shows six entries and Show all (n); Show all reveals the rest, moves focus to the first revealed and goes away', async () => {
    const events = Array.from({ length: 8 }, (_, i) => event('DOWNLOADED', `2026-12-09T10:0${i}:00Z`, { copyIndex: i + 1, copyMark: 'COPY' }));
    const { user } = portal({ events });
    const panel = await openHistory(user);
    expect(within(panel).getAllByRole('listitem')).toHaveLength(6);
    await user.click(screen.getByTestId('history-show-all'));
    const entries = within(panel).getAllByRole('listitem');
    expect(entries).toHaveLength(8);
    expect(entries[6]).toHaveFocus();
    expect(screen.queryByTestId('history-show-all')).toBeNull();
    expect(await screen.findByTestId('history-count')).toHaveTextContent('8');
  });

  it('a log that did not load says so with Retry, and Retry asks again', async () => {
    let calls = 0;
    const { user } = portal({ extra: { [`GET /v1/issued-documents/${DOC}/events`]: () => (++calls === 1 ? fail(500, 'INTERNAL') : ok({ items: [ISSUED] })) } });
    const panel = await openHistory(user);
    expect(await within(panel).findByText("History didn't load.")).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Retry' }));
    expect(await within(panel).findByText('Issued')).toBeInTheDocument();
  });

  it('the Delivery fact opens History and counts once with via=delivery; the row afterwards does not count again', async () => {
    const { user } = portal({ events: [ISSUED, SENT, BOUNCED] });
    await user.click(await screen.findByTestId('issued-delivery-link'));
    expect(screen.getByTestId('history-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(track('document_history_opened')).toEqual([{ doc_type: 'tax_invoice', from: 'page', via: 'delivery' }]);
    await user.click(screen.getByTestId('history-toggle')); // closes
    await user.click(screen.getByTestId('history-toggle')); // opens again
    expect(track('document_history_opened')).toHaveLength(1);
  });

  it('opened by the row counts via=row', async () => {
    const { user } = portal();
    await openHistory(user);
    expect(track('document_history_opened')).toEqual([{ doc_type: 'tax_invoice', from: 'page', via: 'row' }]);
  });

  it('a send while it is open adds the entry on top with the row flash; the count follows', async () => {
    let events = [ISSUED, SENT];
    const { user, queryClient } = portal({ extra: { [`GET /v1/issued-documents/${DOC}/events`]: () => ok({ items: events }) } });
    const panel = await openHistory(user);
    await within(panel).findByText(/Original/);
    events = [...events, event('SENT', '2026-12-09T09:30:00Z', { channel: 'EMAIL', to: 'rami@galil-build.co.il', copyIndex: 1, copyMark: 'COPY' })];
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(within(panel).getAllByRole('listitem')).toHaveLength(3));
    expect(within(panel).getAllByRole('listitem')[0]).toHaveClass('hp-row-flash');
    expect(within(panel).getAllByRole('listitem')[1]).not.toHaveClass('hp-row-flash');
  });

  it('reads in Arabic: the title, a day header and the person line', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const { user } = portal({ events: [ISSUED] });
    const panel = await openHistory(user);
    expect(screen.getByTestId('history-toggle')).toHaveTextContent('السجل');
    expect(within(panel).getByText('صدر')).toBeInTheDocument();
    expect(within(panel).getByText('أنت')).toBeInTheDocument();
  });
});

describe('Internal notes (MUT-1909, layout A)', () => {
  it('with no notes the group is one row, Add an internal note, above the History row', async () => {
    portal();
    const add = await screen.findByTestId('note-add');
    expect(add).toHaveTextContent('Add an internal note');
    expect(screen.getByRole('heading', { name: 'Internal notes' })).toBeInTheDocument();
    expect(screen.getByTestId('document-notes').compareDocumentPosition(screen.getByTestId('document-history')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lists notes oldest first with the person, the day and time, and edited; only your own carry the overflow', async () => {
    portal({
      notes: [
        note('n1', 'Called, pays Sunday', { createdAt: '2026-12-08T10:00:00Z' }),
        note('n2', "Don't issue before the 20th", { author: { id: SAMI, name: 'Sami' }, mine: false, createdAt: '2026-12-09T18:05:00Z', editedAt: '2026-12-09T18:30:00Z' }),
        note('n3', 'Former', { author: null, mine: false, createdAt: '2026-12-09T19:00:00Z' }),
      ],
    });
    const items = await screen.findAllByTestId('note');
    expect(items.map((i) => i.querySelector('.hp-note-body')?.textContent)).toEqual(['Called, pays Sunday', "Don't issue before the 20th", 'Former']);
    expect(items[0]).toHaveTextContent(/^Called, pays SundayYou · /);
    expect(items[1]).toHaveTextContent(/Sami · .* · edited/);
    expect(items[2]).toHaveTextContent('Former member');
    expect(within(items[0]!).getByRole('button', { name: 'Note actions' })).toBeInTheDocument();
    expect(within(items[1]!).queryByRole('button', { name: 'Note actions' })).toBeNull();
    expect(within(items[2]!).queryByRole('button', { name: 'Note actions' })).toBeNull();
    expect(screen.getByTestId('note-add')).toHaveTextContent('Add a note');
  });

  it('adds a note in place: Save is off while empty, the note lands at the end with the flash and "Saved", no toast; one analytics event with no text', async () => {
    const { user, calls } = portal({ notes: [note('n1', 'First')] });
    await user.click(await screen.findByTestId('note-add'));
    expect(screen.getByTestId('note-save')).toBeDisabled();
    await user.type(screen.getByTestId('note-field'), '  Pays Sunday  ');
    await user.click(screen.getByTestId('note-save'));
    await waitFor(() => expect(screen.getAllByTestId('note')).toHaveLength(2));
    const added = screen.getAllByTestId('note')[1]!;
    expect(added).toHaveTextContent('Pays Sunday');
    expect(added.closest('.hp-note-clip')).toHaveClass('hp-row-flash');
    expect(screen.queryByTestId('note-composer')).toBeNull();
    expect(calls.find(savesNote)?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls.find(savesNote)?.body).toEqual({ body: 'Pays Sunday' });
    expect(track('document_note_added')).toEqual([{ doc_type: 'tax_invoice', length_bucket: 'up_to_50', by: 'owner' }]);
    expect(JSON.stringify(tracked.mock.calls)).not.toContain('Pays Sunday');
  });

  it('Enter is a new line; Ctrl+Enter saves', async () => {
    const { user, calls } = portal();
    await user.click(await screen.findByTestId('note-add'));
    await user.type(screen.getByTestId('note-field'), 'one{Enter}two');
    expect(screen.getByTestId('note-field')).toHaveValue('one\ntwo');
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(calls.filter(savesNote).map((c) => c.body)).toEqual([{ body: 'one\ntwo' }]));
  });

  it('Escape closes and keeps the draft; reopening restores it; Cancel discards it', async () => {
    const { user } = portal();
    await user.click(await screen.findByTestId('note-add'));
    await user.type(screen.getByTestId('note-field'), 'half a thought');
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('note-composer')).toBeNull();
    await user.click(screen.getByTestId('note-add'));
    expect(screen.getByTestId('note-field')).toHaveValue('half a thought');
    await user.click(screen.getByTestId('note-cancel'));
    await user.click(screen.getByTestId('note-add'));
    expect(screen.getByTestId('note-field')).toHaveValue('');
  });

  it('counts from 200 left and past the limit says how many too many and disables Save; the text is never cut', async () => {
    const { user } = portal();
    await user.click(await screen.findByTestId('note-add'));
    const field = screen.getByTestId('note-field');
    expect(screen.queryByTestId('note-counter')).toBeNull();
    await user.click(field);
    await user.paste('a'.repeat(1810));
    expect(screen.getByTestId('note-counter')).toHaveTextContent('190 left');
    await user.paste('a'.repeat(220));
    expect(screen.getByTestId('note-counter')).toHaveTextContent('30 too many');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByTestId('note-save')).toBeDisabled();
    expect((field as HTMLTextAreaElement).value).toHaveLength(2030);
  });

  it('a failed save keeps the text, says so inline (an alert, no toast), and Save again retries with the same key', async () => {
    const { user, calls } = portal({ failFirstPost: true });
    await user.click(await screen.findByTestId('note-add'));
    await user.type(screen.getByTestId('note-field'), 'Try');
    await user.click(screen.getByTestId('note-save'));
    expect(await screen.findByTestId('note-error')).toHaveTextContent('Not saved. Try again.');
    expect(screen.getByTestId('note-field')).toHaveValue('Try');
    await user.click(screen.getByTestId('note-save'));
    await waitFor(() => expect(screen.getAllByTestId('note')).toHaveLength(1));
    const keys = calls.filter(savesNote).map((c) => c.headers.get('Idempotency-Key'));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(screen.queryByTestId('note-error')).toBeNull();
  });

  it('edits your own note: the field has its text, saving updates it in place with "edited"', async () => {
    const { user } = portal({ notes: [note('n1', 'Old text')] });
    const first = await screen.findByTestId('note');
    await user.click(within(first).getByRole('button', { name: 'Note actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const field = screen.getByTestId('note-field');
    expect(field).toHaveValue('Old text');
    await user.clear(field);
    await user.type(field, 'New text');
    await user.click(screen.getByTestId('note-save'));
    await waitFor(() => expect(screen.getByTestId('note')).toHaveTextContent('New text'));
    expect(screen.getByTestId('note')).toHaveTextContent('edited');
    expect(track('document_note_edited')).toEqual([{}]);
  });

  it('delete: the note leaves at once, the toast offers Undo, and Undo puts it back in the same place', async () => {
    const n1 = note('n1', 'First', { createdAt: '2026-12-08T10:00:00Z' });
    const n2 = note('n2', 'Second', { createdAt: '2026-12-09T10:00:00Z' });
    const { user } = portal({ notes: [n1, n2] });
    const first = (await screen.findAllByTestId('note'))[0]!;
    await user.click(within(first).getByRole('button', { name: 'Note actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByText('Note deleted')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('note')).toHaveLength(1));
    expect(track('document_note_deleted')).toEqual([{}]);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.getAllByTestId('note')).toHaveLength(2));
    expect(screen.getAllByTestId('note').map((i) => i.querySelector('.hp-note-body')?.textContent)).toEqual(['First', 'Second']);
  });

  it('a note someone else wrote has no control; an accountant adds one and it counts as by=accountant', async () => {
    const { user } = portal({
      own: ACCOUNTANT,
      notes: [note('n1', 'Owner note', { mine: false, author: { id: SAMI, name: 'Rana' } })],
    });
    const first = await screen.findByTestId('note');
    expect(within(first).queryByRole('button', { name: 'Note actions' })).toBeNull();
    await user.click(screen.getByTestId('note-add'));
    await user.type(screen.getByTestId('note-field'), 'Mine');
    await user.click(screen.getByTestId('note-save'));
    await waitFor(() => expect(screen.getAllByTestId('note')).toHaveLength(2));
    expect(track('document_note_added')).toEqual([{ doc_type: 'tax_invoice', length_bucket: 'up_to_50', by: 'accountant' }]);
  });

});
