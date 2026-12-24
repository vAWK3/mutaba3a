import type { Form101AttachmentRecord, Form101Full, Form101InvitationRecord, Form101Repository, Form101VersionRecord, StoredForm101Child } from '../payroll/form101/repository.js';
import type { AttachmentRecord } from './ports.js';

/** The repository's methods, as own properties (the store guard's catalog test reads them). */
export const FORM_101_REPOSITORY_METHODS = ['createVersion', 'getVersion', 'listVersions', 'listQueue', 'listQueueAcross', 'acceptedYears', 'lastAccepted', 'updateDraft', 'lock', 'decide', 'putAttachment', 'listAttachments', 'completeFiles', 'createInvitation', 'currentInvitation', 'revokeInvitations', 'findInvitationByDigest', 'getInvitation', 'updateInvitation'] as const satisfies ReadonlyArray<keyof Form101Repository>;

const newestFirst = (a: Form101VersionRecord, b: Form101VersionRecord) => b.taxYear - a.taxYear || b.versionNo - a.versionNo;
const copyVersion = (v: Form101VersionRecord): Form101VersionRecord => structuredClone(v);

/**
 * MUT-1901: Form 101 in memory, one definition with the Postgres one (the shared contract tests). `liveEmployee` is the
 * payroll repository's own check (the employee exists in the profile and isn't deleted). Synchronous between reads and
 * writes, standing in for the transaction.
 */
export class MemoryForm101 implements Form101Repository {
  readonly #versions = new Map<string, Form101VersionRecord>();
  readonly #children = new Map<string, StoredForm101Child[]>();
  readonly #attachments = new Map<string, Form101AttachmentRecord>();
  readonly #invitations = new Map<string, Form101InvitationRecord>();
  /** The store's files (payroll's files are rows there, as `attachments` in Postgres). */
  readonly #files: Map<string, AttachmentRecord>;

  readonly #liveEmployee: (organizationId: string, employeeId: string) => Promise<boolean>;

  constructor(liveEmployee: (organizationId: string, employeeId: string) => Promise<boolean>, files: Map<string, AttachmentRecord> = new Map()) {
    this.#liveEmployee = liveEmployee;
    this.#files = files;
    for (const name of FORM_101_REPOSITORY_METHODS) Object.defineProperty(this, name, { value: (this[name] as (...args: never[]) => unknown).bind(this), enumerable: true, writable: true, configurable: true });
  }

  /** The profile purge (ON DELETE CASCADE in Postgres). */
  dropProfiles(deleted: ReadonlySet<string>): void {
    for (const [id, v] of this.#versions) if (deleted.has(v.organizationId)) this.#drop(id);
    for (const [id, i] of this.#invitations) if (deleted.has(i.organizationId)) this.#invitations.delete(id);
  }

  /** The employee purge (ON DELETE CASCADE from employees): every version of the employee, never one by one. */
  dropEmployee(employeeId: string): void {
    for (const [id, v] of this.#versions) if (v.employeeId === employeeId) this.#drop(id);
    for (const [id, i] of this.#invitations) if (i.employeeId === employeeId) this.#invitations.delete(id);
  }

  /** PURGE_UNKEYED_USER_COLUMNS: who started or reviewed a form, on profiles that survive. */
  forgetUser(userId: string): void {
    for (const v of this.#versions.values()) {
      if (v.createdByUserId === userId) v.createdByUserId = null;
      if (v.reviewedByUserId === userId) v.reviewedByUserId = null;
    }
    for (const i of this.#invitations.values()) if (i.createdByUserId === userId) i.createdByUserId = null;
  }

  #drop(versionId: string): void {
    this.#versions.delete(versionId);
    this.#children.delete(versionId);
    for (const [id, a] of this.#attachments) if (a.versionId === versionId) this.#attachments.delete(id);
  }

  #own(organizationId: string, versionId: string): Form101VersionRecord | null {
    const v = this.#versions.get(versionId);
    return v && v.organizationId === organizationId ? v : null;
  }

  #full(v: Form101VersionRecord): Form101Full {
    return { version: copyVersion(v), children: structuredClone(this.#children.get(v.id) ?? []) };
  }

  async createVersion(input: Parameters<Form101Repository['createVersion']>[0]): ReturnType<Form101Repository['createVersion']> {
    if (!(await this.#liveEmployee(input.organizationId, input.employeeId))) return { kind: 'not_found' };
    if (this.#versions.has(input.id)) throw new Error('form101 version id taken');
    const versionNo = 1 + Math.max(0, ...[...this.#versions.values()].filter((v) => v.employeeId === input.employeeId && v.taxYear === input.taxYear).map((v) => v.versionNo));
    const version: Form101VersionRecord = {
      id: input.id,
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      taxYear: input.taxYear,
      versionNo,
      supersedesId: input.supersedesId,
      status: 'DRAFT',
      rulesVersion: input.rulesVersion,
      data: structuredClone(input.data),
      carriedParts: [...input.carriedParts],
      confirmedParts: [],
      declarationText: null,
      declarationLocale: null,
      declarationHash: null,
      employeeConfirmedAt: null,
      lockedAt: null,
      employeePdfAttachmentId: null,
      toSignPdfAttachmentId: null,
      acceptedAt: null,
      rejectedAt: null,
      rejectedReason: null,
      reviewedByUserId: null,
      signedPdfAttachmentId: null,
      signedAt: null,
      signatureMethod: null,
      signatureValidationAt: null,
      createdByUserId: input.createdByUserId,
      createdAt: input.at,
      updatedAt: input.at,
    };
    this.#versions.set(version.id, version);
    this.#children.set(version.id, structuredClone(input.children));
    return { kind: 'created', version: copyVersion(version) };
  }

  async getVersion(organizationId: string, versionId: string): Promise<Form101Full | null> {
    const v = this.#own(organizationId, versionId);
    return v ? this.#full(v) : null;
  }

  async listVersions(organizationId: string, employeeId: string, taxYear?: number): Promise<Form101VersionRecord[]> {
    return [...this.#versions.values()].filter((v) => v.organizationId === organizationId && v.employeeId === employeeId && (taxYear === undefined || v.taxYear === taxYear)).sort(newestFirst).map(copyVersion);
  }

  async listQueue(organizationId: string, page: Parameters<Form101Repository['listQueue']>[1]): Promise<Form101VersionRecord[]> {
    const key = (v: Form101VersionRecord) => `${v.lockedAt!.toISOString()}|${v.id}`;
    const after = page.after ? `${page.after.lockedAt.toISOString()}|${page.after.id}` : null;
    return [...this.#versions.values()]
      .filter((v) => v.organizationId === organizationId && v.status === 'EMPLOYEE_SIGNED' && (after === null || key(v) > after))
      .sort((a, b) => (key(a) < key(b) ? -1 : 1))
      .slice(0, page.limit)
      .map(copyVersion);
  }

  async listQueueAcross(organizationIds: readonly string[], limit: number): Promise<Form101VersionRecord[]> {
    const key = (v: Form101VersionRecord) => `${v.lockedAt!.toISOString()}|${v.id}`;
    return [...this.#versions.values()]
      .filter((v) => organizationIds.includes(v.organizationId) && v.status === 'EMPLOYEE_SIGNED')
      .sort((a, b) => (key(a) < key(b) ? -1 : 1))
      .slice(0, limit)
      .map(copyVersion);
  }

  async acceptedYears(organizationId: string): Promise<Array<{ employeeId: string; taxYear: number }>> {
    const seen = new Map<string, { employeeId: string; taxYear: number }>();
    for (const v of this.#versions.values()) if (v.organizationId === organizationId && v.status === 'ACCEPTED') seen.set(`${v.employeeId}|${v.taxYear}`, { employeeId: v.employeeId, taxYear: v.taxYear });
    return [...seen.values()];
  }

  async lastAccepted(organizationId: string, employeeId: string): Promise<Form101Full | null> {
    const latest = [...this.#versions.values()].filter((v) => v.organizationId === organizationId && v.employeeId === employeeId && v.status === 'ACCEPTED').sort(newestFirst)[0];
    return latest ? this.#full(latest) : null;
  }

  async updateDraft(organizationId: string, versionId: string, input: Parameters<Form101Repository['updateDraft']>[2]): ReturnType<Form101Repository['updateDraft']> {
    const v = this.#own(organizationId, versionId);
    if (!v) return { kind: 'not_found' };
    if (v.status !== 'DRAFT') return { kind: 'locked' };
    Object.assign(v, { data: structuredClone(input.data), confirmedParts: [...input.confirmedParts], updatedAt: input.at });
    this.#children.set(v.id, structuredClone(input.children));
    return { kind: 'ok', value: copyVersion(v) };
  }

  async lock(organizationId: string, versionId: string, input: Parameters<Form101Repository['lock']>[2]): ReturnType<Form101Repository['lock']> {
    const v = this.#own(organizationId, versionId);
    if (!v) return { kind: 'not_found' };
    if (v.status !== 'DRAFT') return { kind: 'locked' };
    const { at, ...declaration } = input;
    Object.assign(v, { ...declaration, status: 'EMPLOYEE_SIGNED', employeeConfirmedAt: at, lockedAt: at, updatedAt: at });
    return { kind: 'ok', value: copyVersion(v) };
  }

  async decide(organizationId: string, versionId: string, input: Parameters<Form101Repository['decide']>[2]): ReturnType<Form101Repository['decide']> {
    const v = this.#own(organizationId, versionId);
    if (!v) return { kind: 'not_found' };
    if (v.status !== 'EMPLOYEE_SIGNED') return { kind: 'locked' };
    const { at, ...decision } = input;
    Object.assign(v, decision, decision.status === 'ACCEPTED' ? { acceptedAt: at } : { rejectedAt: at }, { updatedAt: at });
    return { kind: 'ok', value: copyVersion(v) };
  }

  async putAttachment(input: Parameters<Form101Repository['putAttachment']>[0]): ReturnType<Form101Repository['putAttachment']> {
    const v = this.#own(input.organizationId, input.versionId);
    if (!v) return { kind: 'not_found' };
    if (v.status !== 'DRAFT') return { kind: 'locked' };
    for (const [id, a] of this.#attachments) if (a.versionId === v.id && a.kind === input.kind && a.row === input.row) this.#attachments.delete(id);
    const record: Form101AttachmentRecord = { id: input.id, organizationId: input.organizationId, versionId: v.id, kind: input.kind, row: input.row, attachmentId: input.attachmentId, createdAt: input.at };
    this.#attachments.set(record.id, record);
    return { kind: 'ok', value: { ...record } };
  }

  async listAttachments(organizationId: string, versionId: string): Promise<Form101AttachmentRecord[]> {
    return [...this.#attachments.values()].filter((a) => a.organizationId === organizationId && a.versionId === versionId).sort((a, b) => a.kind.localeCompare(b.kind) || (a.row ?? -1) - (b.row ?? -1)).map((a) => ({ ...a }));
  }
  async completeFiles(input: Parameters<Form101Repository['completeFiles']>[0]): Promise<string[]> {
    const done: string[] = [];
    for (const { id, generation } of input.files) {
      const row = this.#files.get(id) as (AttachmentRecord & { employeeId?: string | null; objectGeneration?: string | null; completedAt?: Date | null }) | undefined;
      if (!row || row.organizationId !== input.organizationId || row.employeeId !== input.employeeId || (row.kind as string) !== 'EMPLOYEE_DOCUMENT' || row.status !== 'PENDING_UPLOAD') continue;
      Object.assign(row, { status: 'READY', completedAt: input.at, objectGeneration: generation });
      done.push(id);
    }
    return done;
  }

  async createInvitation(input: Parameters<Form101Repository['createInvitation']>[0]): ReturnType<Form101Repository['createInvitation']> {
    if (!(await this.#liveEmployee(input.organizationId, input.employeeId))) return { kind: 'not_found' };
    for (const i of this.#invitations.values()) if (i.employeeId === input.employeeId && i.taxYear === input.taxYear && i.revokedAt === null) i.revokedAt = input.at;
    const { at, ...fields } = input;
    const invitation: Form101InvitationRecord = { ...fields, revokedAt: null, createdAt: at, passcodeHash: null, passcodeSetAt: null, failedAttempts: 0, lockedUntil: null, codeDigest: null, codeExpiresAt: null, codeAttempts: 0, lastSignInAt: null, usesCount: 0 };
    this.#invitations.set(invitation.id, invitation);
    return { kind: 'created', invitation: { ...invitation } };
  }

  async currentInvitation(organizationId: string, employeeId: string, taxYear: number): Promise<Form101InvitationRecord | null> {
    const live = [...this.#invitations.values()].find((i) => i.organizationId === organizationId && i.employeeId === employeeId && i.taxYear === taxYear && i.revokedAt === null);
    return live ? { ...live } : null;
  }

  async revokeInvitations(organizationId: string, employeeId: string, taxYear: number, at: Date): Promise<boolean> {
    let revoked = false;
    for (const i of this.#invitations.values()) {
      if (i.organizationId !== organizationId || i.employeeId !== employeeId || i.taxYear !== taxYear || i.revokedAt !== null) continue;
      i.revokedAt = at;
      revoked = true;
    }
    return revoked;
  }

  async findInvitationByDigest(tokenDigest: string): Promise<Form101InvitationRecord | null> {
    const found = [...this.#invitations.values()].find((i) => i.tokenDigest === tokenDigest);
    return found ? { ...found } : null;
  }

  async getInvitation(invitationId: string): Promise<Form101InvitationRecord | null> {
    const found = this.#invitations.get(invitationId);
    return found ? { ...found } : null;
  }

  async updateInvitation(invitationId: string, patch: Parameters<Form101Repository['updateInvitation']>[1]): Promise<Form101InvitationRecord | null> {
    const found = this.#invitations.get(invitationId);
    if (!found) return null;
    Object.assign(found, patch);
    return { ...found };
  }
}
