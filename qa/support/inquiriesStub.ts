import { randomUUID } from 'node:crypto';
import { ConversationsStub, type StubConversation } from './conversationsStub';

/**
 * MUT-1564 / MUT-2439: questions about one record over the conversations stub (`conversations: new InquiriesStub()`,
 * `features: ['accountant_threads', 'document_inquiries']`). One open question per record; the state comes from who wrote
 * last, or the close, as on the server (its own rules are server tests).
 */
interface StubQuestion {
  thread: StubConversation;
  subjectType: string;
  subjectId: string;
  reasons: string[];
  closedAt: string | null;
  askedWith: Map<string, { reasons?: string[]; answerCode?: string; filedAsReceipt?: boolean }>;
}
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const refused = (status: number, code: string) => json({ error: { code, message: code, details: null, requestId: 'qa' } }, status);

export class InquiriesStub extends ConversationsStub {
  readonly questions: StubQuestion[] = [];

  ask(profileId: string, subjectType: string, subjectId: string, reasons: string[], text: string): StubQuestion {
    const open = this.questions.find((q) => q.subjectId === subjectId && !q.closedAt);
    const question = open ?? { thread: this.seed(profileId, []), subjectType, subjectId, reasons: [], closedAt: null, askedWith: new Map() };
    if (!open) {
      this.questions.push(question);
      this.threads = this.threads.filter((t) => t !== question.thread);
    }
    const id = randomUUID();
    question.thread.messages.push({ id, from: 'accountant', authorName: 'Sami Khoury', body: text, createdAt: new Date().toISOString() });
    question.askedWith.set(id, { reasons });
    question.reasons = [...new Set([...question.reasons, ...reasons])];
    return question;
  }

  private view(q: StubQuestion, side: 'client' | 'accountant') {
    const last = q.thread.messages.at(-1);
    const seen = side === 'client' ? q.thread.clientSeen : q.thread.accountantSeen;
    return {
      id: q.thread.id, kind: 'document_inquiry', profileId: q.thread.profileId, accountantUserId: q.thread.accountantUserId, accountantName: q.thread.accountantName, state: 'open', lastMessageAt: last!.createdAt,
      unread: q.thread.messages.slice(seen).some((m) => m.from !== side),
      inquiry: { state: q.closedAt ? 'closed' : last!.from === 'client' ? 'answered' : 'open', reasons: q.reasons, createdAt: q.thread.messages[0]!.createdAt, closedAt: q.closedAt, subject: { type: q.subjectType, id: q.subjectId, exists: true, kind: 'expense', date: '2026-12-12', party: 'Delek', number: null } },
      messages: q.thread.messages.map((m) => ({ ...m, file: m.file ?? null, mine: m.from === side, ...q.askedWith.get(m.id) })),
    };
  }

  override answer(method: string, path: string, url: URL, body: Record<string, unknown> | null) {
    const of = (side: 'client' | 'accountant') => json({ inquiries: this.questions.filter((q) => q.subjectId === url.searchParams.get('subjectId')).reverse().map((q) => this.view(q, side)) });
    if (method === 'GET' && path === '/v1/inquiries') return of('client');
    const book = /^\/v1\/clients\/([\w-]+)\/inquiries(?:\/([\w-]+)\/close)?$/.exec(path);
    if (book && method === 'GET') return of('accountant');
    if (book?.[2]) {
      const q = this.questions.find((x) => x.thread.id === book[2]);
      if (!q || q.closedAt) return refused(q ? 409 : 404, q ? 'INQUIRY_CLOSED' : 'NOT_FOUND');
      q.closedAt = new Date().toISOString();
      return json(this.view(q, 'accountant'));
    }
    if (book) {
      const before = this.questions.length;
      const q = this.ask(book[1]!, String(body?.subjectType), String(body?.subjectId), (body?.reasons as string[]) ?? [], String(body?.text ?? ''));
      const thread = this.view(q, 'accountant');
      return json({ message: thread.messages.at(-1), deferredUntil: this.holdUntil, thread }, this.questions.length > before ? 201 : 200);
    }
    const one = /^\/v1\/(?:threads|clients\/[\w-]+\/threads)\/([\w-]+)(\/messages|\/seen)?$/.exec(path);
    const q = one ? this.questions.find((x) => x.thread.id === one[1]) : undefined;
    if (q) {
      const side = path.startsWith('/v1/clients/') ? 'accountant' : 'client';
      if (method === 'GET') return json(this.view(q, side));
      if (one![2] === '/seen') {
        q.thread[side === 'client' ? 'clientSeen' : 'accountantSeen'] = q.thread.messages.length;
        return { status: 204, body: '' };
      }
      if (q.closedAt) return refused(409, 'INQUIRY_CLOSED');
      const id = randomUUID();
      q.thread.messages.push({ id, from: side, authorName: side === 'accountant' ? 'Sami Khoury' : null, body: String(body?.body ?? ''), createdAt: new Date().toISOString() });
      if (body?.answerCode) q.askedWith.set(id, { answerCode: String(body.answerCode) });
      return json({ message: this.view(q, side).messages.at(-1), deferredUntil: this.holdUntil }, 201);
    }
    return super.answer(method, path, url, body);
  }
}
