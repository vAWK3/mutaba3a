import type { PartnerDeviceRecord, PartnerDeviceRepository } from '../platform/devices/records.js';
import type { AuditEventInput } from './ports.js';

const copy = (d: PartnerDeviceRecord): PartnerDeviceRecord => ({ ...d, scopes: [...d.scopes] });
const standing = (d: PartnerDeviceRecord, at: Date) => d.status === 'ACTIVE' || (d.status === 'PENDING' && d.codeExpiresAt > at);

/** MUT-1176: the partner devices in memory, one definition with Postgres'. */
export class MemoryPartnerDevices {
  readonly #rows = new Map<string, PartnerDeviceRecord>();

  constructor(private readonly audit: (events: AuditEventInput[], at: Date) => void) {}

  create: PartnerDeviceRepository['create'] = async ({ max, audit, at, ...input }) => {
    const mine = [...this.#rows.values()].filter((d) => d.organizationId === input.organizationId);
    if (mine.filter((d) => standing(d, at)).length >= max) return null;
    const device: PartnerDeviceRecord = {
      ...input,
      scopes: [...input.scopes],
      number: mine.reduce((n, d) => Math.max(n, d.number), 0) + 1,
      status: 'PENDING',
      prefix: null,
      tokenHash: null,
      platform: null,
      appVersion: null,
      createdAt: at,
      activatedAt: null,
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
      revokedReason: null,
      revokedByUserId: null,
    };
    this.#rows.set(device.id, device);
    this.audit(audit, at);
    return copy(device);
  };

  #find(match: (d: PartnerDeviceRecord) => boolean): PartnerDeviceRecord | null {
    const found = [...this.#rows.values()].find(match);
    return found ? copy(found) : null;
  }

  findByCodeDigest: PartnerDeviceRepository['findByCodeDigest'] = async (codeDigest) => this.#find((d) => d.codeDigest === codeDigest);
  findByPrefix: PartnerDeviceRepository['findByPrefix'] = async (prefix) => this.#find((d) => d.prefix === prefix);
  getById: PartnerDeviceRepository['getById'] = async (organizationId, id) => this.#find((d) => d.id === id && d.organizationId === organizationId);
  list: PartnerDeviceRepository['list'] = async (organizationId) => [...this.#rows.values()].filter((d) => d.organizationId === organizationId).sort((a, b) => b.number - a.number).map(copy);

  activate: PartnerDeviceRepository['activate'] = async ({ id, codeDigest, at, audit, ...token }) => {
    const device = this.#rows.get(id);
    if (!device || device.status !== 'PENDING' || device.codeDigest !== codeDigest || device.codeExpiresAt <= at) return null;
    Object.assign(device, token, { status: 'ACTIVE', codeDigest: null, activatedAt: at });
    this.audit(audit, at);
    return copy(device);
  };

  revoke: PartnerDeviceRepository['revoke'] = async ({ organizationId, id, reason, byUserId, at, audit }) => {
    const device = this.#rows.get(id);
    if (!device || device.organizationId !== organizationId) return null;
    if (device.status === 'REVOKED') return { device: copy(device), changed: false };
    Object.assign(device, { status: 'REVOKED', codeDigest: null, revokedAt: at, revokedReason: reason, revokedByUserId: byUserId });
    this.audit(audit, at);
    return { device: copy(device), changed: true };
  };

  touch: PartnerDeviceRepository['touch'] = async (id, at) => {
    const device = this.#rows.get(id);
    if (device) device.lastUsedAt = at;
  };

  /** The purge: the deleted profiles' devices. */
  dropProfiles(organizationIds: ReadonlySet<string>): void {
    for (const d of [...this.#rows.values()]) if (organizationIds.has(d.organizationId)) this.#rows.delete(d.id);
  }
}
