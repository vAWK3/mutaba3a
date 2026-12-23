import type { GuidePerson, ProductNewsIssueRecord, ProductNewsRepository, UserRecord } from './ports.js';

const copy = (issue: ProductNewsIssueRecord): ProductNewsIssueRecord => ({
  ...issue,
  subject: { ...issue.subject },
  body: { ...issue.body },
  features: [...issue.features],
  approvedAt: issue.approvedAt ? new Date(issue.approvedAt) : null,
  sentAt: issue.sentAt ? new Date(issue.sentAt) : null,
  createdAt: new Date(issue.createdAt),
  updatedAt: new Date(issue.updatedAt),
});

/**
 * MUT-1233: the product-news issues in memory, one definition with the Postgres one. `people` is the store's accounts;
 * `accountantIds` is who counts as an accountant (the monthly mail is for owners; accountants have their own news).
 */
export class MemoryProductNews implements ProductNewsRepository {
  readonly #issues = new Map<string, ProductNewsIssueRecord>();
  #seq = 0;
  readonly #people: () => Iterable<UserRecord>;
  readonly #accountantIds: () => ReadonlySet<string>;
  readonly #marketingOn: (person: UserRecord) => boolean;
  readonly #hasSession: (userId: string) => boolean;

  /** MUT-2318 (ADR-724): `marketingOn` is the person's marketing_email (a yes on file that may be mailed, MUT-2375); no answer is off. */
  constructor(people: () => Iterable<UserRecord>, accountantIds: () => ReadonlySet<string>, marketingOn: (person: UserRecord) => boolean, hasSession: (userId: string) => boolean) {
    this.#people = people;
    this.#accountantIds = accountantIds;
    this.#marketingOn = marketingOn;
    this.#hasSession = hasSession;
  }

  list: ProductNewsRepository['list'] = async () => [...this.#issues.values()].sort((a, b) => b.month.localeCompare(a.month)).map(copy);

  get: ProductNewsRepository['get'] = async (month) => {
    const issue = this.#issues.get(month);
    return issue ? copy(issue) : null;
  };

  saveDraft: ProductNewsRepository['saveDraft'] = async ({ month, subject, body, features, at }) => {
    const existing = this.#issues.get(month);
    if (existing?.status === 'SENT') return { issue: copy(existing), saved: false };
    const issue: ProductNewsIssueRecord = {
      id: existing?.id ?? `00000000-0000-4000-8000-${String(++this.#seq).padStart(12, '0')}`,
      month,
      status: 'DRAFT',
      subject: { ...subject },
      body: { ...body },
      features: [...features],
      approvedBy: null,
      approvedAt: null,
      sentAt: null,
      recipients: null,
      createdAt: existing?.createdAt ?? at,
      updatedAt: at,
    };
    this.#issues.set(month, issue);
    return { issue: copy(issue), saved: true };
  };

  approve: ProductNewsRepository['approve'] = async (month, by, at) => {
    const existing = this.#issues.get(month);
    if (!existing) return null;
    if (existing.status !== 'DRAFT') return { issue: copy(existing), changed: false };
    const issue = { ...existing, status: 'APPROVED' as const, approvedBy: by, approvedAt: at, updatedAt: at };
    this.#issues.set(month, issue);
    return { issue: copy(issue), changed: true };
  };

  markSent: ProductNewsRepository['markSent'] = async (month, at, recipients) => {
    const existing = this.#issues.get(month);
    if (!existing) return null;
    if (existing.status !== 'APPROVED') return { issue: copy(existing), changed: false };
    const issue = { ...existing, status: 'SENT' as const, sentAt: at, recipients, updatedAt: at };
    this.#issues.set(month, issue);
    return { issue: copy(issue), changed: true };
  };

  sentSince: ProductNewsRepository['sentSince'] = async (since) =>
    [...this.#issues.values()]
      .filter((i) => i.status === 'SENT' && i.sentAt !== null && i.sentAt.getTime() > since.getTime())
      .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())
      .map(copy);

  recipientsPage: ProductNewsRepository['recipientsPage'] = async ({ after, limit }) => {
    const accountants = this.#accountantIds();
    return [...this.#people()]
      .filter((p) => p.status === 'ACTIVE' && !p.closure && !accountants.has(p.id) && (after === null || p.id > after))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((p) => ({ userId: p.id, email: p.email, locale: p.locale, optedOut: !this.#marketingOn(p) }));
  };

  guidePeople: ProductNewsRepository['guidePeople'] = async ({ after, limit }) => {
    const accountants = this.#accountantIds();
    return [...this.#people()]
      .filter((p) => p.status === 'ACTIVE' && (after === null || p.id > after))
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((p) => this.#guidePerson(p, accountants));
  };

  guidePersonOf: ProductNewsRepository['guidePersonOf'] = async (userId) => {
    const person = [...this.#people()].find((p) => p.id === userId && p.status === 'ACTIVE');
    return person ? this.#guidePerson(person, this.#accountantIds()) : null;
  };

  #guidePerson(p: UserRecord, accountants: ReadonlySet<string>): GuidePerson {
    return {
      userId: p.id,
      email: p.email,
      locale: p.locale,
      createdAt: p.createdAt,
      signedIn: p.lastSignInAt !== null || this.#hasSession(p.id),
      closing: Boolean(p.closure),
      accountant: accountants.has(p.id),
      marketing: this.#marketingOn(p),
      optedOut: p.mailPrefs?.weeklyGuide === 'OFF',
    };
  }
}
