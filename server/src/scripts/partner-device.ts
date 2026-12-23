import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ApiError } from '../errors.js';
import { profileOwnerOf } from '../personal-profile.js';
import { revokeDevice, startPairing } from '../platform/devices/service.js';
import { INTEGRATION_PROVIDERS } from '../platform/partner-apps.js';
import type { IntegrationProvider, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1176: the operator pairs, lists and ends a partner app's devices at the owner's request, until the owner has a
 * screen for it (MUT-1291). The same service as the owner's routes: the profile must be connected to the app
 * (`npm run partner:connect`), the device acts as the profile's owner, and their two-step rule still holds on every call.
 *
 *   npm run partner:device -- pair --profile <id> --name "Counter" [--app SONDOK] [--scopes issuing:device,entitlements:read]
 *   npm run partner:device -- list --profile <id>
 *   npm run partner:device -- revoke --profile <id> --device <id>
 *
 * DATABASE_URL is the Cloud SQL proxy's (`npm run db:proxy`); pairing also needs the server's own SESSION_TOKEN_PEPPER,
 * API_KEY_ENVIRONMENT and PARTNER_APPS. It prints the code once: read it to the owner, it works for 10 minutes.
 */
const TAG = '[partner:device]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PartnerDeviceCliDeps {
  store: LedgerStore;
  pepper: string | undefined;
  environment: string | undefined;
  partnerApps: boolean;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function runPartnerDeviceCli(argv: string[], deps: PartnerDeviceCliDeps): Promise<number> {
  const { store, out, err } = deps;
  const [command, ...rest] = argv;
  const { values } = parseArgs({ args: rest, options: { profile: { type: 'string' }, name: { type: 'string' }, app: { type: 'string', default: 'SONDOK' }, scopes: { type: 'string' }, device: { type: 'string' } }, strict: true });
  const organization = values.profile && UUID_RE.test(values.profile) ? await store.organizations.getById(values.profile) : null;
  if (!organization) {
    err(`${TAG} --profile is an existing profile's id`);
    return 2;
  }
  const at = deps.now();
  const actor = { actorType: 'ADMIN' as const, actorId: 'script:partner:device', requestId: null };
  try {
    if (command === 'list') {
      for (const d of await store.partnerDevices.list(organization.id)) out(`${d.number}  ${d.id}  ${d.app}  ${d.status}  ${d.name}  last used ${d.lastUsedAt?.toISOString() ?? 'never'}`);
      return 0;
    }
    if (command === 'revoke') {
      if (!values.device || !UUID_RE.test(values.device)) {
        err(`${TAG} --device is the device's id (list shows it)`);
        return 2;
      }
      const { changed } = await revokeDevice({ store }, { organizationId: organization.id, deviceId: values.device, byUserId: null, actor, at });
      out(`${TAG} ${changed ? 'ended' : 'already ended'}`);
      return 0;
    }
    if (command === 'pair') {
      const app = INTEGRATION_PROVIDERS.find((p): p is IntegrationProvider => p === values.app);
      const owner = profileOwnerOf(organization);
      if (!app || !values.name?.trim() || values.name.trim().length > 60) {
        err(`${TAG} pair needs --name (up to 60 characters); --app is one of ${INTEGRATION_PROVIDERS.join(', ')}`);
        return 2;
      }
      if (!deps.pepper || (deps.environment !== 'live' && deps.environment !== 'test')) {
        err(`${TAG} SESSION_TOKEN_PEPPER and API_KEY_ENVIRONMENT must be the server's own`);
        return 2;
      }
      if (!owner) {
        err(`${TAG} this profile has no owner for the device to act as`);
        return 1;
      }
      const { device, code } = await startPairing(
        { store, pepper: deps.pepper, environment: deps.environment, partnerApps: deps.partnerApps },
        { organizationId: organization.id, app, name: values.name.trim(), scopes: values.scopes?.split(',').map((s) => s.trim()), pairedByUserId: owner, actor, at },
      );
      out(`${TAG} device ${device.number} (${device.id})`);
      out(`${TAG} code ${code}, until ${device.codeExpiresAt.toISOString()}`);
      return 0;
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    err(`${TAG} refused: ${error.message}`);
    return 1;
  }
  err('Usage: partner:device -- pair|list|revoke --profile <id> [options]');
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    process.exit(2);
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  const code = await runPartnerDeviceCli(process.argv.slice(2), {
    store,
    pepper: process.env.SESSION_TOKEN_PEPPER,
    environment: process.env.API_KEY_ENVIRONMENT,
    partnerApps: process.env.PARTNER_APPS === 'true',
    now: () => new Date(),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
  await store.disconnect();
  process.exit(code);
}
