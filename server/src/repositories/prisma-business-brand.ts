import type { Prisma, PrismaClient } from '@prisma/client';
import { pageLayoutOf, socialLinksOf } from '../business-brand/defaults.js';
import { businessIdentityChanged } from './prisma-partner-events.js';
import type { AuditEventInput, BrandLocale, BusinessBrandRecord, BusinessBrandRepository, BusinessNames } from './ports.js';

type BrandRow = Prisma.BusinessBrandGetPayload<object>;
type LocaleRow = Prisma.BusinessBrandLocaleGetPayload<object>;

const toBrand = (row: BrandRow, locales: LocaleRow[]): BusinessBrandRecord => ({
  organizationId: row.organizationId,
  brandColor: row.brandColor,
  documentLanguages: row.documentLanguages as BrandLocale[],
  socialLinks: socialLinksOf(row.socialLinks),
  replyToEmail: row.replyToEmail,
  disclaimer: row.disclaimer,
  pageLayout: pageLayoutOf(row.pageLayout),
  pageLayoutCustomised: row.pageLayoutCustomised,
  locales: locales.map((l) => ({ locale: l.locale as BrandLocale, firmName: l.firmName, address: l.address, tagline: l.tagline })),
  version: row.version,
  updatedAt: row.updatedAt,
});

/** MUT-1883 (ADR-542): the business profile's brand in Postgres (`auditRows` from prisma.ts). */
export function prismaBusinessBrand(db: () => PrismaClient, auditRows: (events: AuditEventInput[], at: Date) => Prisma.AuditEventCreateManyInput[]): BusinessBrandRepository {
  return {
    names: async (organizationIds) => {
      const out = new Map<string, BusinessNames>();
      if (organizationIds.length === 0) return out;
      const rows = await db().businessBrandLocale.findMany({ where: { organizationId: { in: [...organizationIds] }, firmName: { not: null } }, select: { organizationId: true, locale: true, firmName: true } });
      for (const r of rows) if (r.firmName?.trim()) out.set(r.organizationId, { ...out.get(r.organizationId), [r.locale]: r.firmName.trim() });
      return out;
    },
    get: async (organizationId) => {
      const [row, locales] = await Promise.all([db().businessBrand.findUnique({ where: { organizationId } }), db().businessBrandLocale.findMany({ where: { organizationId }, orderBy: { locale: 'asc' } })]);
      return row ? toBrand(row, locales) : null;
    },
    save: ({ brand, expectedVersion, at, audit }) =>
      db().$transaction(async (tx) => {
        const { organizationId, locales, socialLinks, pageLayout, ...fields } = brand;
        // One save at a time per profile: the row lock orders racing saves, so the second sees the first's version.
        await tx.$queryRaw`SELECT 1 FROM "business_brand" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const current = await tx.businessBrand.findUnique({ where: { organizationId }, select: { version: true } });
        const version = current?.version ?? 0;
        if (version !== expectedVersion) return { kind: 'stale' as const, version };
        const data = { ...fields, socialLinks: socialLinks as unknown as Prisma.InputJsonValue, pageLayout: pageLayout as unknown as Prisma.InputJsonValue, version: version + 1, updatedAt: at };
        // A first save racing another first save: the primary key refuses the second create, which then fails the request.
        const row = current ? await tx.businessBrand.update({ where: { organizationId }, data }) : await tx.businessBrand.create({ data: { organizationId, ...data } });
        await tx.businessBrandLocale.deleteMany({ where: { organizationId } });
        if (locales.length) await tx.businessBrandLocale.createMany({ data: locales.map((l) => ({ organizationId, ...l })) });
        if (audit.length) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        await businessIdentityChanged(tx, organizationId, at);
        return { kind: 'saved' as const, record: toBrand(row, await tx.businessBrandLocale.findMany({ where: { organizationId }, orderBy: { locale: 'asc' } })) };
      }),
    changed: (organizationId, at) => db().$transaction((tx) => businessIdentityChanged(tx, organizationId, at)),
  };
}
