import type { ApiKeyEnvironment } from '../../auth/api-key.js';
import type { PartnerScope } from '../../auth/scopes.js';
import type { AuditEventInput, IntegrationProvider } from '../../repositories/ports.js';

export type PartnerDeviceStatus = 'PENDING' | 'ACTIVE' | 'REVOKED';
/** Why a device ended; what its last call and the owner's list say. */
export type DeviceRevokedReason = 'REVOKED_BY_OWNER' | 'REVOKED_BY_OPERATOR';

export interface PartnerDeviceRecord {
  id: string;
  organizationId: string;
  number: number;
  app: IntegrationProvider;
  name: string;
  scopes: PartnerScope[];
  status: PartnerDeviceStatus;
  environment: ApiKeyEnvironment;
  codeDigest: string | null;
  codeExpiresAt: Date;
  prefix: string | null;
  tokenHash: string | null;
  platform: string | null;
  appVersion: string | null;
  pairedByUserId: string;
  createdAt: Date;
  activatedAt: Date | null;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
  revokedByUserId: string | null;
}

export interface CreatePartnerDeviceInput {
  id: string;
  organizationId: string;
  app: IntegrationProvider;
  name: string;
  scopes: PartnerScope[];
  environment: ApiKeyEnvironment;
  codeDigest: string;
  codeExpiresAt: Date;
  pairedByUserId: string;
  at: Date;
  /** Refused (`null`) once this many devices and open codes stand on the profile. */
  max: number;
  audit: AuditEventInput[];
}

/** MUT-1176: a partner app's devices. Every write audits in its own transaction. */
export interface PartnerDeviceRepository {
  /** Takes the profile's next number (never reused) under its lock; null at `max`. */
  create(input: CreatePartnerDeviceInput): Promise<PartnerDeviceRecord | null>;
  findByCodeDigest(codeDigest: string): Promise<PartnerDeviceRecord | null>;
  findByPrefix(prefix: string): Promise<PartnerDeviceRecord | null>;
  getById(organizationId: string, id: string): Promise<PartnerDeviceRecord | null>;
  /** Newest first. */
  list(organizationId: string): Promise<PartnerDeviceRecord[]>;
  /** Uses the code: once, and only while it stands. Null when it was used, revoked or ran out meanwhile. */
  activate(input: { id: string; codeDigest: string; prefix: string; tokenHash: string; platform: string | null; appVersion: string | null; expiresAt: Date; at: Date; audit: AuditEventInput[] }): Promise<PartnerDeviceRecord | null>;
  /** Ends a device or an open code. `changed` false: it had already ended. Null: no such device on the profile. */
  revoke(input: { organizationId: string; id: string; reason: DeviceRevokedReason; byUserId: string | null; at: Date; audit: AuditEventInput[] }): Promise<{ device: PartnerDeviceRecord; changed: boolean } | null>;
  touch(id: string, at: Date): Promise<void>;
}
