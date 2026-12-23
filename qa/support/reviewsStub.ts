import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Read, not imported: Playwright's loader refuses a JSON import (config/hosts.ts has one), and one refused file stops every portal spec.
const SITE = `https://${JSON.parse(readFileSync(new URL('../../config/hosts.json', import.meta.url), 'utf8')).production.domain}`;

/**
 * MUT-2270 / MUT-2271 (epic MUT-2250, ADR-661): an in-memory stand-in for the review desk's routes, mounted on
 * `ClientBooksApi` (`reviews: new ReviewsStub()`). The signed-in person is the reviewer; the operator's actions (new
 * version, meeting answer, close) are methods a spec calls, or the operator routes when the console is under test.
 * Status is derived the way the server derives it; a decision on a version that is not the latest sent one answers 409.
 */
type Answer = { status: number; contentType?: string; body: string };
type Text = Partial<Record<'he' | 'ar' | 'en', string>>;
const json = (body: unknown, status = 200): Answer => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string): Answer => json({ error: { code, message: code, details: { reason: code }, requestId: 'qa' } }, status);
const empty = (): Answer => ({ status: 204, body: '' });
const HASH = (n: number) => String(n).repeat(64).slice(0, 64);

export interface StubVersion {
  id: string;
  n: number;
  body: Text;
  whatChanged: Text | null;
  files: never[];
  contentHash: string;
  sentAt: string | null;
}
export interface StubDecision {
  id: string;
  versionId: string;
  outcome: 'answered' | 'approved' | 'changes_asked' | 'confirmed' | 'corrected';
  source: 'reviewer' | 'meeting';
  optionKey: string | null;
  text: string | null;
  saidOn: string | null;
  at: string;
  withdrawn: boolean;
}
export interface StubItem {
  id: string;
  kind: 'question' | 'content';
  contentKind: 'help_page' | 'post' | 'calculator' | null;
  title: Text;
  contextUrl: string | null;
  options: Array<{ key: string; label: Text }>;
  ticketKey: string | null;
  versions: StubVersion[];
  decisions: StubDecision[];
  notes: Array<{ id: string; from: 'reviewer' | 'operator'; authorName: string | null; body: string; at: string }>;
  closedAt: string | null;
  updatedAt: string;
}

export const REVIEWER_ID = '7a1d5c3e-2b4f-4e6a-9c8d-0f1e2d3c4b5a';
const NAMES = { he: 'סמיר ח׳ורי', ar: 'سمير خوري', en: 'Samer Khoury' };

let clock = Date.parse('2026-12-22T06:00:00.000Z');
const now = () => new Date((clock += 60_000)).toISOString();

function version(n: number, body: Text, whatChanged: Text | null = null): StubVersion {
  return { id: randomUUID(), n, body, whatChanged, files: [], contentHash: HASH(n), sentAt: now() };
}

export function stubQuestion(title: Text, body: Text, options: StubItem['options'] = []): StubItem {
  return { id: randomUUID(), kind: 'question', contentKind: null, title, contextUrl: null, options, ticketKey: 'MUT-2247', versions: [version(1, body)], decisions: [], notes: [], closedAt: null, updatedAt: now() };
}
export function stubPage(title: Text, body: Text, contextUrl: string): StubItem {
  return { id: randomUUID(), kind: 'content', contentKind: 'help_page', title, contextUrl, options: [], ticketKey: 'MUT-2247', versions: [version(1, body)], decisions: [], notes: [], closedAt: null, updatedAt: now() };
}

/** The two items the scenarios start from: MUT-2247's deposit question and the allocation-number help page. */
export function reviewFixtures(): { deposit: StubItem; allocation: StubItem; cheque: StubItem } {
  return {
    deposit: stubQuestion({ he: 'פיקדון שמוחזר', ar: 'عربون يُستردّ', en: 'Refundable deposit' }, { he: 'מתי פיקדון הופך להכנסה?', ar: 'متى يصبح العربون دخلًا؟', en: 'When does a deposit become income?' }, [
      { key: 'when_applied', label: { he: 'כשהוא מקוזז', ar: 'عند خصمه', en: 'Income when applied' } },
      { key: 'when_received', label: { he: 'ביום שהתקבל', ar: 'يوم استلامه', en: 'Income when received' } },
    ]),
    allocation: stubPage({ he: 'מספר הקצאה', ar: 'رقم التخصيص', en: 'Allocation number' }, { he: 'גרסה 1', ar: 'النسخة 1', en: 'Version one of the page.' }, `${SITE}/en/help/allocation-number`),
    cheque: stubQuestion({ he: 'שיק שחזר', ar: 'شيك مرتجع', en: 'Returned cheque' }, { he: 'האם ההכנסה מתבטלת?', ar: 'هل يُلغى الدخل؟', en: 'Does the income reverse?' }),
  };
}

export class ReviewsStub {
  readonly items: StubItem[];
  consentedAt: string | null;
  names: Text;
  titles: Text = {};

  constructor(items: StubItem[], opts: { consented?: boolean } = {}) {
    this.items = items;
    this.consentedAt = opts.consented ? '2026-12-20T08:00:00.000Z' : null;
    this.names = opts.consented ? NAMES : {};
  }

  private live(item: StubItem) {
    return item.decisions.filter((d) => !d.withdrawn);
  }
  private latest(item: StubItem) {
    return item.versions.filter((v) => v.sentAt).at(-1)!;
  }
  statusOf(item: StubItem): 'open' | 'to_confirm' | 'answered' | 'approved' | 'changes_asked' | 'closed' {
    if (item.closedAt) return 'closed';
    const v = this.latest(item);
    const on = this.live(item).filter((d) => d.versionId === v.id);
    const last = on.at(-1);
    if (!last) return 'open';
    if (last.source === 'meeting') return 'to_confirm';
    if (last.outcome === 'approved') return 'approved';
    if (last.outcome === 'changes_asked') return 'changes_asked';
    return 'answered';
  }
  openCount() {
    return this.items.filter((i) => ['open', 'to_confirm'].includes(this.statusOf(i))).length;
  }

  private summary(i: StubItem) {
    return { id: i.id, kind: i.kind, contentKind: i.contentKind, title: i.title, status: this.statusOf(i), versionN: this.latest(i).n, waitingSince: i.updatedAt };
  }
  detail(i: StubItem, operator = false) {
    const reviewer = this.consentedAt ? { names: this.names, titles: this.titles } : null;
    return {
      ...this.summary(i),
      contextUrl: i.contextUrl,
      options: i.options,
      versions: i.versions.filter((v) => operator || v.sentAt),
      decisions: i.decisions.map((d) => ({ ...d, versionN: i.versions.find((v) => v.id === d.versionId)!.n, reviewer: d.source === 'reviewer' && d.outcome === 'approved' ? reviewer : null })),
      notes: i.notes.map((n) => ({ ...n, mine: operator ? n.from === 'operator' : n.from === 'reviewer' })),
      ...(operator ? { ticketKey: i.ticketKey, reviewerUserId: REVIEWER_ID, createdVia: 'operator', closedAt: i.closedAt } : {}),
    };
  }

  // The operator's side, for specs that stand in for the console.
  recordMeetingAnswer(item: StubItem, text: string, saidOn = '2026-12-21') {
    item.decisions.push({ id: randomUUID(), versionId: this.latest(item).id, outcome: 'answered', source: 'meeting', optionKey: null, text, saidOn, at: now(), withdrawn: false });
    item.updatedAt = now();
  }
  newVersion(item: StubItem, body: Text, whatChanged: Text) {
    item.versions.push(version(this.latest(item).n + 1, body, whatChanged));
    item.updatedAt = now();
  }

  answer(method: string, path: string, url: URL, body: Record<string, unknown> | null): Answer | null {
    if (method === 'GET' && path === '/v1/reviews') {
      const done = url.searchParams.get('status') === 'done';
      const open = (i: StubItem) => ['open', 'to_confirm'].includes(this.statusOf(i));
      return json({ items: this.items.filter((i) => (done ? !open(i) : open(i))).map((i) => this.summary(i)), nextCursor: null });
    }
    if (path === '/v1/reviews/me/profile') {
      if (method === 'GET') return json({ names: this.names, titles: this.titles, consentedAt: this.consentedAt });
      if (method === 'PUT') {
        this.names = (body?.names as Text) ?? {};
        this.titles = (body?.titles as Text | null) ?? {};
        this.consentedAt = now();
        return json({ names: this.names, titles: this.titles, consentedAt: this.consentedAt });
      }
    }
    const m = /^\/v1\/reviews\/([\w-]+)(?:\/(decisions|seen|notes)(?:\/([\w-]+))?)?$/.exec(path);
    if (!m) return this.operator(method, path, url, body);
    const item = this.items.find((i) => i.id === m[1]);
    if (!item) return error(404, 'NOT_FOUND');
    if (!m[2] && method === 'GET') return json(this.detail(item));
    if (m[2] === 'seen') return empty();
    if (m[2] === 'notes' && method === 'POST') {
      const note = { id: randomUUID(), from: 'reviewer' as const, authorName: NAMES.en, body: String(body?.body ?? ''), at: now() };
      item.notes.push(note);
      return json({ ...note, mine: true }, 201);
    }
    if (m[2] === 'decisions' && method === 'POST') {
      if (item.closedAt) return error(409, 'REVIEW_CLOSED');
      if (body?.versionId !== this.latest(item).id) return error(409, 'REVIEW_VERSION_STALE');
      const outcome = body?.outcome as StubDecision['outcome'];
      if (outcome === 'approved' && !this.consentedAt) return error(409, 'REVIEWER_NAME_REQUIRED');
      const meeting = this.live(item).filter((d) => d.source === 'meeting' && d.versionId === body.versionId).at(-1);
      item.decisions.push({ id: randomUUID(), versionId: String(body.versionId), outcome, source: 'reviewer', optionKey: (body?.optionKey as string) ?? null, text: (body?.text as string) ?? (outcome === 'confirmed' ? (meeting?.text ?? null) : null), saidOn: null, at: now(), withdrawn: false });
      item.updatedAt = now();
      return json(this.detail(item), 201);
    }
    if (m[2] === 'decisions' && method === 'DELETE' && m[3]) {
      const d = item.decisions.find((x) => x.id === m[3]);
      if (!d) return error(404, 'NOT_FOUND');
      d.withdrawn = true;
      return json(this.detail(item));
    }
    return null;
  }

  /** MUT-2271: the operator console's routes. */
  operator(method: string, path: string, url: URL, body: Record<string, unknown> | null): Answer | null {
    if (path === '/v1/operator/reviews' && method === 'GET') {
      const status = url.searchParams.get('status');
      return json({ items: this.items.filter((i) => !status || this.statusOf(i) === status).map((i) => ({ ...this.summary(i), ticketKey: i.ticketKey, reviewerUserId: REVIEWER_ID })), nextCursor: null, stepUpUntil: null });
    }
    if (path === '/v1/operator/reviews' && method === 'POST') {
      const kind = body?.kind === 'content' ? 'content' : 'question';
      const item: StubItem = {
        id: randomUUID(),
        kind,
        contentKind: kind === 'content' ? ((body?.contentKind as StubItem['contentKind']) ?? 'help_page') : null,
        title: body?.title as Text,
        contextUrl: (body?.contextUrl as string) ?? null,
        options: (body?.options as StubItem['options']) ?? [],
        ticketKey: (body?.ticketKey as string) ?? null,
        versions: [version(1, body?.body as Text)],
        decisions: [],
        notes: [],
        closedAt: null,
        updatedAt: now(),
      };
      this.items.push(item);
      return json(this.detail(item, true), 201);
    }
    if (path === '/v1/operator/reviewers' && method === 'GET') {
      return json({ reviewers: [{ userId: REVIEWER_ID, name: NAMES.en, email: 'samer@khoury-cpa.com', reviewerAt: '2026-12-18T10:00:00.000Z', profile: this.consentedAt ? { names: this.names, titles: this.titles, consentedAt: this.consentedAt } : null, open: this.openCount() }], stepUpUntil: '2099-01-01T00:00:00.000Z' });
    }
    const m = /^\/v1\/operator\/reviews\/([\w-]+)(?:\/(versions|meeting-answer|close|notes|send))?$/.exec(path);
    if (!m) return null;
    const item = this.items.find((i) => i.id === m[1]);
    if (!item) return error(404, 'NOT_FOUND');
    if (!m[2] && method === 'GET') return json(this.detail(item, true));
    if (item.closedAt && m[2] !== 'notes') return error(409, 'REVIEW_CLOSED');
    if (m[2] === 'versions') this.newVersion(item, body?.body as Text, body?.whatChanged as Text);
    if (m[2] === 'meeting-answer') {
      item.decisions.push({ id: randomUUID(), versionId: String(body?.versionId), outcome: 'answered', source: 'meeting', optionKey: (body?.optionKey as string) ?? null, text: (body?.text as string) ?? null, saidOn: String(body?.saidOn), at: now(), withdrawn: false });
      item.updatedAt = now();
    }
    if (m[2] === 'close') item.closedAt = now();
    if (m[2] === 'notes') item.notes.push({ id: randomUUID(), from: 'operator', authorName: 'MTB3A', body: String(body?.body ?? ''), at: now() });
    return json(this.detail(item, true), m[2] === 'close' ? 200 : 201);
  }
}
