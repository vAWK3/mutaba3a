import { PrismaClient } from '@prisma/client';
import { isSwitchableDocType, parseSwitches, SWITCHABLE_DOC_TYPES, type SwitchableDocType } from '../issuing/document-switches.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';

/**
 * MUT-2143 (epic MUT-2133, ADR-639), Basel 2026-12-18: the operator's way to set a business profile's Document types
 * switch (the owner's PATCH /v1/issuing/settings `documentTypes`, source PERSON) without being the owner. Runs against
 * the database through `npm run db:run`, like the other by-hand scripts, and writes one `issuer_details` row through the
 * store's own `setDocumentTypeSwitches` plus an audit row (ADMIN actor, action `issuing.document_types_changed`).
 *
 *   npm run db:run -- npm run document-type:switch -- --name "<profile name>"                       # read only: who matches, its switches
 *   npm run db:run -- npm run document-type:switch -- --name "<profile name>" --type DELIVERY_NOTE --on --yes
 *   (--off sets false, --clear returns the type to what MTB3A reads from the records)
 *
 * Without --yes nothing is written. Several profiles with the name, or none, writes nothing: pass --organization-id.
 * The switch only shows once DELIVERY_NOTES is on for the API (before then the rules hide the type).
 */
export interface SwitchOptions {
  name?: string;
  organizationId?: string;
  type?: string;
  value?: boolean | null;
  yes?: boolean;
}

export interface SwitchResult {
  matches: Array<{ id: string; name: string; hasIssuerDetails: boolean; switches: Partial<Record<SwitchableDocType, boolean>> }>;
  written: { organizationId: string; switches: Partial<Record<SwitchableDocType, boolean>> } | null;
}

export class SwitchScriptError extends Error {}

export async function setDocumentTypeSwitch(db: PrismaClient, options: SwitchOptions, at: Date = new Date()): Promise<SwitchResult> {
  if (!options.name && !options.organizationId) throw new SwitchScriptError('pass --name "<profile name>" or --organization-id <uuid>');
  const orgs = await db.organization.findMany({
    where: options.organizationId ? { id: options.organizationId } : { name: { equals: options.name ?? '', mode: 'insensitive' } },
    select: { id: true, name: true },
    orderBy: { createdAt: 'asc' },
    take: 10,
  });
  const details = await db.issuerDetails.findMany({ where: { organizationId: { in: orgs.map((o) => o.id) } }, select: { organizationId: true, documentTypeSwitches: true } });
  const detailsOf = new Map(details.map((d) => [d.organizationId, d.documentTypeSwitches]));
  const matches = orgs.map((o) => ({ id: o.id, name: o.name, hasIssuerDetails: detailsOf.has(o.id), switches: parseSwitches(detailsOf.get(o.id)) }));
  const { type, value } = options;
  if (value === undefined || type === undefined) return { matches, written: null };

  if (!isSwitchableDocType(type as never)) throw new SwitchScriptError(`--type is one of ${SWITCHABLE_DOC_TYPES.join(', ')}`);
  if (matches.length !== 1) throw new SwitchScriptError(matches.length === 0 ? 'no profile matches' : 'more than one profile matches: pass --organization-id');
  const target = matches[0]!;
  if (!target.hasIssuerDetails) throw new SwitchScriptError('the profile has no issuer details yet (the owner has not set up invoicing): nothing to switch');
  if (!options.yes) return { matches, written: null };

  const store = new PrismaLedgerStore(db);
  const saved = await store.issuing.setDocumentTypeSwitches(target.id, { [type as SwitchableDocType]: value }, at);
  if (!saved) throw new SwitchScriptError('the profile has no issuer details yet');
  await store.audit.append({
    organizationId: target.id,
    actorType: 'ADMIN',
    actorId: null,
    action: 'issuing.document_types_changed',
    entityType: 'issuer_details',
    entityId: target.id,
    metadata: { documentTypes: { [type]: value }, by: 'operator script' },
    requestId: null,
  });
  return { matches, written: { organizationId: target.id, switches: saved } };
}

const isMain = process.argv[1]?.endsWith('document-type-switch.ts') || process.argv[1]?.endsWith('document-type-switch.js');
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('document-type-switch: DATABASE_URL is not set (run it through `npm run db:run --`)');
    process.exit(1);
  }
  const arg = (flag: string) => {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const has = (flag: string) => process.argv.includes(flag);
  const value = has('--on') ? true : has('--off') ? false : has('--clear') ? null : undefined;
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const result = await setDocumentTypeSwitch(db, { ...(arg('--name') ? { name: arg('--name')! } : {}), ...(arg('--organization-id') ? { organizationId: arg('--organization-id')! } : {}), ...(arg('--type') ? { type: arg('--type')! } : {}), ...(value !== undefined ? { value } : {}), yes: has('--yes') });
    for (const m of result.matches) console.log(`${m.id}  ${m.name}  issuerDetails=${m.hasIssuerDetails}  switches=${JSON.stringify(m.switches)}`);
    if (result.matches.length === 0) console.log('no profile matches');
    console.log(result.written ? `written: ${JSON.stringify(result.written.switches)}` : 'nothing written');
  } catch (err) {
    if (err instanceof SwitchScriptError) {
      console.error(`document-type-switch: ${err.message}`);
      process.exitCode = 1;
    } else throw err;
  } finally {
    await db.$disconnect();
  }
}
