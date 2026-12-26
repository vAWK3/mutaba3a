import { pathToFileURL } from 'node:url';
import { TeamClient } from '../../identity/team-client.js';
import { copyBack } from './copy-back.js';

/**
 * BAR-46: copies one business's team back into MTB3A's memberships, before it returns from TEAM to MIRROR. DRY RUN unless
 * `--apply`. Prints ids only. Run it, settle what it lists, run it again until `ready` is true, then change the source.
 *
 *   DATABASE_URL=… TEAM_SERVICE_URL=… TEAM_SERVICE_SECRET=… npm --prefix server run team:copy-back -- --only <org id> [--apply]
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Null for anything but one `--only <uuid>` and `--apply`, so a mistyped flag never runs. */
export function parseCopyBackArgs(argv: readonly string[]): { organizationId: string; apply: boolean } | null {
  let organizationId: string | null = null;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--only' && organizationId === null && UUID.test(argv[i + 1] ?? '')) organizationId = argv[++i]!;
    else return null;
  }
  return organizationId ? { organizationId, apply } : null;
}

async function main(): Promise<number> {
  const args = parseCopyBackArgs(process.argv.slice(2));
  if (!args) {
    console.error('usage: npm --prefix server run team:copy-back -- --only <org id> [--apply]');
    return 2;
  }
  const { DATABASE_URL: url, TEAM_SERVICE_URL: baseUrl, TEAM_SERVICE_SECRET: secret } = process.env;
  if (!url || !baseUrl || !secret) {
    console.error('team:copy-back: DATABASE_URL, TEAM_SERVICE_URL and TEAM_SERVICE_SECRET must be set');
    return 2;
  }
  const { PrismaLedgerStore } = await import('../../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    const result = await copyBack(store, new TeamClient({ baseUrl, app: 'mtb3a', secret }), { ...args, at: new Date() });
    console.log(JSON.stringify({ mode: args.apply ? 'apply' : 'dry-run', organizationId: args.organizationId, ...result }, null, 2));
    return result.kind === 'refused' || result.refused.length > 0 ? 1 : 0;
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
