import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { JobRunner } from '../background/runner.js';
import { ApiError } from '../errors.js';
import type { FxHistoryDeps } from '../fx-history.js';
import { dryRunReplay } from '../general-ledger/replay/dry-run.js';
import { replayHandler, startReplay } from '../general-ledger/replay/job.js';
import { openBooks } from '../general-ledger/service.js';
import { formatMoney, type Currency } from '../money.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1283 (epic MUT-1277): the operator opens a business profile's books with its history. Runbook:
 * docs/operations/general-ledger-replay.md.
 *
 *   DATABASE_URL=… npm run gl:replay -- --org <profileId> --dry-run   # reads and reports, writes nothing
 *   DATABASE_URL=… npm run gl:replay -- --org <profileId>             # opens the books and brings the history in
 *
 * It works the same job the server's Scheduler does, so stopping it loses nothing: the server goes on from there, and so
 * does running this again. On books already open it changes nothing. DATABASE_URL is the Cloud SQL proxy's.
 */
const TAG = '[gl:replay]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReplayCliDeps {
  store: LedgerStore;
  fx: Pick<FxHistoryDeps, 'url' | 'timeoutMs' | 'fetch'> | null;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function runReplay(deps: ReplayCliDeps, options: { orgId: string; dryRun: boolean }): Promise<number> {
  const { store, out, err, now } = deps;
  const organization = UUID_RE.test(options.orgId) ? await store.organizations.getById(options.orgId) : null;
  if (!organization || !isBusinessProfile(organization)) {
    err(`${TAG} --org is the id of a business profile`);
    return 2;
  }
  const { books } = await store.generalLedger.read(organization.id);
  try {
    if (options.dryRun) {
      const plan = await dryRunReplay(store, organization, now());
      const money = (minor: bigint) => formatMoney({ minor, currency: plan.homeCurrency as Currency });
      out(`${TAG} dry run on ${organization.id}: ${plan.template} chart, ${plan.homeCurrency}, books from ${plan.openingDate}`);
      out(`${TAG} records: ${Object.entries(plan.records).map(([type, n]) => `${type} ${n}`).join(', ') || 'none'}`);
      out(`${TAG} entries: ${plan.entries}, the opening one with ${plan.openingLines} lines`);
      for (const a of plan.accounts) out(`${TAG}   ${a.code} ${a.name}: debit ${money(a.debitMinor)}, credit ${money(a.creditMinor)}`);
      if (plan.daysWithoutRate.length > 0) out(`${TAG} days whose exchange rate the run fetches first: ${plan.daysWithoutRate.join(', ')}`);
      for (const [reason, refs] of [['no exchange rate stored', plan.withoutRate], ['refused by its posting rule', plan.refused]] as const) for (const { type, id } of refs) out(`${TAG} left out, ${reason}: ${type} ${id}`);
      out(`${TAG} nothing was written`);
      return 0;
    }
    if (books && !books.openingDate) {
      err(`${TAG} these books were opened with no history; there is nothing to bring in`);
      return 1;
    }
    if (!books) {
      const opened = await openBooks(store, organization, { at: now(), status: 'REPLAYING' });
      await store.audit.append({ organizationId: organization.id, actorType: 'ADMIN', actorId: 'script:gl:replay', action: 'general_ledger.books_opened', entityType: 'gl_books', entityId: organization.id, metadata: { template: opened.template, homeCurrency: opened.homeCurrency }, requestId: null });
      out(`${TAG} opened books on ${organization.id} (${opened.template}, ${opened.homeCurrency}, from ${opened.openingDate})`);
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    err(`${TAG} refused: ${error.message}`);
    return 1;
  }
  const { job } = await startReplay(store, organization.id, now());
  const quiet = { info: () => {}, warn: (named: object, message?: string) => err(`${TAG} ${message ?? ''} ${JSON.stringify(named)}`), error: (named: object, message?: string) => err(`${TAG} ${message ?? ''} ${JSON.stringify(named)}`) };
  const runner = new JobRunner({ store, handlers: { gl_replay: { ...replayHandler({ store, logger: quiet as never, fx: deps.fx }), concurrency: Number.MAX_SAFE_INTEGER } }, now, logger: quiet as never });
  await runner.run({ until: new Date(now().getTime() + 6 * 3_600_000), id: job.id });
  const after = await store.backgroundJobs.latest(organization.id, 'gl_replay');
  out(`${TAG} ${after?.status ?? 'UNKNOWN'}: ${JSON.stringify(after?.progress ?? {})}`);
  if (after?.status === 'DONE') return 0;
  err(`${TAG} not finished; run it again, or leave it to the server`);
  return 1;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { org: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const [{ PrismaLedgerStore }, { prismaPosting }] = await Promise.all([import('../repositories/prisma.js'), import('../repositories/prisma-gl-posting.js')]);
  const store = PrismaLedgerStore.connect(url, { posting: prismaPosting });
  try {
    return await runReplay(
      { store, fx: { url: process.env.FX_RATES_URL ?? 'https://api.frankfurter.dev/v1/latest', timeoutMs: 10_000 }, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) },
      { orgId: values.org ?? '', dryRun: values['dry-run'] ?? false },
    );
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
