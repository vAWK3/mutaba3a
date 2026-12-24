import type { CarryOverPart, Form101AttachmentKind, Form101Status } from './types.js';

/**
 * MUT-1901 (epic MUT-1884, ADR "Electronic Form 101"): the storage port for Form 101. One row per form version (rule
 * ב.2.י: every change is a new form, all versions kept); children and attachments in their own tables; the
 * employee's invitation table is created with them for MUT-1902. Personal fields reach this port already sealed
 * (`seal.ts`): the repository never sees a plaintext ID, name or address.
 *
 * Locked means locked: a version in EMPLOYEE_SIGNED, ACCEPTED or REJECTED takes no draft write, no attachment and no
 * second lock (`locked`), in memory and in Postgres (where a trigger backs the guarded write).
 */

/** The form's data at rest: the plain fields, and each personal field sealed on its own under its path. */
export interface StoredForm101Data {
  plain: Record<string, unknown>;
  /** `employee.idNumber` → TokenBox seal of the value's JSON. */
  sealed: Record<string, string>;
}

/** One part-ג row: name, ID and birth date sealed together; the two flags plain. */
export interface StoredForm101Child {
  position: number;
  sealed: string;
  inCustody: boolean | null;
  childAllowance: boolean | null;
}

export type Form101SignatureMethod = 'UPLOAD' | 'IN_APP';

export interface Form101VersionRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  taxYear: number;
  /** 1-based per employee and tax year. */
  versionNo: number;
  /** The version this one replaces (a change, or a new form after a rejection). */
  supersedesId: string | null;
  status: Form101Status;
  /** The Tax Authority's rules reference (`2026-000058`). */
  rulesVersion: string;
  data: StoredForm101Data;
  /** Parts that arrived by carry-over (rule ב.2.ב) and the ones the employee has confirmed. */
  carriedParts: CarryOverPart[];
  confirmedParts: CarryOverPart[];
  /** The declaration's exact words (Hebrew, the employer's name filled in), the UI locale, and its SHA-256. */
  declarationText: string | null;
  declarationLocale: string | null;
  declarationHash: string | null;
  employeeConfirmedAt: Date | null;
  lockedAt: Date | null;
  /** MUT-1902: the employee's copy and the to-sign file, rendered at lock (plain attachment ids). */
  employeePdfAttachmentId: string | null;
  toSignPdfAttachmentId: string | null;
  acceptedAt: Date | null;
  rejectedAt: Date | null;
  rejectedReason: string | null;
  /** The owner or accountant who accepted or rejected; a plain id (PURGE_UNKEYED_USER_COLUMNS). */
  reviewedByUserId: string | null;
  signedPdfAttachmentId: string | null;
  signedAt: Date | null;
  signatureMethod: Form101SignatureMethod | null;
  signatureValidationAt: Date | null;
  /** Who started the draft (owner or accountant), null when the employee did; a plain id. */
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Form101AttachmentRecord {
  id: string;
  organizationId: string;
  versionId: string;
  kind: Form101AttachmentKind;
  /** The row of a per-row kind (a part-ט payslip), else null. */
  row: number | null;
  /** The file: a row of `attachments` of kind EMPLOYEE_DOCUMENT under the payroll prefix; a plain id. */
  attachmentId: string;
  createdAt: Date;
}

export interface Form101Full {
  version: Form101VersionRecord;
  children: StoredForm101Child[];
}

export interface CreateForm101VersionInput {
  id: string;
  organizationId: string;
  employeeId: string;
  taxYear: number;
  supersedesId: string | null;
  rulesVersion: string;
  data: StoredForm101Data;
  children: StoredForm101Child[];
  carriedParts: CarryOverPart[];
  createdByUserId: string | null;
  at: Date;
}

export interface LockForm101Input {
  declarationText: string;
  declarationLocale: string;
  declarationHash: string;
  employeePdfAttachmentId: string | null;
  toSignPdfAttachmentId: string | null;
  at: Date;
}

/** MUT-1902: the employee's door. Token digest only; the contact sealed; the passcode an argon2 hash. */
export type Form101ContactKind = 'MOBILE' | 'EMAIL';

export interface Form101InvitationRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  taxYear: number;
  tokenDigest: string;
  contactKind: Form101ContactKind;
  contactSealed: string;
  /** The language the employee last chose (SMS and mail go out in it). */
  locale: string;
  /** The first sign-in must happen before this; once the passcode is set it no longer limits the door. */
  expiresAt: Date;
  revokedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
  passcodeHash: string | null;
  passcodeSetAt: Date | null;
  /** Wrong passcodes since the last full sign-in (a lock at each multiple of the policy's tries). */
  failedAttempts: number;
  lockedUntil: Date | null;
  codeDigest: string | null;
  codeExpiresAt: Date | null;
  /** Wrong codes since the last full sign-in. */
  codeAttempts: number;
  lastSignInAt: Date | null;
  usesCount: number;
}

/** The fields the employee's flow moves on an invitation (each optional; absent = unchanged). */
export type Form101InvitationPatch = Partial<Pick<Form101InvitationRecord, 'locale' | 'revokedAt' | 'passcodeHash' | 'passcodeSetAt' | 'failedAttempts' | 'lockedUntil' | 'codeDigest' | 'codeExpiresAt' | 'codeAttempts' | 'lastSignInAt' | 'usesCount'>>;

export interface CreateForm101InvitationInput {
  id: string;
  organizationId: string;
  employeeId: string;
  taxYear: number;
  tokenDigest: string;
  contactKind: Form101ContactKind;
  contactSealed: string;
  locale: string;
  expiresAt: Date;
  createdByUserId: string | null;
  at: Date;
}

export type Form101Decision =
  | { status: 'ACCEPTED'; reviewedByUserId: string | null; signedPdfAttachmentId: string; signedAt: Date; signatureMethod: Form101SignatureMethod; signatureValidationAt: Date; at: Date }
  | { status: 'REJECTED'; reviewedByUserId: string | null; rejectedReason: string; at: Date };

export type Form101Write<T> = { kind: 'ok'; value: T } | { kind: 'locked' } | { kind: 'not_found' };

export interface Form101Repository {
  /** A new DRAFT, numbered after the employee's last version of that year. `not_found`: no live employee in the profile. */
  createVersion(input: CreateForm101VersionInput): Promise<{ kind: 'created'; version: Form101VersionRecord } | { kind: 'not_found' }>;
  getVersion(organizationId: string, versionId: string): Promise<Form101Full | null>;
  /** Every version of an employee (one tax year, or all), newest year first, then newest version first. */
  listVersions(organizationId: string, employeeId: string, taxYear?: number): Promise<Form101VersionRecord[]>;
  /** MUT-1903: the review queue: EMPLOYEE_SIGNED versions of the profile, oldest sent first, a page at a time. */
  /** MUT-2542: the same queue over several profiles (an accountant's client books), oldest first; an empty list answers none. */
  listQueueAcross(organizationIds: readonly string[], limit: number): Promise<Form101VersionRecord[]>;
  listQueue(organizationId: string, page: { limit: number; after?: { lockedAt: Date; id: string } | undefined }): Promise<Form101VersionRecord[]>;
  /** MUT-1903 (Books check): the (employee, tax year) pairs of the profile that have an ACCEPTED version. */
  acceptedYears(organizationId: string): Promise<Array<{ employeeId: string; taxYear: number }>>;
  /** The employee's latest ACCEPTED version in any year (carry-over reads it), or null. */
  lastAccepted(organizationId: string, employeeId: string): Promise<Form101Full | null>;
  /** Replaces a DRAFT's data, children and confirmed parts. */
  updateDraft(organizationId: string, versionId: string, input: { data: StoredForm101Data; children: StoredForm101Child[]; confirmedParts: CarryOverPart[]; at: Date }): Promise<Form101Write<Form101VersionRecord>>;
  /** DRAFT → EMPLOYEE_SIGNED (rule ב.2.ו): the declaration, its hash and the two PDFs, once. */
  lock(organizationId: string, versionId: string, input: LockForm101Input): Promise<Form101Write<Form101VersionRecord>>;
  /**
   * EMPLOYEE_SIGNED → ACCEPTED or REJECTED (rule ב.2.ז), once: the review's own columns only (the trigger keeps the rest).
   * `locked` when the version is not waiting for review.
   */
  decide(organizationId: string, versionId: string, input: Form101Decision): Promise<Form101Write<Form101VersionRecord>>;
  /** Adds a document to a DRAFT, replacing the one of the same kind and row. */
  putAttachment(input: { id: string; organizationId: string; versionId: string; kind: Form101AttachmentKind; row: number | null; attachmentId: string; at: Date }): Promise<Form101Write<Form101AttachmentRecord>>;
  listAttachments(organizationId: string, versionId: string): Promise<Form101AttachmentRecord[]>;
  /**
   * MUT-1902: marks payroll files (`attachments` of kind EMPLOYEE_DOCUMENT of this employee, still PENDING_UPLOAD) as
   * READY, with their object generation: an employee's upload once verified, or a PDF the server wrote. The ids that
   * were flipped come back.
   */
  completeFiles(input: { organizationId: string; employeeId: string; files: Array<{ id: string; generation: string | null }>; at: Date }): Promise<string[]>;

  // ---- MUT-1902: invitations ----
  /** A new invitation for the employee and year; the live one (if any) is revoked in the same step. */
  createInvitation(input: CreateForm101InvitationInput): Promise<{ kind: 'created'; invitation: Form101InvitationRecord } | { kind: 'not_found' }>;
  /** The live (not revoked) invitation of the employee and year, or null. */
  currentInvitation(organizationId: string, employeeId: string, taxYear: number): Promise<Form101InvitationRecord | null>;
  /** Revokes the live invitation of the employee and year; whether one was. */
  revokeInvitations(organizationId: string, employeeId: string, taxYear: number, at: Date): Promise<boolean>;
  /** The public door's lookup (beneath the guard). */
  findInvitationByDigest(tokenDigest: string): Promise<Form101InvitationRecord | null>;
  getInvitation(invitationId: string): Promise<Form101InvitationRecord | null>;
  /** The employee's flow (codes, passcode, counters, lockout); null when the invitation is gone. */
  updateInvitation(invitationId: string, patch: Form101InvitationPatch): Promise<Form101InvitationRecord | null>;
}
