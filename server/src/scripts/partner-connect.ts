import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ApiError } from '../errors.js';
import { malafatDelegationActions } from '../operator/actions/malafatDelegation.js';
import { PARTNER_APPS, partnerAppOpen } from '../platform/partner-apps.js';
import { partnerConnectionActions } from '../operator/actions/partnerConnection.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import type { IntegrationProvider, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1881 (ADR-547 d2): the operator's CLI that connects an EXISTING profile (Sader's, owned by a person, Malafat-fed) to
 * the tenant id the operator chooses in a partner app, and optionally flips the per-firm delegation switch. The same
 * actions as the operator routes (PUT /v1/operator/organizations/{id}/integrations/{provider} and its /delegation), so the
 * audit rows (`organization.partner_connected`, `organization.partner_delegation_enabled|disabled`) and every refusal are
 * the same: a Personal profile, a tenant another profile holds, a different tenant already connected.
 *
 *   DATABASE_URL=… npm run partner:connect -- --org <profileId> --provider MTHOOL --tenant <uuid> [--delegation on|off]           # dry run
 *   DATABASE_URL=… npm run partner:connect -- --org <profileId> --provider MTHOOL --tenant <uuid> [--delegation on|off] --apply   # writes
 *
 *   … --provider DOCS --org <profileId> --tenant <the same profileId>            connects Makhzan, which knows a business by its profile id
 *   … --provider DOCS --org <profileId> --disconnect [--apply]                   ends it (MUT-1843; only DOCS: the others end their own)
 *
 * DATABASE_URL is the Cloud SQL proxy's (`npm run db:proxy`). Idempotent: running it again changes nothing and says so.
 * Output is ids and states only: the script never reads or prints a service token, a key or an address.
 */
export const PARTNER_PROVIDERS = ['MTHOOL', 'MALAFAT', 'SONDOK', 'DOCS'] as const satisfies readonly IntegrationProvider[];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG = '[partner:connect]';

export interface PartnerConnectOptions {
  orgId: string;
  provider: IntegrationProvider;
  tenantId: string;
  /** null = leave the switch as it is. */
  delegation: 'on' | 'off' | null;
  /** MUT-1843: end the connection instead of making it; `tenantId` is not read. */
  disconnect?: boolean;
  apply: boolean;
}

export interface PartnerConnectDeps {
  store: LedgerStore;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function runPartnerConnect(deps: PartnerConnectDeps, options: PartnerConnectOptions): Promise<number> {
  const { out, err } = deps;
  if (!UUID_RE.test(options.orgId) || (!options.disconnect && !UUID_RE.test(options.tenantId)) || !(PARTNER_PROVIDERS as readonly string[]).includes(options.provider)) {
    err(`${TAG} --org and --tenant are uuids and --provider is one of ${PARTNER_PROVIDERS.join(', ')}`);
    return 2;
  }
  const ctx: ActionContext = { actor: TOKEN_ACTOR, at: deps.now(), requestId: null, requestUrl: 'script:partner:connect' };
  const connection = partnerConnectionActions({ store: deps.store });
  const delegation = malafatDelegationActions({ store: deps.store });
  const label = `${options.provider} tenant ${options.tenantId} on profile ${options.orgId}`;
  try {
    if (options.disconnect) {
      const { outcome } = await connection.inspectDisconnect(options.orgId, options.provider);
      if (outcome === 'unchanged') out(`${TAG} already disconnected: ${options.provider} on profile ${options.orgId}`);
      else out(`${TAG} ${options.apply ? 'disconnecting' : 'would disconnect'}: ${options.provider} on profile ${options.orgId}`);
      if (options.apply && outcome !== 'unchanged') {
        await connection.disconnect(options.orgId, options.provider, ctx);
        out(`${TAG} disconnected; what the profile was granted stays`);
      }
      if (!options.apply) out(`${TAG} dry run: nothing written. Add --apply to write.`);
      return 0;
    }
    const { outcome, integration } = await connection.inspect(options.orgId, options.provider, { externalTenantId: options.tenantId });
    if (outcome === 'unchanged') out(`${TAG} already connected: ${label}`);
    else out(`${TAG} ${options.apply ? 'connecting' : 'would connect'}${outcome === 'reconnect' ? ' (again, it was disconnected)' : ''}: ${label}`);
    if (options.apply && outcome !== 'unchanged') {
      await connection.connect(options.orgId, options.provider, { externalTenantId: options.tenantId, displayName: options.provider === 'MALAFAT' ? 'MALAFAT' : PARTNER_APPS[options.provider].label }, ctx);
      out(`${TAG} connected`);
    }
    if (options.delegation) {
      const want = options.delegation === 'on';
      const on = outcome === 'unchanged' ? Boolean(integration?.delegationEnabledAt) : false;
      if (on === want) out(`${TAG} delegation already ${options.delegation}`);
      else if (!options.apply) out(`${TAG} would turn delegation ${options.delegation}${want ? '' : ' (every delegated grant for this tenant ends)'}`);
      else {
        const result = await delegation.set(options.orgId, want, ctx, undefined, options.provider);
        out(`${TAG} delegation ${options.delegation}${want ? '' : `, ${result.grantsRevoked} grant(s) ended`}`);
      }
    }
  } catch (error) {
    if (error instanceof ApiError) {
      err(`${TAG} refused: ${error.message}`);
      return 1;
    }
    throw error;
  }
  if (!options.apply) out(`${TAG} dry run: nothing written. Add --apply to write.`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { org: { type: 'string' }, provider: { type: 'string' }, tenant: { type: 'string' }, delegation: { type: 'string' }, disconnect: { type: 'boolean', default: false }, apply: { type: 'boolean', default: false } }, strict: true });
  if (values.delegation !== undefined && values.delegation !== 'on' && values.delegation !== 'off') {
    console.error(`${TAG} --delegation is on or off`);
    return 2;
  }
  if (values.provider && (PARTNER_PROVIDERS as readonly string[]).includes(values.provider) && !partnerAppOpen(values.provider as IntegrationProvider, process.env.PARTNER_APPS === 'true')) {
    console.error(`${TAG} ${values.provider} is not open on this server: PARTNER_APPS is off (set PARTNER_APPS=true here once the API has it)`);
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  return runPartnerConnect(
    { store, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) },
    { orgId: values.org ?? '', provider: (values.provider ?? '') as IntegrationProvider, tenantId: values.tenant ?? '', delegation: (values.delegation as 'on' | 'off' | undefined) ?? null, disconnect: values.disconnect ?? false, apply: values.apply ?? false },
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
