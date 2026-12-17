import type { Prisma, PrismaClient } from '@prisma/client';
import type { BrandLocale, BrandPackRecord, BrandPackRepository } from './ports.js';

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
  links: row.links as unknown as BrandPackRecord['links'],
  locales: locales.map((l) => ({ locale: l.locale as BrandLocale, firmName: l.firmName, address: l.address })),
  updatedAt: row.updatedAt,
});

/** MUT-1740 (ADR-513 d5): Malafat's brand packs in Postgres. MUT-1883: read until the import script removes each one. */
export function prismaBrandPacks(db: () => PrismaClient): BrandPackRepository {
  return {
    get: async (organizationId) => {
      const [row, locales] = await Promise.all([db().issuerBrandPack.findUnique({ where: { organizationId } }), db().issuerBrandLocale.findMany({ where: { organizationId }, orderBy: { locale: 'asc' } })]);
      return row ? toPack(row, locales) : null;
    },
    remove: (organizationId) =>
      db().$transaction(async (tx) => {
        await tx.issuerBrandLocale.deleteMany({ where: { organizationId } });
        return (await tx.issuerBrandPack.deleteMany({ where: { organizationId } })).count > 0;
      }),
  };
}
