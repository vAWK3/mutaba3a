import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from '@hono/zod-openapi';
import { defaultBusinessBrand } from '../business-brand/defaults.js';
import { BrandPageLayoutInputSchema } from '../business-brand/page-layout.js';
import type { BrandPageLayout, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2298 (epic MUT-2105, ADR-700 d7; MAL-1704's prerequisite): the one-time copy of a Malafat firm's page layout into
 * its business profile, so the firm's MTB3A documents match its Malafat ones. Never through a partner write.
 *
 *   DATABASE_URL=… npm run brand:import-layout -- --profile <profileId> --layout <file.json>           # dry run: per key, now | writes
 *   DATABASE_URL=… npm run brand:import-layout -- --profile <profileId> --layout <file.json> --apply   # Basel reviewed it: writes
 *
 * The file is the whole layout as Malafat holds it (BrandPageLayout's keys). The bounds of an MTB3A save apply; the font
 * names are kept as Malafat wrote them (the renderer maps them to a family, `familyOf`). It writes with
 * `pageLayoutCustomised` true, moves the business identity version (Malafat hears `business_identity.changed`) and
 * audits `business_brand.layout_imported` (key names only).
 */
const TAG = '[import-page-layout]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Malafat's layout: MTB3A's bounds and steps, its own font names. */
export const ImportedPageLayoutSchema = BrandPageLayoutInputSchema.extend({ bodyFont: z.string().trim().min(1).max(100), headingFont: z.string().trim().min(1).max(100) });

const KEYS = ['pageSize', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'bodyFont', 'headingFont', 'baseFontSize', 'lineHeight', 'headingScale'] as const satisfies readonly (keyof BrandPageLayout)[];

export interface ImportPageLayoutDeps {
  store: Pick<LedgerStore, 'businessBrand' | 'issuing' | 'organizations' | 'audit'>;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export async function runImportPageLayout(deps: ImportPageLayoutDeps, options: { profileId: string; layout: unknown; apply: boolean }): Promise<number> {
  const { store, out, err } = deps;
  if (!UUID_RE.test(options.profileId)) {
    err(`${TAG} --profile is the profile's uuid`);
    return 2;
  }
  const parsed = ImportedPageLayoutSchema.safeParse(options.layout);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) err(`${TAG} ${issue.path.join('.') || 'layout'}: ${issue.message}`);
    return 2;
  }
  const organization = await store.organizations.getById(options.profileId);
  if (!organization) {
    err(`${TAG} no profile ${options.profileId}`);
    return 1;
  }
  const [stored, issuer] = await Promise.all([store.businessBrand.get(organization.id), store.issuing.getIssuer(organization.id)]);
  const brand = stored ?? defaultBusinessBrand(organization.id, issuer?.defaultLanguage ?? null);
  const layout: BrandPageLayout = parsed.data;
  const changed = KEYS.filter((key) => brand.pageLayout[key] !== layout[key]);
  out(`${TAG} key | now | writes`);
  for (const key of KEYS) out(`${TAG} ${key} | ${JSON.stringify(brand.pageLayout[key])} | ${JSON.stringify(layout[key])}`);
  out(`${TAG} customised | ${brand.pageLayoutCustomised} | true`);
  if (!options.apply) {
    out(`${TAG} dry run: nothing written. Add --apply to write.`);
    return 0;
  }

  const audit = [{ organizationId: organization.id, actorType: 'SYSTEM' as const, actorId: null, action: 'business_brand.layout_imported', entityType: 'business_brand', entityId: organization.id, metadata: { fields: changed }, requestId: null }];
  const saved = await store.businessBrand.save({ brand: { ...brand, pageLayout: layout, pageLayoutCustomised: true }, expectedVersion: brand.version, at: deps.now(), audit });
  if (saved.kind === 'stale') {
    err(`${TAG} the brand changed while the import ran: run it again`);
    return 1;
  }
  out(`${TAG} imported ${changed.length} key(s)${changed.length ? `: ${changed.join(', ')}` : ''}; the layout is customised`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { profile: { type: 'string' }, layout: { type: 'string' }, apply: { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  if (!values.layout) {
    console.error(`${TAG} --layout <file.json> is required`);
    return 2;
  }
  let layout: unknown;
  try {
    layout = JSON.parse(readFileSync(values.layout, 'utf8'));
  } catch (e) {
    console.error(`${TAG} ${values.layout}: ${(e as Error).message}`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    return await runImportPageLayout({ store, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) }, { profileId: values.profile ?? '', layout, apply: values.apply ?? false });
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
