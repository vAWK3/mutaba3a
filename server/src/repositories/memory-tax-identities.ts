import type { IssuerIdentityCopy } from '../business-identity/compose.js';
import type { DealerType } from '../issuing/types.js';
import { DEFAULT_ACTIVITY, dealerTypeOf, type BusinessType } from '../tax-identity/business-type.js';
import type { TaxIdentityRecord, TaxIdentityRepository, TaxIdentityState } from '../tax-identity/records.js';
import { issuingFactsOf } from '../tax-identity/required.js';
import { identityFromIssuer } from '../tax-identity/sync.js';
import type { SealedIdNumber } from './ports.js';

/** What the tax identities need of the issuing maps: read a profile's issuer number, and mirror onto its details. */
export interface MemoryIssuerMirror {
  vatIdOf(organizationId: string): string | null;
  /** Sets the issuer details' legal name and dealer type when they exist (version + 1 on a change). */
  mirror(organizationId: string, legalName: string, dealerType: DealerType, at: Date): void;
  /** MUT-1962 (ADR-554): writes the owners' copy onto the issuer details when they exist (version + 1 on a change). */
  applyCopy(organizationId: string, copy: IssuerIdentityCopy, at: Date): void;
  /** MUT-1970 (ADR-557): the business identity changed: its version moves and each connected app is told. */
  changed(organizationId: string, at: Date): void;
}

const NO_ID: SealedIdNumber = { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };
const PERSON_NUMBER = /^5[128]/;

/** MUT-1406 (ADR-474): tax identities in memory, one definition with the Postgres one (the contract tests). */
export class MemoryTaxIdentities implements TaxIdentityRepository {
  readonly #rows = new Map<string, TaxIdentityRecord>();

  constructor(private readonly issuer: MemoryIssuerMirror) {}

  #copy = (r: TaxIdentityRecord): TaxIdentityRecord => ({ ...r, fieldChanges: structuredClone(r.fieldChanges) });

  #blank(organizationId: string, at: Date): TaxIdentityRecord {
    return { organizationId, legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: DEFAULT_ACTIVITY, companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, ...NO_ID, fieldChanges: {}, answeredAt: null, answeredByUserId: null, laterAt: null, ownerSeenAt: null, ownerRemindedAt: null, version: 1, createdAt: at, updatedAt: at };
  }

  get: TaxIdentityRepository['get'] = async (organizationId) => {
    const r = this.#rows.get(organizationId);
    return r ? this.#copy(r) : null;
  };

  listOf: TaxIdentityRepository['listOf'] = async (organizationIds) => organizationIds.flatMap((id) => (this.#rows.has(id) ? [this.#copy(this.#rows.get(id)!)] : []));

  statesOf: TaxIdentityRepository['statesOf'] = async (organizationIds) => {
    const out = new Map<string, TaxIdentityState>();
    for (const id of organizationIds) {
      const r = this.#rows.get(id);
      if (r) out.set(id, { answeredAt: r.answeredAt, laterAt: r.laterAt, businessType: r.businessType, incomeTaxTrack: r.incomeTaxTrack });
    }
    return out;
  };

  put: TaxIdentityRepository['put'] = async (organizationId, write, expectedVersion, at, issuerCopy) => {
    const existing = this.#rows.get(organizationId);
    if (expectedVersion === null && existing) return { kind: 'stale', record: this.#copy(existing) };
    if (expectedVersion !== null && !existing) return { kind: 'not_found' };
    if (existing && existing.version !== expectedVersion) return { kind: 'stale', record: this.#copy(existing) };
    const base = existing ?? this.#blank(organizationId, at);
    const { sealed, answered, fieldChanges, ...values } = write;
    const next: TaxIdentityRecord = {
      ...base,
      ...values,
      ...(sealed ?? {}),
      fieldChanges: structuredClone(fieldChanges),
      ...(base.answeredAt === null && answered ? { answeredAt: answered.at, answeredByUserId: answered.userId } : {}),
      version: existing ? existing.version + 1 : 1,
      updatedAt: at,
    };
    this.#rows.set(organizationId, next);
    if (issuerCopy) this.issuer.applyCopy(organizationId, issuerCopy, at);
    else if (next.legalName !== null && next.businessType !== null) this.issuer.mirror(organizationId, next.legalName, dealerTypeOf(next.businessType), at);
    this.issuer.changed(organizationId, at);
    return { kind: existing ? 'updated' : 'created', record: this.#copy(next) };
  };

  #stamp(organizationId: string, field: 'laterAt' | 'ownerSeenAt' | 'ownerRemindedAt', at: Date): TaxIdentityRecord {
    const row = this.#rows.get(organizationId) ?? this.#blank(organizationId, at);
    row[field] = at;
    this.#rows.set(organizationId, row);
    return this.#copy(row);
  }

  markLater: TaxIdentityRepository['markLater'] = async (organizationId, at) => this.#stamp(organizationId, 'laterAt', at);

  markOwnerSeen: TaxIdentityRepository['markOwnerSeen'] = async (organizationId, at) => this.#stamp(organizationId, 'ownerSeenAt', at);

  issuingFactsOf: TaxIdentityRepository['issuingFactsOf'] = async (organizationId) => {
    const r = this.#rows.get(organizationId);
    return r ? { ...issuingFactsOf(r)!, ownerRemindedAt: r.ownerRemindedAt ?? null } : null;
  };

  claimOwnerReminder: TaxIdentityRepository['claimOwnerReminder'] = async (organizationId, at, since) => {
    const last = this.#rows.get(organizationId)?.ownerRemindedAt ?? null;
    if (last !== null && last.getTime() > since.getTime()) return { claimed: false, remindedAt: last };
    this.#stamp(organizationId, 'ownerRemindedAt', at);
    return { claimed: true, remindedAt: at };
  };

  listIdBackfill: TaxIdentityRepository['listIdBackfill'] = async (after, limit) =>
    [...this.#rows.values()]
      .filter((r) => r.idNumberSealed === null && r.companyNumber === null && (after === null || r.organizationId > after))
      .flatMap((r) => {
        const vatId = this.issuer.vatIdOf(r.organizationId);
        return vatId !== null && !PERSON_NUMBER.test(vatId) ? [{ organizationId: r.organizationId, vatId }] : [];
      })
      .sort((a, b) => a.organizationId.localeCompare(b.organizationId))
      .slice(0, limit);

  setBackfilledId: TaxIdentityRepository['setBackfilledId'] = async (organizationId, sealed, at) => {
    const row = this.#rows.get(organizationId);
    if (!row || row.idNumberSealed !== null || row.companyNumber !== null) return false;
    Object.assign(row, sealed, { updatedAt: at });
    return true;
  };

  /** Issuer details were saved: the identity takes their legal name and business type (ADR-474 d2). Whether it changed. */
  syncFromIssuer(organizationId: string, issuer: { legalName: string; dealerType: DealerType }, at: Date): boolean {
    const current = this.#rows.get(organizationId) ?? null;
    const sync = identityFromIssuer(current, issuer, at);
    if (!sync) return false;
    const base = current ?? this.#blank(organizationId, at);
    this.#rows.set(organizationId, { ...base, ...sync.values, fieldChanges: sync.fieldChanges, answeredAt: sync.answeredAt, version: current ? current.version + 1 : 1, updatedAt: at });
    this.issuer.changed(organizationId, at);
    return true;
  }

  /** The stored business type (VAT periods read it before the issuer's dealer type). */
  businessTypeOf(organizationId: string): BusinessType | null {
    return this.#rows.get(organizationId)?.businessType ?? null;
  }

  /** Test-only fixture: a row as the migration's backfill writes it. */
  seed(record: TaxIdentityRecord): void {
    this.#rows.set(record.organizationId, this.#copy(record));
  }

  dropProfiles(deleted: ReadonlySet<string>): void {
    for (const id of deleted) this.#rows.delete(id);
  }
}
