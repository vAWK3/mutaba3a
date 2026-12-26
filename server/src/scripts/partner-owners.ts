import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { highWaterLimitsOf } from '../billing/plan-limits-store.js';
import { FREE_PLAN } from '../billing/plans.js';
import { unusableAccount } from '../identity/start-account.js';
import { TeamClient } from '../identity/team-client.js';
import { createTeamRegister, type RegisterBusinessTeam } from '../identity/team-register.js';
import { createLogger } from '../logger.js';
import type { AssignProfileOwnerRefusal, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2554 (ADR-799): the businesses an app made before it sent its person's token have no owner in MTB3A, so the Team
 * service never has them. This lists them, and gives one its owner by the person's Barmajiyat id:
 *
 *   DATABASE_URL=… npm run partner:owners                                              # the list; writes nothing
 *   DATABASE_URL=… npm run partner:owners -- --org <profileId> --uid <Barmajiyat id>            # dry run
 *   DATABASE_URL=… npm run partner:owners -- --org <profileId> --uid <Barmajiyat id> --apply    # writes, then registers it in Team
 *
 * DATABASE_URL is the Cloud SQL proxy's (`npm run db:proxy`). With TEAM_SERVICE_URL and TEAM_SERVICE_SECRET set the
 * business is registered in the Team service at once; without them the reconciler does it within 5 minutes. Idempotent:
 * a second run says the business has its owner. Output is ids and dates only, never a name, an address or a secret.
 * Who the owner is comes from the app's own records of who made the business there: the operator checks it, not this.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG = '[partner:owners]';

export interface PartnerOwnersOptions {
  /** Both or neither: neither = the list. */
  orgId?: string | undefined;
  uid?: string | undefined;
  apply: boolean;
}

export interface PartnerOwnersDeps {
  store: LedgerStore;
  /** Null = no Team service configured here. */
  registerTeam: RegisterBusinessTeam | null;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

const REFUSALS: Record<AssignProfileOwnerRefusal, string> = {
  NOT_FOUND: 'no such business',
  NOT_AN_APP_BUSINESS: 'this business is not connected to an app',
  HAS_OWNER: 'this business already has an owner',
  MALAFAT_MEMBERS: 'its members come from Malafat, which names its owner',
  HAS_API_KEY: 'it has a live API key, which a person’s own business can’t have; revoke the key first',
  OWNER_UNAVAILABLE: 'this person’s MTB3A account is disabled or closing',
};

export async function runPartnerOwners(deps: PartnerOwnersDeps, options: PartnerOwnersOptions): Promise<number> {
  const { store, out, err } = deps;
  if (!options.orgId && !options.uid) {
    if (options.apply) {
      err(`${TAG} --apply needs --org and --uid`);
      return 2;
    }
    const rows = await store.partnerProfiles.listOwnerless();
    for (const row of rows) out(`${TAG} ${row.organizationId} ${row.providers.join('+')} made ${row.createdAt.toISOString().slice(0, 10)}${row.firmOwnerUserId ? ` named owner (member) ${row.firmOwnerUserId}` : ''}`);
    out(`${TAG} ${rows.length} business(es) without an owner`);
    return 0;
  }
  if (!options.orgId || !UUID_RE.test(options.orgId) || !options.uid || options.uid.length > 128) {
    err(`${TAG} --org is the profile id (a uuid) and --uid the person’s Barmajiyat id; send both`);
    return 2;
  }
  const { orgId, uid } = options;
  const now = deps.now();
  const link = await store.barmajiyatIdentities.findByUid(uid);
  const user = link ? await store.users.getById(link.userId) : null;
  if (!user) {
    err(`${TAG} refused: no MTB3A account is connected to this Barmajiyat id; the person signs in to MTB3A with Barmajiyat once first`);
    return 1;
  }
  const [organization, freeBusinessCap] = [await store.organizations.getById(orgId), (await highWaterLimitsOf(store, now))[FREE_PLAN].businesses];
  const register = async () => {
    if (!deps.registerTeam) out(`${TAG} not registered in Team from here (no TEAM_SERVICE_URL and TEAM_SERVICE_SECRET); the reconciler does it within 5 minutes`);
    else if (await deps.registerTeam({ organizationId: orgId, uid })) out(`${TAG} registered in Team with this owner`);
    else out(`${TAG} the Team service does not have it with this owner yet; the reconciler does it within 5 minutes`);
  };
  if (organization?.ownerUserId === user.id) {
    out(`${TAG} already done: ${orgId} belongs to ${user.id}`);
    if (options.apply) await register();
    return 0;
  }
  if (unusableAccount(user, now)) {
    err(`${TAG} refused: ${REFUSALS.OWNER_UNAVAILABLE}`);
    return 1;
  }
  const result = await store.partnerProfiles.assignOwner({ organizationId: orgId, ownerUserId: user.id, freeBusinessCap, dryRun: !options.apply, at: now });
  if (result.kind === 'refused') {
    err(`${TAG} refused: ${REFUSALS[result.reason]}`);
    return 1;
  }
  out(`${TAG} ${result.kind === 'assigned' ? 'owner set' : 'would set the owner'}: ${orgId} to ${user.id}`);
  if (options.apply) await register();
  else out(`${TAG} dry run: nothing written. Add --apply to write.`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { org: { type: 'string' }, uid: { type: 'string' }, apply: { type: 'boolean', default: false } }, strict: true });
  const { DATABASE_URL: url, TEAM_SERVICE_URL: teamUrl, TEAM_SERVICE_SECRET: teamSecret } = process.env;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  const registerTeam = teamUrl && teamSecret ? createTeamRegister({ client: new TeamClient({ baseUrl: teamUrl, app: 'mtb3a', secret: teamSecret }), teams: store.businessTeams, now: () => new Date(), logger: createLogger('warn') }) : null;
  try {
    return await runPartnerOwners({ store, registerTeam, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) }, { orgId: values.org, uid: values.uid, apply: values.apply ?? false });
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
