import { randomUUID } from 'node:crypto';

/**
 * MUT-2002 (MUT-1425 R2, ADR-567): an in-memory stand-in for MUT-2001's accountant-request routes, mounted on
 * `ClientBooksApi` (`requests: new RequestsStub()` and `features: ['accountant_requests']`). The signed-in person is both
 * the accountant (the Invites list, the send) and the client (requests addressed to them, the accept). The server's own
 * rules (limits, cool-off, notices) are server tests; a send answers `limitAfter` sends with 429.
 */
type Answer = { status: number; contentType?: string; body: string };
const json = (body: unknown, status = 200): Answer => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null): Answer => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export interface StubInviteRow {
  id: string;
  direction: 'outgoing' | 'incoming';
  name: string;
  email: string;
  profileNames: string[];
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  createdAt: string;
  expiresAt: string;
  respondedAt: string | null;
}
export interface StubReceived {
  id: string;
  accountant: { name: string; email: string };
  note: string | null;
  createdAt: string;
  expiresAt: string;
}

const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

/** A row as the Invites list sends it; `daysAgo` is when it went out. */
export const inviteRow = (over: Partial<StubInviteRow> & Pick<StubInviteRow, 'name' | 'email'>, daysAgo = 1): StubInviteRow => ({
  id: randomUUID(), direction: 'outgoing', profileNames: [], status: 'pending', createdAt: iso(-daysAgo), expiresAt: iso(14 - daysAgo), respondedAt: null, ...over,
});

export class RequestsStub {
  invites: StubInviteRow[];
  received: StubReceived[];
  /** The posts the stub answered, by kind, for a spec to read. */
  sent: { email: string; note: string | null }[] = [];
  accepted: { id: string; profileIds: string[] }[] = [];
  declined: string[] = [];
  /** A send after this many answers 429 with a two-hour wait (0 = never). */
  limitAfter = 0;

  constructor(seed: { invites?: StubInviteRow[]; received?: StubReceived[] } = {}) {
    this.invites = seed.invites ?? [];
    this.received = seed.received ?? [];
  }

  answer(method: string, path: string, body: Record<string, unknown> | null): Answer | null {
    if (method === 'GET' && path === '/v1/clients/requests') return json({ items: this.invites, nextCursor: null });
    if (method === 'POST' && path === '/v1/clients/requests') {
      if (this.limitAfter > 0 && this.sent.length >= this.limitAfter) return error(429, 'RATE_LIMITED', { retryAfterSeconds: 7200 });
      const email = String(body?.email ?? '');
      const row = inviteRow({ name: email, email });
      this.sent.push({ email, note: typeof body?.note === 'string' ? body.note : null });
      this.invites.unshift(row);
      return json({ id: row.id, status: 'pending' }, 202);
    }
    const mine = /^\/v1\/clients\/requests\/([\w-]+)\/(cancel|resend)$/.exec(path);
    if (method === 'POST' && mine) {
      const row = this.invites.find((r) => r.id === mine[1] && r.direction === 'outgoing');
      if (!row) return error(404, 'NOT_FOUND');
      if (mine[2] === 'cancel') row.status = 'cancelled';
      else Object.assign(row, { status: 'pending', createdAt: iso(0), expiresAt: iso(14) });
      return json(row);
    }
    const owner = /^\/v1\/clients\/invites\/([\w-]+)\/(accept|decline)$/.exec(path);
    if (method === 'POST' && owner) {
      const row = this.invites.find((r) => r.id === owner[1] && r.direction === 'incoming' && r.status === 'pending');
      if (!row) return error(404, 'NOT_FOUND');
      row.status = owner[2] === 'accept' ? 'accepted' : 'declined';
      row.respondedAt = iso(0);
      return owner[2] === 'accept' ? json({ profileId: randomUUID(), name: row.profileNames[0] ?? row.name }) : { status: 204, body: '' };
    }
    if (method === 'GET' && path === '/v1/me/accountant-requests') return json({ items: this.received });
    const theirs = /^\/v1\/me\/accountant-requests\/([\w-]+)\/(accept|decline)$/.exec(path);
    if (method === 'POST' && theirs) {
      const index = this.received.findIndex((r) => r.id === theirs[1]);
      if (index < 0) return error(404, 'NOT_FOUND');
      this.received.splice(index, 1);
      if (theirs[2] === 'decline') {
        this.declined.push(theirs[1]!);
        return { status: 204, body: '' };
      }
      const profileIds = (body?.profileIds as string[] | undefined) ?? [];
      this.accepted.push({ id: theirs[1]!, profileIds });
      return json({ granted: profileIds.map((profileId) => ({ profileId })), skipped: [] });
    }
    if (method === 'GET' && /^\/v1\/profiles\/[\w-]+\/accountants$/.test(path)) return json({ items: [], limit: 3 });
    return null;
  }
}
