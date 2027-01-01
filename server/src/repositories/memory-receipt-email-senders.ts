import { randomUUID } from 'node:crypto';
import type { AddReceiptEmailSenderResult, NewReceiptEmailSender, ReceiptEmailSenderRecord, ReceiptEmailSenderRepository, VerifyReceiptEmailSenderResult } from './ports.js';
import { ForeignKeyViolation } from './memory.js';

/**
 * MUT-1072 (epic MUT-1067): receipts-by-email senders in memory, one definition with the Postgres one (the shared
 * contract tests). Each method runs without an await between its read and its write: the stand-in for the Postgres
 * transaction, its account lock and the unique index on VERIFIED keys.
 */
export class MemoryReceiptEmailSenders implements ReceiptEmailSenderRepository {
  readonly #rows = new Map<string, ReceiptEmailSenderRecord>();
  readonly #personExists: (userId: string) => boolean;
  readonly #organizationExists: (organizationId: string) => boolean;

  constructor(personExists: (userId: string) => boolean, organizationExists: (organizationId: string) => boolean) {
    this.#personExists = personExists;
    this.#organizationExists = organizationExists;
  }

  #all(): ReceiptEmailSenderRecord[] {
    return [...this.#rows.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  }

  #verifiedHolder(emailKey: string, exceptId: string | null): ReceiptEmailSenderRecord | undefined {
    return [...this.#rows.values()].find((r) => r.emailKey === emailKey && r.status === 'VERIFIED' && r.id !== exceptId);
  }

  listForUser: ReceiptEmailSenderRepository['listForUser'] = async (userId) => this.#all().filter((r) => r.userId === userId).map((r) => ({ ...r }));

  listOthersForOrganizations: ReceiptEmailSenderRepository['listOthersForOrganizations'] = async (userId, organizationIds) => {
    const wanted = new Set(organizationIds);
    return this.#all()
      .filter((r) => r.userId !== userId && wanted.has(r.organizationId) && r.status !== 'DISABLED')
      .map((r) => ({ ...r }));
  };

  getById: ReceiptEmailSenderRepository['getById'] = async (id) => {
    const row = this.#rows.get(id);
    return row ? { ...row } : null;
  };

  findByTokenDigest: ReceiptEmailSenderRepository['findByTokenDigest'] = async (tokenDigest) => {
    const row = [...this.#rows.values()].find((r) => r.tokenDigest === tokenDigest);
    return row ? { ...row } : null;
  };

  findVerifiedByKey: ReceiptEmailSenderRepository['findVerifiedByKey'] = async (emailKey) => {
    const row = this.#verifiedHolder(emailKey, null);
    return row ? { ...row } : null;
  };

  add: ReceiptEmailSenderRepository['add'] = async (input: NewReceiptEmailSender): Promise<AddReceiptEmailSenderResult> => {
    if (!this.#personExists(input.userId)) throw new ForeignKeyViolation('receipt_email_senders.userId');
    if (!this.#organizationExists(input.organizationId)) throw new ForeignKeyViolation('receipt_email_senders.organizationId');
    const live = [...this.#rows.values()].filter((r) => r.userId === input.userId && r.status !== 'DISABLED');
    const own = live.find((r) => r.emailKey === input.emailKey);
    if (own) return { kind: 'exists', sender: { ...own } };
    const holder = this.#verifiedHolder(input.emailKey, null);
    if (holder) return { kind: 'taken' };
    if (live.length >= input.max) return { kind: 'limit', count: live.length };
    const row: ReceiptEmailSenderRecord = {
      id: randomUUID(),
      userId: input.userId,
      organizationId: input.organizationId,
      email: input.email,
      emailKey: input.emailKey,
      status: input.verified ? 'VERIFIED' : 'PENDING',
      disabledReason: null,
      tokenDigest: input.tokenDigest,
      tokenExpiresAt: input.tokenExpiresAt,
      verifiedAt: input.verified ? input.at : null,
      isAccountEmail: input.isAccountEmail,
      locale: input.locale,
      createdAt: input.at,
      updatedAt: input.at,
    };
    this.#rows.set(row.id, row);
    return { kind: 'created', sender: { ...row } };
  };

  reissue: ReceiptEmailSenderRepository['reissue'] = async ({ id, tokenDigest, tokenExpiresAt, at }) => {
    const row = this.#rows.get(id);
    if (!row || row.status !== 'PENDING') return null;
    Object.assign(row, { tokenDigest, tokenExpiresAt, updatedAt: at });
    return { ...row };
  };

  verify: ReceiptEmailSenderRepository['verify'] = async ({ tokenDigest, at }): Promise<VerifyReceiptEmailSenderResult> => {
    const row = [...this.#rows.values()].find((r) => r.tokenDigest === tokenDigest);
    if (row?.status === 'VERIFIED') return { kind: 'already', sender: { ...row } };
    if (!row || row.status !== 'PENDING') return { kind: 'not_found' };
    if (row.tokenExpiresAt === null || row.tokenExpiresAt <= at) return { kind: 'expired', sender: { ...row } };
    if (this.#verifiedHolder(row.emailKey, row.id)) return { kind: 'taken', sender: { ...row } };
    Object.assign(row, { status: 'VERIFIED', verifiedAt: at, updatedAt: at });
    return { kind: 'verified', sender: { ...row } };
  };

  setProfile: ReceiptEmailSenderRepository['setProfile'] = async ({ id, organizationId, at }) => {
    if (!this.#organizationExists(organizationId)) throw new ForeignKeyViolation('receipt_email_senders.organizationId');
    const row = this.#rows.get(id);
    if (!row) return null;
    if (row.status === 'DISABLED') {
      const back = row.verifiedAt !== null ? 'VERIFIED' : 'PENDING';
      if (back === 'VERIFIED' && this.#verifiedHolder(row.emailKey, row.id)) return 'taken';
      Object.assign(row, { status: back, disabledReason: null });
    }
    Object.assign(row, { organizationId, updatedAt: at });
    return { ...row };
  };

  disable: ReceiptEmailSenderRepository['disable'] = async ({ id, reason, at }) => {
    const row = this.#rows.get(id);
    if (!row || row.status === 'DISABLED') return null;
    Object.assign(row, { status: 'DISABLED', disabledReason: reason, updatedAt: at });
    return { ...row };
  };

  /** MUT-2781: the person's addresses for this profile wait, paused, for them to choose it again. */
  pauseRemoved(organizationId: string, userId: string, at: Date): void {
    for (const row of this.#rows.values()) if (row.userId === userId && row.organizationId === organizationId) Object.assign(row, { status: 'DISABLED', disabledReason: 'REMOVED', updatedAt: at });
  }

  restore: ReceiptEmailSenderRepository['restore'] = async ({ id, at }) => {
    const row = this.#rows.get(id);
    if (!row || row.status !== 'DISABLED' || row.disabledReason === null || row.disabledReason === 'REMOVED' || row.verifiedAt === null) return null;
    if (this.#verifiedHolder(row.emailKey, row.id)) return 'taken';
    Object.assign(row, { status: 'VERIFIED', disabledReason: null, updatedAt: at });
    return { ...row };
  };

  readonly #introSeen = new Map<string, Date>();

  introSeenOf: ReceiptEmailSenderRepository['introSeenOf'] = async (userId) => this.#introSeen.get(userId) ?? null;

  markIntroSeen: ReceiptEmailSenderRepository['markIntroSeen'] = async (userId, at) => {
    if (!this.#personExists(userId)) return null;
    if (!this.#introSeen.has(userId)) this.#introSeen.set(userId, at);
    return this.#introSeen.get(userId) ?? null;
  };

  readonly #off = new Set<string>();

  enabledOf: ReceiptEmailSenderRepository['enabledOf'] = async (userId) => !this.#off.has(userId);

  setEnabled: ReceiptEmailSenderRepository['setEnabled'] = async (userId, enabled) => {
    if (!this.#personExists(userId)) return true;
    if (enabled) this.#off.delete(userId);
    else this.#off.add(userId);
    return enabled;
  };

  readonly #firstApproved = new Set<string>();

  markFirstEmailApproved: ReceiptEmailSenderRepository['markFirstEmailApproved'] = async (userId) => {
    if (!this.#personExists(userId) || this.#firstApproved.has(userId)) return false;
    this.#firstApproved.add(userId);
    return true;
  };

  /** MUT-2781: someone removed from a profile by another person loses the addresses they sent its receipts from, and no others. */
  dropMember(organizationId: string, userId: string): void {
    for (const [id, row] of this.#rows) if (row.userId === userId && row.organizationId === organizationId) this.#rows.delete(id);
  }

  remove: ReceiptEmailSenderRepository['remove'] = async (id) => this.#rows.delete(id);

  /** Account purge (MUT-333): what Postgres's ON DELETE CASCADE does for the person and the deleted profiles. */
  forget(userId: string, deletedOrganizationIds: ReadonlySet<string>): void {
    this.#introSeen.delete(userId);
    this.#off.delete(userId);
    this.#firstApproved.delete(userId);
    for (const [id, row] of this.#rows) if (row.userId === userId || deletedOrganizationIds.has(row.organizationId)) this.#rows.delete(id);
  }
}
