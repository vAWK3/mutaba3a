import { randomUUID } from 'node:crypto';
import type { AuditEventInput, PartnerLinkRecord, PartnerRepository, PartnerTermsRecord, PartnerTermsStatusRecord, ReferralCounts, ReferralDraft, ReferralRecord } from './ports.js';
import { REFERRAL_STATUSES } from './ports.js';
import { ForeignKeyViolation, UniqueViolation } from './memory.js';

/**
 * MUT-580 (ADR-374): partner links and referrals in memory, one definition with the Postgres one (the shared contract
 * tests). The memory store owns the people; it hands in the two things this needs from them.
 */
export class MemoryPartners implements PartnerRepository {
  readonly #personExists: (userId: string) => boolean;
  readonly #audit: (events: AuditEventInput[], at: Date) => void;
  readonly #reportFacts: PartnerRepository['reportFacts'];
  readonly #links = new Map<string, PartnerLinkRecord>();
  readonly #referrals = new Map<string, ReferralRecord>();
  readonly #terms = new Map<string, PartnerTermsRecord>();
  /** MUT-1065: every status change, oldest first. */
  readonly #termsStatus: PartnerTermsStatusRecord[] = [];

  /** `reportFacts` (MUT-581) needs the store's people, billing and memberships: the store hands it in. */
  constructor(personExists: (userId: string) => boolean, audit: (events: AuditEventInput[], at: Date) => void, reportFacts: PartnerRepository['reportFacts']) {
    this.#personExists = personExists;
    this.#audit = audit;
    this.#reportFacts = reportFacts;
  }

  reportFacts: PartnerRepository['reportFacts'] = (range) => this.#reportFacts(range);

  /** Every referral (the memory report's read). */
  allReferrals(): ReferralRecord[] {
    return [...this.#referrals.values()].map((r) => ({ ...r }));
  }

  #activeOf(partnerUserId: string): PartnerLinkRecord | undefined {
    return [...this.#links.values()].find((l) => l.partnerUserId === partnerUserId && l.rotatedAt === null);
  }

  #insertLink(partnerUserId: string, code: string, at: Date): PartnerLinkRecord {
    if (!this.#personExists(partnerUserId)) throw new ForeignKeyViolation('partner_links.partnerUserId');
    if ([...this.#links.values()].some((l) => l.code === code)) throw new UniqueViolation('partner_links_code_key');
    const link: PartnerLinkRecord = { id: randomUUID(), partnerUserId, code, createdAt: at, rotatedAt: null };
    this.#links.set(link.id, link);
    return link;
  }

  activeLink: PartnerRepository['activeLink'] = async ({ partnerUserId, code, at }) => ({ ...(this.#activeOf(partnerUserId) ?? this.#insertLink(partnerUserId, code, at)) });

  activeLinkOf: PartnerRepository['activeLinkOf'] = async (partnerUserId) => {
    const link = this.#activeOf(partnerUserId);
    return link ? { ...link } : null;
  };

  findActiveByCode: PartnerRepository['findActiveByCode'] = async (code) => {
    const link = [...this.#links.values()].find((l) => l.code === code && l.rotatedAt === null);
    return link ? { ...link } : null;
  };

  getLink: PartnerRepository['getLink'] = async (id) => {
    const link = this.#links.get(id);
    return link ? { ...link } : null;
  };

  rotate: PartnerRepository['rotate'] = async ({ partnerUserId, code, at, audit }) => {
    if ([...this.#links.values()].some((l) => l.code === code)) throw new UniqueViolation('partner_links_code_key');
    const active = this.#activeOf(partnerUserId);
    const link = this.#insertLink(partnerUserId, code, at);
    if (active) active.rotatedAt = at;
    this.#audit(audit, at);
    return { link: { ...link }, retired: active ? { ...active } : null };
  };

  referralOf: PartnerRepository['referralOf'] = async (referredUserId) => {
    const row = this.#referrals.get(referredUserId);
    return row ? { ...row } : null;
  };

  #rowOf(referredUserId: string, draft: ReferralDraft, at: Date, id: string = randomUUID(), createdAt: Date = at): ReferralRecord {
    return {
      id,
      referredUserId,
      partnerUserId: draft.partnerUserId,
      partnerKey: draft.partnerKey,
      partnerLinkId: draft.partnerLinkId,
      source: draft.source,
      status: draft.status,
      voidReason: draft.voidReason,
      createdAt,
      updatedAt: at,
      expiresAt: draft.expiresAt,
      paidAt: draft.paidAt ?? null,
    };
  }

  /** Synchronous, for the memory store's account-creating writes (their stand-in for "the same transaction"). */
  recordNow(referredUserId: string, draft: ReferralDraft, at: Date): { created: boolean; referral: ReferralRecord } {
    const existing = this.#referrals.get(referredUserId);
    if (existing) return { created: false, referral: { ...existing } };
    const row = this.#rowOf(referredUserId, draft, at);
    this.#referrals.set(referredUserId, row);
    return { created: true, referral: { ...row } };
  }

  record: PartnerRepository['record'] = async ({ referredUserId, at, ...draft }) => {
    if (!this.#personExists(referredUserId)) throw new ForeignKeyViolation('referrals.referredUserId');
    if (!this.#personExists(draft.partnerUserId)) throw new ForeignKeyViolation('referrals.partnerUserId');
    return this.recordNow(referredUserId, draft, at);
  };

  override: PartnerRepository['override'] = async ({ referredUserId, draft, at, audit }) => {
    const existing = this.#referrals.get(referredUserId);
    if (draft === null) {
      if (!existing) return null;
      Object.assign(existing, { status: 'VOID', voidReason: 'OPERATOR', updatedAt: at });
      this.#audit(audit, at);
      return { ...existing };
    }
    if (!this.#personExists(referredUserId)) throw new ForeignKeyViolation('referrals.referredUserId');
    if (!this.#personExists(draft.partnerUserId)) throw new ForeignKeyViolation('referrals.partnerUserId');
    const row = this.#rowOf(referredUserId, draft, at, existing?.id, existing?.createdAt);
    this.#referrals.set(referredUserId, row);
    this.#audit(audit, at);
    return { ...row };
  };

  countsFor: PartnerRepository['countsFor'] = async (partnerUserId) => {
    const counts = Object.fromEntries(REFERRAL_STATUSES.map((s) => [s, 0])) as ReferralCounts;
    for (const row of this.#referrals.values()) if (row.partnerUserId === partnerUserId) counts[row.status] += 1;
    return counts;
  };

  /** MUT-583: the report's facts over all time, this partner's rows only (the memory store is small; Postgres reads one partner). */
  factsFor: PartnerRepository['factsFor'] = async (partnerUserId) => {
    const { referrals } = await this.#reportFacts({ from: new Date(-8.64e15), to: new Date(8.64e15) });
    return referrals
      .filter((r) => r.partnerUserId === partnerUserId)
      .map(({ referralId, source, status, userId, startedAt, firstPaidAt, secondPaidAt, payments, revenue, refunded, activeSubscription, trialing, lastEndedAt }) => ({ referralId, source, status, userId, startedAt, firstPaidAt, secondPaidAt, payments, revenue, refunded, activeSubscription, trialing, lastEndedAt }));
  };

  referralsOf: PartnerRepository['referralsOf'] = async (referredUserIds) => {
    const rows: ReferralRecord[] = [];
    for (const id of new Set(referredUserIds)) {
      const row = this.#referrals.get(id);
      if (row) rows.push({ ...row });
    }
    return rows;
  };

  markPaying: PartnerRepository['markPaying'] = async (referredUserId, at) => {
    const row = this.#referrals.get(referredUserId);
    if (!row || row.status !== 'SIGNED_UP' || row.expiresAt <= at) return false;
    Object.assign(row, { status: 'PAYING', paidAt: at, updatedAt: at });
    return true;
  };

  expireDue: PartnerRepository['expireDue'] = async (at, limit) => {
    const due = [...this.#referrals.values()]
      .filter((r) => r.status === 'SIGNED_UP' && r.paidAt === null && r.expiresAt < at)
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
      .slice(0, limit);
    for (const row of due) Object.assign(row, { status: 'EXPIRED', updatedAt: at });
    return due.length;
  };

  acceptTerms: PartnerRepository['acceptTerms'] = async ({ userId, termsVersion, at, requireFinal }) => {
    if (!this.#personExists(userId)) throw new ForeignKeyViolation('partner_terms_acceptances.userId');
    if (requireFinal && this.#statusOf(termsVersion)?.state !== 'FINAL') return { created: false, notFinal: true };
    const key = `${userId}|${termsVersion}`;
    if (this.#terms.has(key)) return { created: false };
    this.#terms.set(key, { termsVersion, acceptedAt: at });
    return { created: true };
  };

  latestTerms: PartnerRepository['latestTerms'] = async (userId) => {
    const mine = [...this.#terms.entries()].filter(([key]) => key.startsWith(`${userId}|`)).map(([, row]) => row);
    mine.sort((a, b) => (a.termsVersion < b.termsVersion ? 1 : a.termsVersion > b.termsVersion ? -1 : 0));
    return mine[0] ? { ...mine[0] } : null;
  };

  #statusOf(termsVersion: string): PartnerTermsStatusRecord | undefined {
    return this.#termsStatus.filter((row) => row.termsVersion === termsVersion).at(-1);
  }

  termsStatus: PartnerRepository['termsStatus'] = async (termsVersion) => {
    const row = this.#statusOf(termsVersion);
    return row ? { ...row, textSha256: { ...row.textSha256 } } : null;
  };

  termsStatusHistory: PartnerRepository['termsStatusHistory'] = async (termsVersion) =>
    this.#termsStatus.filter((row) => row.termsVersion === termsVersion).map((row) => ({ ...row, textSha256: { ...row.textSha256 } }));

  termsAcceptances: PartnerRepository['termsAcceptances'] = async (termsVersion) => [...this.#terms.values()].filter((row) => row.termsVersion === termsVersion).length;

  setTermsStatus: PartnerRepository['setTermsStatus'] = async ({ termsVersion, state, textSha256, createdBy, at, audit }) => {
    if (state === 'DRAFT' && (await this.termsAcceptances(termsVersion)) > 0) return { refused: 'ACCEPTED' };
    const row: PartnerTermsStatusRecord = { id: randomUUID(), termsVersion, state, textSha256: { ...textSha256 }, createdBy, createdAt: at };
    this.#termsStatus.push(row);
    this.#audit(audit, at);
    return { status: { ...row, textSha256: { ...row.textSha256 } } };
  };

  /** MUT-333 purge: the person's own referral goes; referrals they made keep their key and lose their name; their links go. */
  forgetPerson(userId: string): void {
    this.#referrals.delete(userId);
    for (const key of [...this.#terms.keys()]) if (key.startsWith(`${userId}|`)) this.#terms.delete(key);
    for (const row of this.#referrals.values()) if (row.partnerUserId === userId) row.partnerUserId = null;
    for (const [id, link] of this.#links) {
      if (link.partnerUserId !== userId) continue;
      this.#links.delete(id);
      for (const row of this.#referrals.values()) if (row.partnerLinkId === id) row.partnerLinkId = null;
    }
  }

  /** Test seam: whether this link id still exists (setup links clear theirs when it goes). */
  hasLink(id: string): boolean {
    return this.#links.has(id);
  }
}
