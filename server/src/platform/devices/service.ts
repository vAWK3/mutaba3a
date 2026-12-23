import { randomUUID } from 'node:crypto';
import type { ApiKeyEnvironment } from '../../auth/api-key.js';
import type { PartnerScope } from '../../auth/scopes.js';
import { ApiError } from '../../errors.js';
import type { AuditActorType, IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { allowedScopes, hasCapability, partnerAppOpen } from '../partner-apps.js';
import type { PartnerDeviceRecord } from './records.js';
import { DEVICE_POLICY, digestOfTypedCode, generatePairingCode, generatePartnerDeviceToken } from './token.js';

/**
 * MUT-1176 (ADR-518): pairing and ending a partner app's device. The owner's routes and the operator's CLI both come here.
 * A device is paired only to a profile CONNECTED to its app, and holds only scopes of the app's `device` set.
 */
export interface PartnerDeviceDeps {
  store: Pick<LedgerStore, 'partnerDevices' | 'integrations'>;
  pepper: string;
  environment: ApiKeyEnvironment;
  /** PARTNER_APPS. */
  partnerApps: boolean;
}

/** Who acts, for the audit row. */
export interface DeviceActor {
  actorType: AuditActorType;
  actorId: string | null;
  requestId: string | null;
}

/** What a device holds unless the owner chooses otherwise: never the books, which are asked for by name. */
const DEFAULT_SCOPES: readonly PartnerScope[] = ['issuing:device', 'entitlements:read'];

export async function startPairing(
  deps: PartnerDeviceDeps,
  input: { organizationId: string; app: IntegrationProvider; name: string; scopes?: readonly string[] | undefined; pairedByUserId: string; actor: DeviceActor; at: Date },
): Promise<{ device: PartnerDeviceRecord; code: string }> {
  const { store } = deps;
  if (!partnerAppOpen(input.app, deps.partnerApps)) throw new ApiError('NOT_FOUND', 'Not found');
  if (!hasCapability(input.app, 'devices')) throw new ApiError('CAPABILITY_NOT_ALLOWED', 'This app has no devices to pair here', { capability: 'devices', provider: input.app });
  const allowed = allowedScopes({ provider: input.app, kind: 'device', requested: input.scopes ?? DEFAULT_SCOPES });
  if (!allowed.ok) throw new ApiError('SCOPE_NOT_ALLOWED_FOR_APP', `A device of this app can’t hold: ${allowed.notAllowed.join(', ')}`, { provider: input.app, kind: 'device', scopes: allowed.notAllowed });
  const integration = await store.integrations.findByOrganizationAndProvider(input.organizationId, input.app);
  if (integration?.status !== 'CONNECTED') throw new ApiError('CONFLICT', 'Connect the profile to this app first', { reason: 'NOT_CONNECTED' });

  const { code, codeDigest } = generatePairingCode(deps.pepper);
  const id = randomUUID();
  const device = await store.partnerDevices.create({
    id,
    organizationId: input.organizationId,
    app: input.app,
    name: input.name,
    scopes: allowed.scopes,
    environment: deps.environment,
    codeDigest,
    codeExpiresAt: new Date(input.at.getTime() + DEVICE_POLICY.codeMinutes * 60_000),
    pairedByUserId: input.pairedByUserId,
    at: input.at,
    max: DEVICE_POLICY.maxPerProfile,
    audit: [{ organizationId: input.organizationId, ...input.actor, action: 'partner_device.pairing_started', entityType: 'partner_device', entityId: id, metadata: { app: input.app, scopes: allowed.scopes } }],
  });
  if (!device) throw new ApiError('CONFLICT', 'Too many devices on this profile; remove one first', { reason: 'DEVICE_LIMIT', max: DEVICE_POLICY.maxPerProfile });
  return { device, code };
}

/** The device types the code: its token, shown once. Null for any code that opens nothing, whatever the reason. */
export async function completePairing(deps: PartnerDeviceDeps, input: { code: string; platform: string | null; appVersion: string | null; requestId: string | null; at: Date }): Promise<{ device: PartnerDeviceRecord; token: string } | null> {
  const codeDigest = digestOfTypedCode(deps.pepper, input.code);
  const pending = codeDigest ? await deps.store.partnerDevices.findByCodeDigest(codeDigest) : null;
  if (!codeDigest || !pending || pending.environment !== deps.environment || !partnerAppOpen(pending.app, deps.partnerApps)) return null;
  const { token, prefix, tokenHash } = generatePartnerDeviceToken(deps.environment, deps.pepper);
  const device = await deps.store.partnerDevices.activate({
    id: pending.id,
    codeDigest,
    prefix,
    tokenHash,
    platform: input.platform,
    appVersion: input.appVersion,
    expiresAt: new Date(input.at.getTime() + DEVICE_POLICY.absoluteDays * 86_400_000),
    at: input.at,
    audit: [{ organizationId: pending.organizationId, actorType: 'DEVICE', actorId: pending.id, action: 'partner_device.paired', entityType: 'partner_device', entityId: pending.id, metadata: { app: pending.app, number: pending.number }, requestId: input.requestId }],
  });
  return device ? { device, token } : null;
}

export async function revokeDevice(deps: Pick<PartnerDeviceDeps, 'store'>, input: { organizationId: string; deviceId: string; byUserId: string | null; actor: DeviceActor; at: Date }) {
  const result = await deps.store.partnerDevices.revoke({
    organizationId: input.organizationId,
    id: input.deviceId,
    reason: input.actor.actorType === 'ADMIN' ? 'REVOKED_BY_OPERATOR' : 'REVOKED_BY_OWNER',
    byUserId: input.byUserId,
    at: input.at,
    audit: [{ organizationId: input.organizationId, ...input.actor, action: 'partner_device.revoked', entityType: 'partner_device', entityId: input.deviceId, metadata: {} }],
  });
  if (!result) throw new ApiError('NOT_FOUND', 'No such device on this profile');
  return result;
}
