import { pathToFileURL } from 'node:url';
import { authLog, type AuthLogSink } from '../observability/auth-log.js';
import type { AuditEventInput, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2584 (ADR-782): the operator removes one person's Barmajiyat connection, then ends their sessions and connected
 * agents. A dry run unless `--apply`; it prints ids and counts only, never an address or a Barmajiyat id.
 *
 *   DATABASE_URL=… npm --prefix server run identity:unlink -- --user <id> [--apply]
 */
export type UnlinkArgs = { userId: string; apply: boolean };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Null for anything but `--user <uuid>` and `--apply`, so a mistyped flag never runs. */
export function parseUnlinkArgs(argv: readonly string[]): UnlinkArgs | null {
  let userId: string | null = null;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') apply = true;
    else if (argv[i] === '--user' && userId === null && UUID.test(argv[i + 1] ?? '')) userId = argv[++i]!;
    else return null;
  }
  return userId ? { userId, apply } : null;
}

export async function unlinkIdentity(store: LedgerStore, args: UnlinkArgs, at: Date, out: (line: string) => void, log?: AuthLogSink): Promise<number> {
  const { userId, apply } = args;
  const user = await store.users.getById(userId);
  if (!user) {
    out(`${userId}: no such person`);
    return 1;
  }
  const linked = await store.barmajiyatIdentities.findByUser(userId);
  if (!linked) {
    out(`${userId}: no Barmajiyat connection; nothing to do`);
    return 0;
  }
  const sessions = await store.sessions.countLiveForUser(userId, at);
  out(`${userId}: connected ${linked.linkedAt.toISOString()} by ${linked.proof}, ${sessions} live sessions`);
  if (!apply) {
    out('dry run: nothing changed. Add --apply to remove the connection and end their sessions and connected agents');
    return 0;
  }
  const memberships = await store.memberships.listByUser(userId);
  const audit = (action: string): AuditEventInput[] =>
    memberships.map((m) => ({ organizationId: m.organizationId, actorType: 'ADMIN', actorId: null, action, entityType: 'user', entityId: userId, metadata: { reason: 'operator' }, requestId: null }));
  // The connection first, so nobody signs in through it while the sessions are ending.
  if (!(await store.barmajiyatIdentities.unlink({ userId, at, audit: audit('user.identity_unlinked') }))) {
    out(`${userId}: the connection was already removed`);
    return 0;
  }
  const revoked = await store.sessions.revokeAllForUser(userId, 'operator', at);
  const agents = await store.oauth.revokeAllForUser({ userId, reason: 'operator', at, audit: audit('user.agent_disconnected') });
  if (log) authLog(log, { kind: 'identity.unlinked', userId, method: linked.proof.toLowerCase(), outcome: 'operator' });
  out(`${userId}: connection removed, ${revoked} sessions ended, ${agents} connected agents ended`);
  return 0;
}

async function main(): Promise<number> {
  const args = parseUnlinkArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!args || !url) {
    console.error(args ? 'DATABASE_URL is required' : 'usage: npm --prefix server run identity:unlink -- --user <id> [--apply]');
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    return await unlinkIdentity(store, args, new Date(), (line) => console.log(line), { info: (fields) => console.log(JSON.stringify(fields)) });
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    },
  );
}
