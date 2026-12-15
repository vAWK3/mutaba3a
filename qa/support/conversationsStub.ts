import { randomUUID } from 'node:crypto';
import { ACCOUNTANT_ID } from './messagesStub';
import { STORAGE } from './portalApi';

/**
 * MUT-1712 (MUT-1427 S2, ADR-508): an in-memory stand-in for MUT-1711's conversation routes, mounted on `ClientBooksApi`
 * (`conversations: new ConversationsStub()` and `features: ['accountant_threads']`). The signed-in person is both the
 * client (profile `clientProfileId`) and the accountant of the stub's clients; one thread per profile, both sides read it.
 * Unread, block, grant end and quiet hours behave as the server's: a write in quiet hours answers `deferredUntil`.
 */
type Answer = { status: number; contentType?: string; body: string };
const json = (body: unknown, status = 200): Answer => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string): Answer => json({ error: { code, message: code, details: null, requestId: 'qa' } }, status);
const empty = (): Answer => ({ status: 204, body: '' });

export interface StubConversationMessage {
  id: string;
  from: 'client' | 'accountant';
  authorName: string | null;
  body: string;
  createdAt: string;
  broadcast?: boolean;
  /** MUT-1999: the one file on the message. */
  file?: StubThreadFile;
}
/** MUT-1999: the file on a message, as the API shows it. */
export interface StubThreadFile {
  id: string;
  filename: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  state: 'checking' | 'ready' | 'blocked';
}
/** MUT-1999: a document already in MTB3A the picker lists. */
export interface StubFileSource {
  sourceId: string;
  kind: 'receipt' | 'bill' | 'invoice' | 'credit_note' | 'document';
  title: string;
  date: string;
  mimeType: StubThreadFile['mimeType'];
  sizeBytes: number;
}
export interface StubConversation {
  id: string;
  profileId: string;
  accountantUserId: string;
  accountantName: string;
  ended: boolean;
  messages: StubConversationMessage[];
  clientSeen: number;
  accountantSeen: number;
}

export class ConversationsStub {
  threads: StubConversation[] = [];
  /** The client blocked this accountant. */
  blocked = false;
  /** An ISO instant: writes answer `deferredUntil` with it (a night send). */
  holdUntil: string | null = null;
  /** MUT-1732: profiles with an active accountant grant (`grant-<profileId>`) and no conversation yet: the client may start one. */
  grantedProfiles = new Set<string>();
  /** MUT-1999: the documents already in MTB3A the picker lists (the thread's profile's clean receipts and bills). */
  sources: StubFileSource[] = [{ sourceId: 'mtb3a:flour', kind: 'receipt', title: 'Galilee Mills', date: '2026-11-02', mimeType: 'application/pdf', sizeBytes: 245_000 }];
  /** MUT-1999: what a file sent in this run reads as: still being checked (the server's first answer), ready or blocked. */
  sentFileState: StubThreadFile['state'] = 'checking';
  /** MUT-1999: files started or made from a source, by id (not on a message yet). */
  readonly files = new Map<string, StubThreadFile>();
  private readonly profileNames: Record<string, string>;

  constructor(profileNames: Record<string, string> = {}) {
    this.profileNames = profileNames;
  }

  /** A conversation on a profile, with its messages (oldest first), unread for the side that did not write last. */
  seed(profileId: string, messages: { from: 'client' | 'accountant'; body: string; broadcast?: boolean }[], options: { ended?: boolean } = {}): StubConversation {
    const thread: StubConversation = {
      id: randomUUID(),
      profileId,
      accountantUserId: ACCOUNTANT_ID,
      accountantName: 'Sami Khoury',
      ended: options.ended ?? false,
      messages: messages.map((m, i) => ({ id: randomUUID(), from: m.from, authorName: m.from === 'accountant' ? 'Sami Khoury' : null, body: m.body, createdAt: new Date(Date.now() - (messages.length - i) * 60_000).toISOString(), ...(m.broadcast ? { broadcast: true } : {}) })),
      clientSeen: 0,
      accountantSeen: 0,
    };
    this.threads.push(thread);
    return thread;
  }

  clientUnread(profileId: string): number {
    return this.threads.filter((t) => t.profileId === profileId).reduce((n, t) => n + t.messages.slice(t.clientSeen).filter((m) => m.from === 'accountant').length, 0);
  }

  unreadByProfile(): { profileId: string; count: number }[] {
    return [...new Set(this.threads.map((t) => t.profileId))].map((profileId) => ({ profileId, count: this.clientUnread(profileId) })).filter((r) => r.count > 0);
  }

  private clientView(t: StubConversation) {
    return {
      id: t.id,
      kind: 'accountant',
      profileId: t.profileId,
      accountantUserId: t.accountantUserId,
      accountantName: t.accountantName,
      state: t.ended ? 'ended' : 'open',
      lastMessageAt: t.messages.at(-1)?.createdAt ?? new Date().toISOString(),
      unread: t.messages.slice(t.clientSeen).some((m) => m.from === 'accountant'),
      youBlocked: this.blocked,
      messages: t.messages.map((m) => ({ ...m, file: m.file ?? null, mine: m.from === 'client', broadcast: undefined })),
    };
  }

  private accountantView(t: StubConversation) {
    return {
      ...this.clientView(t),
      state: 'open',
      unread: t.messages.slice(t.accountantSeen).some((m) => m.from === 'client'),
      blocked: this.blocked,
      youBlocked: undefined,
      messages: t.messages.map((m) => ({ ...m, file: m.file ?? null, mine: m.from === 'accountant' })),
    };
  }

  private write(t: StubConversation, from: 'client' | 'accountant', body: string, fileId?: string): Answer {
    const file = fileId ? this.files.get(fileId) : undefined;
    if (fileId && !file) return error(404, 'NOT_FOUND');
    const message: StubConversationMessage = { id: randomUUID(), from, authorName: from === 'accountant' ? 'Sami Khoury' : null, body, createdAt: new Date().toISOString(), ...(file ? { file: { ...file, state: this.sentFileState } } : {}) };
    t.messages.push(message);
    return json({ message: { ...message, file: message.file ?? null, mine: true }, deferredUntil: this.holdUntil }, 201);
  }

  /** MUT-1999: the file routes of one thread, the same for both sides (`rest` is what follows the thread's own path). */
  private fileRoutes(method: string, rest: string, body: Record<string, unknown> | null, url: URL): Answer | null {
    if (method === 'GET' && rest === '/file-sources') return json({ items: this.sources, nextCursor: null });
    if (method === 'POST' && rest === '/files') {
      const id = randomUUID();
      const file: StubThreadFile = { id, filename: String(body?.filename), mimeType: body?.mimeType as StubThreadFile['mimeType'], sizeBytes: Number(body?.sizeBytes), state: 'checking' };
      this.files.set(id, file);
      return json({ file, upload: { url: `${STORAGE}/thread-files/${id}`, method: 'PUT', headers: { 'Content-Type': file.mimeType }, expiresAt: new Date(Date.now() + 600_000).toISOString() } }, 201);
    }
    if (method === 'POST' && rest === '/files/from-source') {
      const source = this.sources.find((x) => x.sourceId === body?.sourceId);
      if (!source) return error(404, 'NOT_FOUND');
      const id = randomUUID();
      const file: StubThreadFile = { id, filename: `${source.title}.${source.mimeType === 'application/pdf' ? 'pdf' : 'png'}`, mimeType: source.mimeType, sizeBytes: source.sizeBytes, state: 'ready' };
      this.files.set(id, file);
      return json(file, 201);
    }
    const one = /^\/files\/([\w-]+)\/(complete|download)$/.exec(rest);
    if (one) {
      const file = this.files.get(one[1]!);
      if (!file) return error(404, 'NOT_FOUND');
      if (method === 'POST' && one[2] === 'complete') return json(file);
      if (method === 'GET' && one[2] === 'download') return json({ url: `${STORAGE}/thread-files/${file.id}?disposition=${url.searchParams.get('disposition') ?? 'attachment'}`, expiresAt: new Date(Date.now() + 600_000).toISOString(), filename: file.filename, mimeType: file.mimeType });
    }
    return null;
  }

  answer(method: string, path: string, url: URL, body: Record<string, unknown> | null): Answer | null {
    if (method === 'GET' && path === '/v1/threads') {
      const profileId = url.searchParams.get('profileId');
      const threads = this.threads.filter((t) => t.profileId === profileId);
      const startable = profileId && this.grantedProfiles.has(profileId) && threads.length === 0 ? [{ grantId: `grant-${profileId}`, accountantName: 'Sami Khoury' }] : [];
      return json({ threads: threads.map((t) => ({ ...this.clientView(t), messages: undefined })), nextCursor: null, startable });
    }
    // MUT-1732: the client starts the conversation by grant (404 without an active one).
    if (method === 'POST' && path === '/v1/threads') {
      const profileId = String(body?.profileId ?? '');
      const existing = this.threads.find((t) => t.profileId === profileId);
      if (existing) return json(this.clientView(existing), 200);
      if (!this.grantedProfiles.has(profileId) || body?.grantId !== `grant-${profileId}`) return error(404, 'NOT_FOUND');
      return json(this.clientView(this.seed(profileId, [])), 201);
    }
    const clientFiles = /^\/v1\/threads\/([\w-]+)(\/files.*|\/file-sources)$/.exec(path);
    if (clientFiles) {
      const t = this.threads.find((x) => x.id === clientFiles[1]);
      if (!t) return error(404, 'NOT_FOUND');
      return t.ended ? error(409, 'THREAD_ENDED') : (this.fileRoutes(method, clientFiles[2]!, body, url) ?? error(404, 'NOT_FOUND'));
    }
    const one = /^\/v1\/threads\/([\w-]+)(\/messages|\/seen)?$/.exec(path);
    if (one) {
      const t = this.threads.find((x) => x.id === one[1]);
      if (!t) return error(404, 'NOT_FOUND');
      if (method === 'GET' && !one[2]) return json(this.clientView(t));
      if (method === 'POST' && one[2] === '/seen') {
        t.clientSeen = t.messages.length;
        return empty();
      }
      if (method === 'POST' && one[2] === '/messages') return t.ended ? error(409, 'THREAD_ENDED') : this.write(t, 'client', String(body?.body ?? ''), typeof body?.fileId === 'string' ? body.fileId : undefined);
    }
    const block = /^\/v1\/me\/accountant-message-blocks\/([\w-]+)$/.exec(path);
    if (block && (method === 'POST' || method === 'DELETE')) {
      this.blocked = method === 'POST';
      return json({ accountantUserId: block[1], blocked: this.blocked });
    }
    if (method === 'GET' && path === '/v1/clients/threads') {
      const rows = this.threads.filter((t) => !t.ended).map((t) => ({ id: t.id, profileId: t.profileId, profileName: this.profileNames[t.profileId] ?? 'Client', lastMessageAt: t.messages.at(-1)?.createdAt ?? new Date().toISOString(), unread: t.messages.slice(t.accountantSeen).some((m) => m.from === 'client'), lastFrom: t.messages.at(-1)?.from ?? 'client' }));
      return json({ threads: rows, nextCursor: null });
    }
    const mineFiles = /^\/v1\/clients\/([\w-]+)\/threads\/([\w-]+)(\/files.*|\/file-sources)$/.exec(path);
    if (mineFiles) {
      const t = this.threads.find((x) => x.id === mineFiles[2] && x.profileId === mineFiles[1] && !x.ended);
      if (!t) return error(404, 'NOT_FOUND');
      return this.blocked ? error(403, 'THREAD_BLOCKED') : (this.fileRoutes(method, mineFiles[3]!, body, url) ?? error(404, 'NOT_FOUND'));
    }
    const mine = /^\/v1\/clients\/([\w-]+)\/threads(?:\/([\w-]+)\/(messages|seen))?$/.exec(path);
    if (mine) {
      const t = this.threads.find((x) => x.profileId === mine[1] && !x.ended);
      if (method === 'GET' && !mine[2]) return t ? json(this.accountantView(t)) : error(404, 'NOT_FOUND');
      if (method === 'POST' && !mine[2]) {
        const opened = t ?? this.seed(mine[1]!, []);
        return json(this.accountantView(opened), t ? 200 : 201);
      }
      if (!t) return error(404, 'NOT_FOUND');
      if (mine[3] === 'seen') {
        t.accountantSeen = t.messages.length;
        return empty();
      }
      if (mine[3] === 'messages') return this.blocked ? error(403, 'THREAD_BLOCKED') : this.write(t, 'accountant', String(body?.body ?? ''), typeof body?.fileId === 'string' ? body.fileId : undefined);
    }
    return null;
  }
}
