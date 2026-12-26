import { randomUUID } from 'node:crypto';
import { BAKERY, STUDIO } from './clientBooksApi';

/**
 * MUT-982/983/984 (epic MUT-977): an in-memory stand-in for MUT-980/981's accountant message routes, mounted on
 * `ClientBooksApi` (`messages: new MessagesStub()`). It fills a message the way the server's `fill()` does for two
 * clients (Rana has every detail; Lina has no VAT due date), counts the cap, and keeps the sends, the client's list and
 * the mutes, so a spec asserts what the portal sent and what a person then reads. Nothing reaches a real server.
 */

type Answer = { status: number; contentType?: string; body: string };
const json = (body: unknown, status = 200): Answer => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null): Answer => json({ error: { code, message: code, details, requestId: 'qa' } }, status);
const empty = (): Answer => ({ status: 204, body: '' });

export const ACCOUNTANT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const VALUES: Record<string, Record<string, string | undefined>> = {
  [STUDIO]: { clientName: 'Rana', businessName: 'Studio', accountantName: 'Sami Khoury', officeName: 'Khoury CPA', vatPeriod: 'تشرين الثاني وكانون الأول', vatDueDate: '15 كانون الثاني' },
  [BAKERY]: { clientName: 'Lina', businessName: 'Bakery', accountantName: 'Sami Khoury', officeName: 'Khoury CPA', vatPeriod: 'تشرين الثاني وكانون الأول', vatDueDate: undefined },
};
const NAMES: Record<string, string> = { [STUDIO]: 'Studio', [BAKERY]: 'Bakery' };

const STARTERS = [
  { key: 'receipts', name: { ar: 'أرسل لي الإيصالات', en: 'Send me the receipts', he: 'שליחת קבלות' }, bodies: { ar: 'مرحبا {{clientName}}، أرسل لي فواتير فترة {{vatPeriod}} حتى {{vatDueDate}}.', en: 'Hi {{clientName}}, please send me the receipts for {{vatPeriod}} by {{vatDueDate}}.', he: 'שלום {{clientName}}, נא לשלוח לי את הקבלות של {{vatPeriod}} עד {{vatDueDate}}.' } },
  { key: 'holiday', name: { ar: 'تهنئة بالعيد', en: 'Happy holidays', he: 'ברכת חג' }, bodies: { ar: 'كل عام وأنتم بخير، من {{accountantName}}.', en: 'Happy holidays from {{accountantName}}.', he: 'חג שמח מ{{accountantName}}.' } },
];

export interface StubTemplate {
  id: string;
  name: string;
  version: number;
  bodies: Record<string, string>;
  copiedFromStarter: string | null;
  archived: boolean;
}
export interface StubSend {
  id: string;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED' | 'FAILED';
  bodies: Record<string, string>;
  filter: unknown;
  scheduledFor: string;
  recipientCount: number;
  createdAt: string;
  rows: { messageId: string; profileId: string; name: string; missing: string[]; deliveries: { channel: string; status: string; reason: string | null }[] }[];
}
export interface StubReceived {
  id: string;
  accountantUserId: string;
  accountantName: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface MessagesOptions {
  /** This month's cap and how much is used already (the Check step's «38 من 300»). */
  cap?: { limit: number | null; used: number };
  /** Messages the signed-in person has already received as a client. */
  received?: StubReceived[];
  /** Profile ids whose email delivery the stub marks FAILED (the retry flow). */
  failEmailFor?: string[];
}

const fill = (body: string, values: Record<string, string | undefined>) => {
  const missing: string[] = [];
  const text = body.replace(/\s?\{\{(\w+)\}\}/g, (whole, name: string) => {
    const value = values[name];
    if (value === undefined) {
      missing.push(name);
      return '';
    }
    return whole.startsWith(' ') ? ` ${value}` : value;
  });
  return { text: text.replace(/\s+([.,،])/g, '$1'), missing };
};

export class MessagesStub {
  templates: StubTemplate[] = [];
  sends: StubSend[] = [];
  /** MUT-1198: tests the accountant sent to themself; never a send, never counted. */
  tests: { profileId: string; text: string }[] = [];
  received: StubReceived[];
  muted = new Set<string>();
  officeName: string | null = 'Khoury CPA';
  private readonly cap: { limit: number | null; used: number };
  private readonly failEmailFor: string[];
  /** MUT-1405: set to an ISO instant to behave as a night send (push and email held until then). */
  holdUntil: string | null = null;
  private seen = new Set<string>();

  constructor(options: MessagesOptions = {}) {
    this.cap = options.cap ?? { limit: 300, used: 38 };
    this.received = options.received ?? [];
    this.failEmailFor = options.failEmailFor ?? [];
  }

  /** A person was sent a message: what the client then reads (MUT-984). */
  receive(body: string): StubReceived {
    const message = { id: randomUUID(), accountantUserId: ACCOUNTANT_ID, accountantName: 'Sami Khoury', body, createdAt: new Date().toISOString(), readAt: null };
    this.received.unshift(message);
    return message;
  }

  private template(t: StubTemplate) {
    const now = new Date().toISOString();
    return { id: t.id, name: t.name, currentVersion: t.version, version: t.version, bodies: t.bodies, copiedFromStarter: t.copiedFromStarter, createdAt: now, updatedAt: now };
  }

  private contentBodies(content: { templateId?: string; bodies?: Record<string, string> } | undefined): Record<string, string> {
    if (content?.templateId) return this.templates.find((t) => t.id === content.templateId)?.bodies ?? {};
    return content?.bodies ?? {};
  }

  private recipients(filter: { kind: string; profileIds?: string[] } | undefined, bodies: Record<string, string>, activeIds: string[]) {
    const ids = filter?.kind === 'pick' ? (filter.profileIds ?? []).filter((id) => activeIds.includes(id)) : activeIds;
    const text = Object.values(bodies)[0] ?? '';
    return ids.map((profileId) => {
      const { missing } = fill(text, VALUES[profileId] ?? {});
      return { profileId, name: NAMES[profileId] ?? 'Client', locale: 'ar', missing, channels: profileId === BAKERY ? ['app', 'email'] : ['app', 'push'], excluded: null };
    });
  }

  /** Answers a message route, or null when the path is not one of theirs. `activeIds` are the desk's readable client books. */
  answer(method: string, path: string, body: Record<string, unknown> | null, headers: Record<string, string>, activeIds: string[]): Answer | null {
    const key = `${method} ${path}`;
    if (key === 'GET /v1/clients/message-settings') return json({ officeName: this.officeName });
    if (key === 'GET /v1/clients/message-templates') return json({ items: this.templates.filter((t) => !t.archived).map((t) => this.template(t)) });
    if (key === 'GET /v1/clients/message-templates/starters') return json({ items: STARTERS });
    const copy = /^POST \/v1\/clients\/message-templates\/starters\/(\w+)\/copy$/.exec(key);
    if (copy) {
      const starter = STARTERS.find((s) => s.key === copy[1]);
      if (!starter) return error(404, 'NOT_FOUND');
      const made: StubTemplate = { id: randomUUID(), name: starter.name.ar, version: 1, bodies: { ...starter.bodies }, copiedFromStarter: starter.key, archived: false };
      this.templates.push(made);
      return json(this.template(made), 201);
    }
    if (key === 'POST /v1/clients/message-templates') {
      const made: StubTemplate = { id: randomUUID(), name: String(body?.name), version: 1, bodies: (body?.bodies as Record<string, string>) ?? {}, copiedFromStarter: null, archived: false };
      this.templates.push(made);
      return json(this.template(made), 201);
    }
    const one = /^(PATCH|POST) \/v1\/clients\/message-templates\/([\w-]+)(\/archive)?$/.exec(key);
    if (one) {
      const found = this.templates.find((t) => t.id === one[2]);
      if (!found) return error(404, 'NOT_FOUND');
      if (one[3]) {
        found.archived = true;
        return empty();
      }
      if (headers['if-match'] !== String(found.version)) return error(409, 'CONFLICT');
      found.name = String(body?.name ?? found.name);
      found.bodies = (body?.bodies as Record<string, string>) ?? found.bodies;
      found.version += 1;
      return json(this.template(found));
    }
    if (key === 'POST /v1/clients/messages/preview') {
      const bodies = this.contentBodies(body as never);
      const locale = String(body?.locale ?? 'ar');
      const { text, missing } = fill(bodies[locale] ?? Object.values(bodies)[0] ?? '', VALUES[String(body?.profileId)] ?? {});
      return json({ locale, text, missing });
    }
    if (key === 'POST /v1/clients/messages/test') {
      const bodies = this.contentBodies(body as never);
      const locale = String(body?.locale ?? 'ar');
      const { text, missing } = fill(bodies[locale] ?? Object.values(bodies)[0] ?? '', VALUES[String(body?.profileId)] ?? {});
      this.tests.push({ profileId: String(body?.profileId), text });
      return json({ messageId: randomUUID(), locale, missing, channels: ['app', 'email'] }, 201);
    }
    if (key === 'POST /v1/clients/messages/recipients') {
      const bodies = this.contentBodies(body?.message as never);
      const list = this.recipients(body?.filter as never, bodies, activeIds);
      const sending = list.filter((r) => r.excluded === null).length;
      return json({ count: list.length, recipients: list, cap: { used: this.cap.used, scheduledThisMonth: 0, limit: this.cap.limit, after: this.cap.used + sending }, holdUntil: this.holdUntil });
    }
    if (key === 'POST /v1/clients/messages') return this.send(body, headers, activeIds);
    return null;
  }

  /** GET /v1/clients/messages?state= (the query is not in the path). */
  list(state: string): Answer {
    const wanted = state === 'scheduled' ? ['SCHEDULED'] : ['SENT', 'SENDING', 'FAILED', 'CANCELLED'];
    return json({ items: this.sends.filter((s) => wanted.includes(s.status)).map((s) => this.sendBody(s)), nextAfter: null });
  }

  private sendBody(s: StubSend) {
    return { id: s.id, status: s.status, failedReason: null, templateId: null, templateVersion: null, bodies: s.bodies, filter: s.filter, scheduledFor: s.scheduledFor, whatsapp: false, recipientCount: s.recipientCount, createdAt: s.createdAt, sentAt: s.status === 'SENT' ? s.createdAt : null, cancelledAt: s.status === 'CANCELLED' ? s.createdAt : null, holdUntil: this.holdUntil };
  }

  private send(body: Record<string, unknown> | null, headers: Record<string, string>, activeIds: string[]): Answer {
    const key = headers['idempotency-key'];
    if (!key) return error(422, 'VALIDATION');
    const bodies = this.contentBodies(body?.message as never);
    const list = this.recipients(body?.filter as never, bodies, activeIds);
    const confirmed = ((body?.confirmedIds as string[]) ?? []).slice().sort().join(',');
    const now = list.map((r) => r.profileId).sort().join(',');
    if (confirmed !== now) return error(409, 'RECIPIENTS_CHANGED', { count: list.length });
    const leaveOut = new Set(list.filter((r) => r.missing.length > 0 && !((body?.sendAnyway as string[]) ?? []).includes(r.profileId)).map((r) => r.profileId));
    const going = list.filter((r) => !leaveOut.has(r.profileId));
    if (this.cap.limit !== null && this.cap.used + going.length > this.cap.limit) return error(409, 'PLAN_LIMIT', { limit: 'accountantMessages', used: this.cap.used, cap: this.cap.limit, nextPlan: null, canUpgrade: false });
    const scheduled = typeof body?.scheduledFor === 'string';
    const send: StubSend = {
      id: randomUUID(),
      status: scheduled ? 'SCHEDULED' : this.holdUntil ? 'SENDING' : 'SENT',
      bodies,
      filter: body?.filter,
      scheduledFor: scheduled ? String(body?.scheduledFor) : new Date().toISOString(),
      recipientCount: going.length,
      createdAt: new Date().toISOString(),
      rows: going.map((r) => {
        const failed = this.failEmailFor.includes(r.profileId);
        return {
          messageId: randomUUID(),
          profileId: r.profileId,
          name: r.name,
          missing: r.missing,
          deliveries: scheduled
            ? []
            : r.channels.map((channel) => {
                if (channel === 'email' && this.muted.has(ACCOUNTANT_ID)) return { channel, status: 'SKIPPED', reason: 'MUTED' };
                return { channel, status: channel === 'email' && failed ? 'FAILED' : 'SENT', reason: channel === 'email' && failed ? 'PROVIDER_ERROR' : null };
              }),
        };
      }),
    };
    this.sends.unshift(send);
    for (const r of going) this.receive(fill(Object.values(bodies)[0] ?? '', VALUES[r.profileId] ?? {}).text);
    if (!scheduled) this.cap.used += going.length;
    return json(this.sendBody(send), 201);
  }

  /** POST /v1/mail-preferences/accountant-messages (the email's link): reads the accountant, or sets the mute. */
  byLink(body: Record<string, unknown> | null): Answer {
    if (!body?.token) return error(404, 'NOT_FOUND');
    if (typeof body.muted === 'boolean') this.setMute(ACCOUNTANT_ID, body.muted);
    return json({ accountantName: 'Sami Khoury', muted: this.muted.has(ACCOUNTANT_ID) });
  }

  /** The routes with an id or a query that `answer` can't see by key alone. */
  more(method: string, path: string, state: string | null): Answer | null {
    if (method === 'GET' && path === '/v1/clients/messages') return this.list(state ?? 'sent');
    const detail = /^\/v1\/clients\/messages\/([\w-]+)(\/cancel|\/messages\/([\w-]+)\/retry)?$/.exec(path);
    if (detail) {
      const send = this.sends.find((s) => s.id === detail[1]);
      if (!send) return error(404, 'NOT_FOUND');
      if (method === 'GET' && !detail[2]) {
        return json({ ...this.sendBody(send), rows: send.rows.map((r) => ({ ...r, locale: 'ar', read: false, retryable: r.deliveries.some((d) => d.status === 'FAILED') })) });
      }
      if (method === 'POST' && detail[2] === '/cancel') {
        if (send.status !== 'SCHEDULED') return error(409, 'CONFLICT');
        send.status = 'CANCELLED';
        return json(this.sendBody(send));
      }
      if (method === 'POST' && detail[3]) {
        const row = send.rows.find((r) => r.messageId === detail[3]);
        for (const d of row?.deliveries ?? []) if (d.status === 'FAILED') Object.assign(d, { status: 'SENT', reason: null });
        return empty();
      }
    }
    // The client's side (MUT-984)
    if (method === 'GET' && path === '/v1/me/accountant-messages') return json({ items: this.received.map((m) => ({ id: m.id, accountantName: m.accountantName, body: m.body, createdAt: m.createdAt, readAt: m.readAt })), nextCursor: null, unread: this.received.filter((m) => !m.readAt).length });
    const mine = /^\/v1\/me\/accountant-messages\/([\w-]+)(\/read)?$/.exec(path);
    if (mine) {
      const message = this.received.find((m) => m.id === mine[1]);
      if (!message) return error(404, 'NOT_FOUND');
      if (method === 'POST' && mine[2]) {
        message.readAt ??= new Date().toISOString();
        this.seen.add(message.id);
        return empty();
      }
      if (method === 'GET') return json({ id: message.id, accountantName: message.accountantName, body: message.body, createdAt: message.createdAt, readAt: message.readAt });
    }
    if (method === 'GET' && path === '/v1/me/accountant-message-mutes') return json({ items: [{ accountantUserId: ACCOUNTANT_ID, accountantName: 'Sami Khoury', muted: this.muted.has(ACCOUNTANT_ID) }] });
    const mute = /^\/v1\/me\/accountant-message-mutes\/([\w-]+)$/.exec(path);
    if (method === 'PUT' && mute) {
      return json({ accountantUserId: mute[1], accountantName: 'Sami Khoury', muted: this.setMute(mute[1], Boolean(this.lastMuted)) });
    }
    return null;
  }

  private lastMuted = false;
  private setMute(id: string, muted: boolean): boolean {
    if (muted) this.muted.add(id);
    else this.muted.delete(id);
    return muted;
  }
  /** PUT body, handed over by the caller before `more`. */
  noteMute(muted: boolean) {
    this.lastMuted = muted;
  }
}
