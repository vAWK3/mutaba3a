import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { defaultBusinessBrand } from '../business-brand/defaults.js';
import { LETTERHEAD_STYLES } from '../issuing/malafat-brand.js';
import { DOCUMENT_STYLES } from '../issuing/types.js';
import type { BrandLocale, BrandPackRecord, BusinessBrandLocaleRecord, BusinessBrandRecord, IssuerDetailsInput, IssuerDetailsRecord, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-1883 (ADR-542 d5, Basel's answer 2026-12-17): the one-time import of a firm's brand pack (the retired push's copy,
 * only Sader's in production) into the business profile. Run right after the API deploy (before-release.md):
 *
 *   DATABASE_URL=… npm run brand:import -- --profile <profileId>           # dry run: per field, pack | now | writes
 *   DATABASE_URL=… npm run brand:import -- --profile <profileId> --apply   # Basel reviewed it: writes
 *
 * It writes what the next document prints today (the pack over the details, as `brandedIssuer` lays it): phone, email,
 * website, footer, letterhead style (Malafat's style map, D2) and signer into the issuer details through `putIssuer`
 * (with their version), and the pack's name and address per language into the brand's locales (taglines kept). Then it
 * keeps the pack's "Fix in Malafat" link templates on the firm's Malafat connection (`integrations.malafatFixLinks`) and
 * deletes the pack and its locales, which ends the overlay and opens portal branding writes (no more
 * BRAND_IMPORT_PENDING). Audited `issuer_details.brand_imported` (field names only). The images are already in the
 * issuer's own slots (MUT-1740 wrote them there): nothing moves for them. Output is the firm's own branding (its name,
 * contacts, footer): run it only on the operator's machine.
 */
const TAG = '[import-brand-pack]';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ISSUER_FIELDS = ['phone', 'email', 'website', 'footerNote', 'documentStyle', 'signerName'] as const;
type IssuerField = (typeof ISSUER_FIELDS)[number];

export interface ImportRow {
  field: string;
  pack: string | null;
  current: string | null;
  writes: string | null;
}

export interface BrandImportPlan {
  issuer: ImportRow[];
  locales: ImportRow[];
  /** The issuer fields to write (only those that differ). */
  issuerWrites: Partial<Pick<IssuerDetailsRecord, IssuerField>>;
  /** The brand's locales after the import. */
  nextLocales: BusinessBrandLocaleRecord[];
  localesChanged: boolean;
}

/** D2: Malafat's style names to MTB3A's; a stored MTB3A style stays; anything else keeps the profile's own (null). */
export function importedStyle(style: string | null): string | null {
  if (!style) return null;
  if ((DOCUMENT_STYLES as readonly string[]).includes(style)) return style;
  return LETTERHEAD_STYLES[style] ?? null;
}

/** What the import writes, field by field: the pack's value where the pack printed it, else what the profile has. */
export function planBrandImport(pack: BrandPackRecord, issuer: IssuerDetailsRecord | null, brand: BusinessBrandRecord): BrandImportPlan {
  const printed: Record<IssuerField, { pack: string | null; writes: string | null }> = {
    phone: { pack: pack.phone, writes: pack.phone },
    email: { pack: pack.email, writes: pack.email },
    website: { pack: pack.website, writes: pack.website },
    footerNote: { pack: pack.footerNote, writes: pack.footerNote },
    documentStyle: { pack: pack.documentStyle, writes: importedStyle(pack.documentStyle) ?? issuer?.documentStyle ?? null },
    signerName: { pack: pack.signatoryName, writes: pack.signatoryName ?? issuer?.signerName ?? null },
  };
  const issuerRows = ISSUER_FIELDS.map((field) => ({ field, pack: printed[field].pack, current: issuer ? (issuer[field] ?? null) : null, writes: issuer ? printed[field].writes : null }));
  const issuerWrites: BrandImportPlan['issuerWrites'] = {};
  if (issuer) for (const row of issuerRows) if (row.writes !== row.current && !(row.field === 'documentStyle' && row.writes === null)) Object.assign(issuerWrites, { [row.field]: row.writes });

  const localeRows: ImportRow[] = [];
  const nextLocales: BusinessBrandLocaleRecord[] = [];
  for (const locale of ['ar', 'en', 'he'] as BrandLocale[]) {
    const fromPack = pack.locales.find((l) => l.locale === locale);
    const now = brand.locales.find((l) => l.locale === locale);
    const firmName = fromPack?.firmName ?? now?.firmName ?? null;
    const address = fromPack?.address ?? now?.address ?? null;
    if (fromPack) {
      localeRows.push({ field: `locales.${locale}.firmName`, pack: fromPack.firmName, current: now?.firmName ?? null, writes: firmName });
      localeRows.push({ field: `locales.${locale}.address`, pack: fromPack.address, current: now?.address ?? null, writes: address });
    }
    if (firmName || address || now?.tagline) nextLocales.push({ locale, firmName, address, tagline: now?.tagline ?? null });
  }
  const localesChanged = localeRows.some((r) => r.writes !== r.current);
  return { issuer: issuerRows, locales: localeRows, issuerWrites, nextLocales, localesChanged };
}

export interface ImportBrandPackDeps {
  store: Pick<LedgerStore, 'brandPacks' | 'issuing' | 'businessBrand' | 'audit' | 'organizations' | 'integrations'>;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

const shown = (v: string | null) => (v === null ? '—' : JSON.stringify(v));

export async function runImportBrandPack(deps: ImportBrandPackDeps, options: { profileId: string; apply: boolean }): Promise<number> {
  const { store, out, err } = deps;
  if (!UUID_RE.test(options.profileId)) {
    err(`${TAG} --profile is the profile's uuid`);
    return 2;
  }
  const organization = await store.organizations.getById(options.profileId);
  if (!organization) {
    err(`${TAG} no profile ${options.profileId}`);
    return 1;
  }
  const pack = await store.brandPacks.get(organization.id);
  if (!pack) {
    out(`${TAG} no brand pack kept for ${organization.id}: nothing to import`);
    return 0;
  }
  const [issuer, stored] = await Promise.all([store.issuing.getIssuer(organization.id), store.businessBrand.get(organization.id)]);
  const brand = stored ?? defaultBusinessBrand(organization.id, issuer?.defaultLanguage ?? null);
  const plan = planBrandImport(pack, issuer, brand);
  if (!issuer) out(`${TAG} the profile has no issuer details: the contacts, footer, style and signer are not written`);
  out(`${TAG} field | pack | now | writes`);
  for (const row of [...plan.issuer, ...plan.locales]) out(`${TAG} ${row.field} | ${shown(row.pack)} | ${shown(row.current)} | ${shown(row.writes)}`);
  if (!options.apply) {
    out(`${TAG} dry run: nothing written. Add --apply to write and delete the pack.`);
    return 0;
  }

  const at = deps.now();
  const fields = [...Object.keys(plan.issuerWrites), ...(plan.localesChanged ? ['locales'] : [])];
  if (issuer && Object.keys(plan.issuerWrites).length > 0) {
    const input: IssuerDetailsInput & Partial<Pick<IssuerDetailsRecord, 'organizationId' | 'version' | 'createdAt' | 'updatedAt'>> = { ...issuer, ...plan.issuerWrites };
    for (const key of ['organizationId', 'version', 'createdAt', 'updatedAt'] as const) delete input[key];
    const result = await store.issuing.putIssuer(organization.id, input, issuer.version, at);
    if (result.kind !== 'updated') {
      err(`${TAG} the issuer details changed while the import ran (${result.kind}): run it again`);
      return 1;
    }
  }
  if (plan.localesChanged) {
    const saved = await store.businessBrand.save({ brand: { ...brand, locales: plan.nextLocales }, expectedVersion: brand.version, at, audit: [] });
    if (saved.kind === 'stale') {
      err(`${TAG} the brand changed while the import ran: run it again`);
      return 1;
    }
  } else if (fields.length > 0) {
    await store.businessBrand.changed(organization.id, at);
  }
  // Malafat's "Fix in Malafat" templates outlive the pack, on the firm's Malafat connection (its invoicing items keep their link).
  const connection = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
  if (connection) await store.integrations.setFixLinks({ id: connection.id, links: pack.links, at });
  else out(`${TAG} no Malafat connection: its link templates are not kept`);
  await store.audit.append({ organizationId: organization.id, actorType: 'SYSTEM', actorId: null, action: 'issuer_details.brand_imported', entityType: 'issuer_details', entityId: organization.id, metadata: { fields, packVersion: pack.version.toISOString() }, requestId: null });
  await store.brandPacks.remove(organization.id);
  out(`${TAG} imported ${fields.length} field(s)${fields.length ? `: ${fields.join(', ')}` : ''}; the brand pack is deleted`);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { profile: { type: 'string' }, apply: { type: 'boolean', default: false } }, strict: true });
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    return await runImportBrandPack({ store, now: () => new Date(), out: (l) => console.log(l), err: (l) => console.error(l) }, { profileId: values.profile ?? '', apply: values.apply ?? false });
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
