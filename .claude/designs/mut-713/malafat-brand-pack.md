# Malafat's brand pack, and what MTB3A reads from it (MUT-713, after Basel's pick 2026-12-11)

Basel, 2026-12-11: "branding is already setup in malafat, it shouldn't be setup again here ... mtb3a should be able to read from it where possible, and if something is missing ask user to go back to malafat to fix it (if you can get the link to it, would be great, with redirect or something?)".

Survey: Malafat `crm-platform` at 74cef40ea (2026-12-02), read-only from mac-1.

## How Malafat stores it
- Postgres `BrandPack`, one row per tenant (schema per tenant): `packages/db/prisma/schema/35-brand-pack.prisma:36-95`. Fields: `firmName`, `logoUrl`/`logoStorageKey`, `address`, `phone`, `email`, `website`, `enabledLocales`, `localizedIdentity {locale: {firmName, address, tagline}}` (en/ar/he/de/fr), fonts, `primaryColor`, page size and margins, `disclaimerText`, `signatureEnabled`/`signatureUrl`/`signatoryName`, `stampUrl`, social links.
- Mirror in Firestore `tenants/{id}.brandingConfig` (`packages/core/src/branding/tenant-branding-config.ts:43-150`), which alone holds `letterheadStyle` (classic/modern/prestige). Resolver: `UnifiedBrandingService.getIdentity(tenantId, locale)` (`packages/core/src/branding/unified-branding-service.ts`, 5-min cache, invalidated on write).
- Logo: public GCS object; PNG/JPEG, up to 5 MB, no size variants (`api/admin/settings/branding/logo/route.ts:34-35`). Stable proxy `GET /api/brand-assets/logo` (tenant by host).
- Edited by PARTNER and OFFICE_ADMIN (gate `brand-pack`, `apps/web/src/lib/feature-gate/gate-config.ts:110-117`) at `/admin/settings/firm-branding?tab=identity|documents|email` (`firm-branding-tabs.tsx`); no field anchors today.
- Validation: each enabled locale needs firm name and address; logo type/size. No completeness flag.
- Served only to Malafat's own session; no OAuth/MCP brand endpoint; no webhook or outbox on change. Existing MTB3A links (`MoneyIntegration` key, `Mtb3aConnection` delegated tokens, Sign in with Malafat userinfo) carry no brand data.
- **Not in Malafat at all:** tax/company number, dealer type, registered legal name, bank details, document numbering.

## What MTB3A takes (MUT-1740)
| MTB3A issuer field | From Malafat | Note |
|---|---|---|
| name on the document | `localizedIdentity[lang].firmName`, else `firmName` | per document language (ar/he/en); registered name, if set in MAL-1607, wins |
| address | `localizedIdentity[lang].address`, else `address` | per language |
| phone, email, website | same | |
| logo | logo image | Malafat sends it scaled to ≤ 256 KB PNG (MTB3A's limit), MTB3A stores it immutably (`issuer_logos`) |
| signature + signatory | signature image, `signatoryName` | only when `signatureEnabled` |
| stamp | stamp image | |
| footer note | `disclaimerText` | ≤ 300 chars; longer → missing item "footer too long" |
| style | `letterheadStyle` | mapped to MTB3A's style registry where a match exists, else MTB3A's default; `primaryColor` and fonts not used in v1 (MTB3A styles have no free colour) |

Tax/company number, dealer type, optional registered name, bank details, numbering and the Tax Authority connection: Malafat's invoicing section (MAL-1607), saved through MTB3A's API (MUT-726) and stored in MTB3A.

## Mechanism (ADR-513 d5, amended)
Push, not pull: Malafat sends the brand pack to MTB3A on connect and after every brand write (`PUT /v1/integration/brand-pack`, org API key, scope `firm:write`, with `version` = Malafat's `updatedAt`; older versions ignored). MTB3A keeps a copy because issued documents snapshot the issuer (ADR-260) and issuing must work when Malafat is down. Pull was rejected: Malafat has no endpoint, MTB3A would need Malafat credentials per tenant, and the fetch would sit inside the issuing transaction.

## Missing items and the way back to Malafat
`GET /v1/issuing/setup` on a Malafat firm returns `missing: [{item, source: "brand"|"invoicing", fixUrl}]`. Malafat sends its link templates with the push (`links: {brand: ".../admin/settings/firm-branding?tab={tab}&focus={field}", invoicing: "...?tab=invoicing&focus={field}"}`), so MTB3A never hard-codes Malafat routes; MAL-1671 makes those links focus the field and survive sign-in. Portal and phone show the missing item and one action, "Fix in Malafat".
