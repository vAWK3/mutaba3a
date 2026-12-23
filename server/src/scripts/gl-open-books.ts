import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ApiError } from '../errors.js';
import { openBooks } from '../general-ledger/service.js';
import { dealerTypeOfProfile } from '../general-ledger/reader.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1280 (epic MUT-1277): the operator opens a business profile's books during rollout. The books wait in REPLAYING for
 * MUT-1283's replay. Running it again changes nothing and says so.
 *
 *   DATABASE_URL=… npm run gl:open-books -- --org <profileId>           # dry run
 *   DATABASE_URL=… npm run gl:open-books -- --org <profileId> --apply   # writes
 *
 * DATABASE_URL is the Cloud SQL proxy's (`npm run db:proxy`). Output is ids, the template and the currency only.
 */
const TAG = '[gl:open-books]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface OpenBooksDeps {
  store: LedgerStore;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function runOpenBooks(deps: OpenBooksDeps, options: { orgId: string; apply: boolean }): Promise<number> {
  const { store, out, err } = deps;
  const organization = UUID_RE.test(options.orgId) ? await store.organizations.getById(options.orgId) : null;
  if (!organization || !isBusinessProfile(organization)) {
    err(`${TAG} --org is the id of a business profile`);
    return 2;
  }
  const { books } = await store.generalLedger.read(organization.id);
  if (books) {
    out(`${TAG} books already open on ${organization.id} (${books.status}, ${books.template}, ${books.homeCurrency})`);
    return 0;
  }
  if (!options.apply) {
    out(`${TAG} would open books on ${organization.id}: ${await dealerTypeOfProfile(store, organization.id)} template, ${organization.defaultCurrency}. Dry run: add --apply to write.`);
    return 0;
  }
  try {
    const opened = await openBooks(store, organization, { at: deps.now(), status: 'REPLAYING' });
    await store.audit.append({ organizationId: organization.id, actorType: 'ADMIN', actorId: 'script:gl:open-books', action: 'general_ledger.books_opened', entityType: 'gl_books', entityId: organization.id, metadata: { template: opened.template, homeCurrency: opened.homeCurrency }, requestId: null });
    out(`${TAG} opened books on ${organization.id} (${opened.template}, ${opened.homeCurrency}, ${opened.status})`);
    return 0;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    err(`${TAG} refused: ${error.message}`);
    return 1;
  }
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { org: { type: 'string' }, apply: { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    return await runOpenBooks({ store, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) }, { orgId: values.org ?? '', apply: values.apply ?? false });
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
