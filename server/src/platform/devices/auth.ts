import type { Context } from 'hono';
import { isAccountGone } from '../../accounts/closure.js';
import { hashesMatch, type ApiKeyEnvironment } from '../../auth/api-key.js';
import type { AppEnv, SessionAuth } from '../../auth/middleware.js';
import { hasScope, type PartnerScope } from '../../auth/scopes.js';
import { profileWriterOf } from '../../auth/writability.js';
import { ApiError } from '../../errors.js';
import { ownsProfile } from '../../personal-profile.js';
import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { partnerAppOpen, partnerMayHold } from '../partner-apps.js';
import { DEVICE_POLICY, deviceTokenHash, parsePartnerDeviceToken } from './token.js';

/** The device a request comes from (`auth.device`): what a document and an audit row name. */
export interface DeviceIdentity {
  id: string;
  number: number;
  name: string;
  app: IntegrationProvider;
  scopes: readonly PartnerScope[];
}

export interface DeviceAuthOptions {
  store: LedgerStore;
  environment: ApiKeyEnvironment;
  pepper: string;
  /** ISSUING_DEVICES. Off: no device token is accepted anywhere. */
  on: boolean;
}

export type DeviceRefusal = 'REVOKED_BY_OWNER' | 'REVOKED_BY_OPERATOR' | 'OWNER_GONE' | 'APP_DISCONNECTED' | 'UNKNOWN' | 'ENVIRONMENT' | 'IDLE' | 'EXPIRED';

const ended = (reason: DeviceRefusal) => new ApiError('DEVICE_REVOKED', 'This device is no longer connected to MTB3A; connect it again', { reason });
const expired = (reason: DeviceRefusal) => new ApiError('DEVICE_EXPIRED', 'This device has to be connected again', { reason });

/**
 * MUT-1176: a device token, checked on every request: the token itself, then everything it stands on. The device acts on
 * its one profile in the name of the owner who paired it, so it stops at once when that person stops owning the profile,
 * or their account closes or is disabled, and when the profile is disconnected from the app (reconnecting later revives
 * nothing: a device is older than the new connection). The owner's own two-step rule (MUT-710) is checked by the caller.
 */
export async function authenticatePartnerDevice(c: Context<AppEnv>, presented: string, options: DeviceAuthOptions): Promise<SessionAuth & { device: DeviceIdentity }> {
  const { store } = options;
  const now = c.get('now')();
  const parsed = options.on ? parsePartnerDeviceToken(presented) : null;
  if (!parsed) throw ended('UNKNOWN');
  if (parsed.environment !== options.environment) throw ended('ENVIRONMENT');
  const device = await store.partnerDevices.findByPrefix(parsed.prefix);
  if (!device?.tokenHash || !hashesMatch(device.tokenHash, deviceTokenHash(options.pepper, presented))) throw ended('UNKNOWN');
  if (device.status !== 'ACTIVE') throw ended(device.revokedReason === 'REVOKED_BY_OPERATOR' ? 'REVOKED_BY_OPERATOR' : 'REVOKED_BY_OWNER');
  if (!device.expiresAt || device.expiresAt <= now) throw expired('EXPIRED');
  const lastSeen = device.lastUsedAt ?? device.activatedAt ?? device.createdAt;
  if (now.getTime() - lastSeen.getTime() > DEVICE_POLICY.idleDays * 86_400_000) throw expired('IDLE');

  const [organization, owner, membership, integration] = await Promise.all([
    store.organizations.getById(device.organizationId),
    store.users.getById(device.pairedByUserId),
    store.memberships.find(device.pairedByUserId, device.organizationId),
    store.integrations.findByOrganizationAndProvider(device.organizationId, device.app),
  ]);
  if (!organization || !owner || owner.status !== 'ACTIVE' || owner.closure || isAccountGone(owner.closure, now) || !membership || !ownsProfile(organization, owner.id, membership.role)) throw ended('OWNER_GONE');
  if (!partnerAppOpen(device.app, c.get('partnerApps')) || integration?.status !== 'CONNECTED' || integration.connectedAt > device.createdAt) throw ended('APP_DISCONNECTED');

  // What the app may hold today also bounds what the device was given.
  const scopes = device.scopes.filter((s) => partnerMayHold(device.app, 'device', s));
  return {
    kind: 'session',
    organization,
    user: owner,
    session: null,
    via: null,
    scopes: [],
    writerOfRecord: await profileWriterOf(store, organization.id),
    membershipRole: membership.role,
    firmRole: null,
    access: 'member',
    device: { id: device.id, number: device.number, name: device.name, app: device.app, scopes },
  };
}

/** The device behind this request; any other caller is refused. */
export function deviceOf(c: Context<AppEnv>): DeviceIdentity {
  const auth = c.get('auth');
  if (auth?.kind !== 'session' || !auth.device) throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation takes a paired device’s token');
  return auth.device;
}

/** A device route's scope: the device's own, never its owner's. */
export function assertDeviceScope(c: Context<AppEnv>, scope: PartnerScope): DeviceIdentity {
  const device = deviceOf(c);
  if (!hasScope(device.scopes, scope as never)) throw new ApiError('INSUFFICIENT_SCOPE', `This operation requires the "${scope}" scope`, { required: scope });
  return device;
}
