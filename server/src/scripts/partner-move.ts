import type { Prisma, PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { countFiledHours } from '../repositories/prisma-payroll-hours.js';
import { auditRows, lockOrganization } from '../repositories/prisma.js';
import { isReviewers, ReviewersBusinessError } from '../reviewers.js';

/**
 * MUT-2554 follow-up (ADR-799 d9): moves one Mthool business's connection from the profile it is on to another profile of the
 * same office. The connection row itself moves, so the tenant, its registered address and its events keep their ids.
 * Nothing else moves and nothing is deleted: a profile that already holds people or payroll is refused.
 *
 *   DATABASE_URL=… npm run partner:move -- --tenant <uuid> --from <profileId> --to <profileId>             # dry run
 *   DATABASE_URL=… npm run partner:move -- --tenant <uuid> --from <profileId> --to <profileId> --apply     # writes
 *
 * THE WAY BACK is the same command with --from and --to swapped. It is known by this script's own audit row, and only while
 * that move is the connection's last one: then `--from` may have members (they were never part of the move), but no
 * employee, payslip, Form 101 or filed month newer than the move.
 *
 * One transaction with both profiles and the connection locked. A second run says "already done". What was waiting for the
 * app's address is given up (it names the old profile), and people's sign-ins through the app for this tenant end; the
 * delegation switch is left off for the operator. Output is ids and counts only. DATABASE_URL is the Cloud SQL proxy's.
 */
const TAG = '[partner:move]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PARTNER_MOVED_ACTION = 'organization.partner_moved';
const PROVIDER = 'MTHOOL' as const;

export interface PartnerMoveOptions { tenant: string; from: string; to: string; apply: boolean }
export interface PartnerMoveDeps { db: PrismaClient; now: () => Date; out: (line: string) => void; err: (line: string) => void }

type Tx = Prisma.TransactionClient;
type Outcome =
  | { kind: 'refused'; reasons: string[] }
  | { kind: 'already' }
  | { kind: 'moved' | 'would_move'; back: boolean; webhooks: number; grants: number; stays: Record<string, number> };

/** The time of the move this one undoes: the connection's last recorded move, when it went the other way. */
async function moveUndone(tx: Tx, integrationId: string, from: string, to: string): Promise<Date | null> {
  const last = await tx.auditEvent.findFirst({ where: { action: PARTNER_MOVED_ACTION, entityId: integrationId, organizationId: from }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  const m = last?.metadata as { from?: string; to?: string; back?: boolean } | null | undefined;
  // Undoing a way back is a forward move again: it gets the full check.
  return last && m?.back === false && m.from === to && m.to === from ? last.createdAt : null;
}

/** What on `--from` would be left behind or lost. On the way back only what came after the move counts. */
async function heldBack(tx: Tx, organizationId: string, since: Date | null): Promise<string[]> {
  const at = since ? { gte: since } : undefined;
  const newer = at ? { createdAt: at } : {};
  const counts: Array<[string, number]> = [
    ['member(s)', since ? 0 : await tx.membership.count({ where: { organizationId } })],
    // Soft-deleted ones too: their history would stay behind.
    ['employee(s)', await tx.directoryEmployee.count({ where: { organizationId, ...newer } })],
    ['payroll row(s)', await tx.employeePayroll.count({ where: { organizationId, ...(at ? { employee: { createdAt: at } } : {}) } })],
    ['payslip(s)', await tx.payslip.count({ where: { organizationId, ...(at ? { uploadedAt: at } : {}) } })],
    ['Form 101 version(s)', await tx.form101Version.count({ where: { organizationId, ...newer } })],
    ['Form 101 invitation(s)', await tx.form101Invitation.count({ where: { organizationId, ...newer } })],
    ['filed month(s) of hours', await countFiledHours(tx, organizationId, since)],
    ['live MTHOOL API key(s)', await tx.apiKey.count({ where: { organizationId, provider: PROVIDER, revokedAt: null } })],
  ];
  return counts.filter(([, n]) => n > 0).map(([what, n]) => `--from has ${n} ${what}${since ? ' newer than the move' : ''}`);
}

async function move(tx: Tx, { tenant, from, to, apply }: PartnerMoveOptions, at: Date): Promise<Outcome> {
  // Always in the same order, so two runs can't wait for each other.
  for (const id of [from, to].sort()) await lockOrganization(tx, id);
  await tx.$queryRaw`SELECT "id" FROM "integrations" WHERE "provider" = ${PROVIDER}::"IntegrationProvider" AND "externalTenantId" = ${tenant} FOR UPDATE`;
  const profiles = await tx.organization.findMany({ where: { id: { in: [from, to] } }, select: { id: true, personalOwnerUserId: true, profileType: true } });
  const target = profiles.find((p) => p.id === to);
  const unknown = [from, to].filter((id) => !profiles.some((p) => p.id === id));
  if (unknown.length > 0) return { kind: 'refused', reasons: unknown.map((id) => `no such profile: ${id}`) };

  const connection = await tx.integration.findUnique({ where: { provider_externalTenantId: { provider: PROVIDER, externalTenantId: tenant } } });
  if (connection?.status === 'CONNECTED' && connection.organizationId === to) return { kind: 'already' };

  const reasons: string[] = [];
  if (!connection || connection.status !== 'CONNECTED' || connection.organizationId !== from) reasons.push('this tenant is not connected to --from');
  if (target!.personalOwnerUserId !== null || target!.profileType === 'PERSONAL') reasons.push('--to is a personal profile');
  const taken = await tx.integration.findUnique({ where: { organizationId_provider: { organizationId: to, provider: PROVIDER } }, select: { status: true } });
  if (taken) reasons.push(`--to already has an MTHOOL connection (${taken.status})`);
  const undone = connection ? await moveUndone(tx, connection.id, from, to) : null;
  reasons.push(...(await heldBack(tx, from, undone)));
  if (reasons.length > 0) return { kind: 'refused', reasons };

  const waiting = { integrationId: connection!.id, deliveredAt: null, deadAt: null };
  const grantsOf = { tenantId: tenant, revokedAt: null, client: { provider: PROVIDER } };
  const stays = {
    'ledger event(s)': await tx.glPartnerEvent.count({ where: { organizationId: from, provider: PROVIDER } }),
    'add-on(s) the app switched on': await tx.profileEntitlement.count({ where: { organizationId: from, sourceProvider: PROVIDER, revokedAt: null } }),
  };
  const back = undone !== null;
  if (!apply) return { kind: 'would_move', back, webhooks: await tx.partnerEvent.count({ where: waiting }), grants: await tx.oAuthGrant.count({ where: grantsOf }), stays };

  const webhooks = (await tx.partnerEvent.updateMany({ where: waiting, data: { deadAt: at, nextAttemptAt: null, lastError: 'moved' } })).count;
  const grants = (await tx.oAuthGrant.updateMany({ where: grantsOf, data: { revokedAt: at, revokedReason: 'integration_disconnected' } })).count;
  await tx.integration.update({ where: { id: connection!.id }, data: { organizationId: to, connectedAt: at, delegationEnabledAt: null, delegationEnabledBy: null } });
  const audit = (organizationId: string) => ({ organizationId, actorType: 'ADMIN' as const, actorId: null, action: PARTNER_MOVED_ACTION, entityType: 'integration', entityId: connection!.id, metadata: { provider: PROVIDER, from, to, back, webhooksClosed: webhooks, grantsEnded: grants }, requestId: null });
  await tx.auditEvent.createMany({ data: auditRows([audit(from), audit(to)], at) });
  return { kind: 'moved', back, webhooks, grants, stays };
}

export async function runPartnerMove({ db, now, out, err }: PartnerMoveDeps, given: PartnerMoveOptions): Promise<number> {
  const options = { ...given, from: given.from.toLowerCase(), to: given.to.toLowerCase() };
  const { tenant, from, to } = options;
  if (![tenant, from, to].every((id) => UUID_RE.test(id))) {
    err(`${TAG} --tenant, --from and --to are uuids; send all three`);
    return 2;
  }
  // MUT-2860: the store reviewers' business is not re-linked.
  if (isReviewers(from) || isReviewers(to)) {
    err(`${TAG} refused: ${new ReviewersBusinessError().message}`);
    return 1;
  }
  if (from === to) {
    err(`${TAG} --from and --to are the same profile`);
    return 2;
  }
  const result = await db.$transaction((tx) => move(tx, options, now()), { timeout: 30_000 });
  if (result.kind === 'refused') {
    for (const reason of result.reasons) err(`${TAG} refused: ${reason}`);
    return 1;
  }
  if (result.kind === 'already') {
    out(`${TAG} already done: MTHOOL tenant ${tenant} is on ${to}`);
    return 0;
  }
  const would = result.kind === 'would_move';
  out(`${TAG} ${would ? 'would move' : 'moved'}${result.back ? ' back' : ''}: MTHOOL tenant ${tenant} from ${from} to ${to}`);
  out(`${TAG} ${result.webhooks} waiting notice(s) ${would ? 'would be closed' : 'closed'}, ${result.grants} sign-in grant(s) ${would ? 'would end' : 'ended'}, delegation ${would ? 'would be ' : ''}off`);
  for (const [what, n] of Object.entries(result.stays)) if (n > 0) out(`${TAG} stays on ${from}: ${n} ${what}`);
  if (would) out(`${TAG} dry run: nothing written. Add --apply to write.`);
  else out(`${TAG} the way back: --tenant ${tenant} --from ${to} --to ${from} --apply`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { tenant: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, apply: { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    return await runPartnerMove({ db, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) }, { tenant: values.tenant ?? '', from: values.from ?? '', to: values.to ?? '', apply: values.apply });
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
