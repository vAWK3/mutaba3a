import type { Prisma, PrismaClient } from '@prisma/client';
import { brandPackChanges } from '../issuing/malafat-brand.js';
import { SIGN_IMAGE_SLOT } from '../issuing/types.js';
import type { AuditEventInput, BrandLocale, BrandPackRecord, BrandPackRepository } from './ports.js';

type PackRow = Prisma.IssuerBrandPackGetPayload<object>;
type LocaleRow = Prisma.IssuerBrandLocaleGetPayload<object>;

const toPack = (row: PackRow, locales: LocaleRow[]): BrandPackRecord => ({
  organizationId: row.organizationId,
  version: row.version,
  firmName: row.firmName,
  address: row.address,
  phone: row.phone,
  email: row.email,
  website: row.website,
  footerNote: row.footerNote,
  footerTooLong: row.footerTooLong,
  documentStyle: row.documentStyle,
  signatoryName: row.signatoryName,
  links: row.links as BrandPackRecord['links'],
  locales: locales.map((l) => ({ locale: l.locale as BrandLocale, firmName: l.firmName, address: l.address })),
  updatedAt: row.updatedAt,
});

/** MUT-1740 (ADR-513 d5): Malafat's brand packs in Postgres (`auditRows` from prisma.ts). */
export function prismaBrandPacks(db: () => PrismaClient, auditRows: (events: AuditEventInput[], at: Date) => Prisma.AuditEventCreateManyInput[]): BrandPackRepository {
  return {
    get: async (organizationId) => {
      const [row, locales] = await Promise.all([db().issuerBrandPack.findUnique({ where: { organizationId } }), db().issuerBrandLocale.findMany({ where: { organizationId }, orderBy: { locale: 'asc' } })]);
      return row ? toPack(row, locales) : null;
    },
    apply: ({ pack, images, at, audit }) =>
      db().$transaction(async (tx) => {
        const organizationId = pack.organizationId;
        // One push at a time per firm: the row lock orders racing pushes, so the newer version always wins.
        await tx.$queryRaw`SELECT 1 FROM "issuer_brand_packs" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const beforeRow = await tx.issuerBrandPack.findUnique({ where: { organizationId } });
        if (beforeRow && pack.version.getTime() <= beforeRow.version.getTime()) return { applied: false as const };
        const before = beforeRow ? toPack(beforeRow, await tx.issuerBrandLocale.findMany({ where: { organizationId } })) : null;
        const setup = await tx.issuingSetup.findUnique({ where: { organizationId } });
        const changed: Array<'logo' | 'signature' | 'stamp'> = [];
        const slots: Record<string, string | null> = {};
        for (const slot of ['logo', 'signature', 'stamp'] as const) {
          const image = images[slot];
          const column = slot === 'logo' ? 'logoId' : SIGN_IMAGE_SLOT[slot];
          const currentId = (setup?.[column as keyof typeof setup] as string | null | undefined) ?? null;
          const was = currentId ? (slot === 'logo' ? await tx.issuerLogo.findUnique({ where: { id: currentId } }) : await tx.issuerSignImage.findUnique({ where: { id: currentId } })) : null;
          if (image === null) {
            if (was) changed.push(slot);
            slots[column] = null;
            continue;
          }
          if (was?.sha256 === image.sha256) continue;
          changed.push(slot);
          const data = { organizationId, contentType: image.contentType, bytes: Buffer.from(image.bytes), sha256: image.sha256, createdAt: at };
          const row = slot === 'logo' ? await tx.issuerLogo.create({ data }) : await tx.issuerSignImage.create({ data: { ...data, kind: slot } });
          slots[column] = row.id;
        }
        if (Object.keys(slots).length) await tx.issuingSetup.upsert({ where: { organizationId }, create: { organizationId, ...slots, updatedAt: at }, update: { ...slots, updatedAt: at } });
        const { locales, links, ...fields } = pack;
        await tx.issuerBrandPack.upsert({ where: { organizationId }, create: { ...fields, links, updatedAt: at }, update: { ...fields, links, updatedAt: at } });
        await tx.issuerBrandLocale.deleteMany({ where: { organizationId } });
        if (locales.length) await tx.issuerBrandLocale.createMany({ data: locales.map((l) => ({ organizationId, ...l })) });
        const changes = brandPackChanges(before, pack, changed);
        const rows = audit(changes);
        if (rows.length) await tx.auditEvent.createMany({ data: auditRows(rows, at) });
        return { applied: true as const, fields: changes };
      }),
  };
}
