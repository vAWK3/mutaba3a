# MUT-1883: a Malafat firm's branding is edited in MTB3A

Ticket MUT-1883 (epic MUT-1747). Decisions: ADR-542 (brand part decided 2026-12-15), ADR-557 (MUT-1970, built), ADR-513 d5 (superseded here). Pairs with MAL-1704 (Malafat side, mac-2). Unblocks MUT-1897.

Status: **decided 2026-12-17** (layout B; D1–D4 below).

## What is already done (not rebuilt)

ADR-557 / MUT-1970 built the partner door ADR-542 d2/d3 drafted: `GET|PATCH /partner/v1/{provider}/profiles/{id}/business-identity` (`business:read` / `business:write`) and the `business_identity.changed` pull event. With `ONE_BUSINESS_IDENTITY` on (production since api 0.35.0), a managed firm's legal name, type, number and address print from Business details, never from the pack. `GET /v1/partner/firm`, `firm:read` and `firm.updated` are **not built** (superseded).

## Problem

A Malafat firm's branding (contacts, letterhead, footer, signer, logo, signature, stamp) still comes from the brand pack Malafat pushes (`PUT /v1/integration/brand-pack`, MUT-1740). The portal shows it read-only and sends the owner to Malafat to fix it. ADR-542: one business record, edited in MTB3A only.

## Acceptance criteria

1. No route accepts a brand pack from Malafat: `PUT /v1/integration/brand-pack` answers 410 `BRAND_PACK_RETIRED`. A key asking for `firm:write` is refused (400, unknown scope); keys that hold it lose it.
2. A missing branding item on a Malafat-connected business links to the MTB3A editor, never to Malafat (portal and phone).
3. Sader's current brand pack is imported once, reviewed by the owner, then is the record.
4. On a managed firm, a Partner (owner or co-owner) edits the branding in the portal: contacts, logo, signature, stamp, letterhead style, ink, accent, footer, signer, sign line. A Bookkeeper sees it read-only.
5. Malafat's delegated token can no longer change a branding field (422 `BRANDING_IN_MTB3A` naming the field); it keeps setting the invoicing items it set before (bank details, language, VAT pricing, payment terms, numbering answer).
6. Issued documents keep their snapshot (ADR-260); the next document prints the edit.

## Basel's answers (2026-12-17)

- **Import:** an operator script with a dry run (old vs new per field); Basel reviews, then it writes. No portal review screen.
- **Old route:** a 410 stub `BRAND_PACK_RETIRED`, so Malafat's outbox can stop retrying; delete it once MAL-1704 ships.
- **Two-step:** branding edits follow the issuer editor's existing rule for every profile; no new prompt.
- **No new flag:** rides on `ONE_BUSINESS_IDENTITY` (on in production).

## Scope added 2026-12-17 (Basel): one comprehensive business profile, gradual

"MTB3A's business looks like what Malafat's looks like and has all its data and fields, so PDFs and mails from Malafat and from MTB3A use one full profile; gradual: the essentials are required first, the rest is guided."

This applies to **every business profile**, not only Malafat firms. Malafat reads it (MAL-1704), so its `BrandPack` becomes a cache.

### The record: Malafat's field list, mapped

| Malafat field | MTB3A home | Tier |
|---|---|---|
| legal name, company number, jurisdiction | Business details (exists) | 1 |
| address | profile address (exists, ADR-554) | 1 |
| phone, email, website | `issuer_details` (exists) | 1 (at least one) |
| logo | `issuing_setup.logoId` (exists) | 2 |
| primaryColor | **new** `brandColor` hex; the letterhead's six accents offered as suggestions | 2 |
| enabledLocales, firmName and address per locale | **new** `documentLanguages` + `business_brand_locales` (ar/he/en: name, address, tagline) | 2 |
| signatureEnabled, signature, signatoryName | sign image + `signerName` + `signLine` (exist) | 2 |
| stamp | sign image `stamp` (exists) | 2 |
| letterheadStyle (classic/modern/prestige) | `documentStyle` (PROFESSIONAL/MODERN/MINIMAL, exists); mapping in D2 | 2 |
| trade name | Business details `tradeName` (exists) | 3 |
| tagline | **new**, per locale | 3 |
| LinkedIn, Instagram, Facebook (+ X from Malafat's mail config) | **new** `socialLinks` | 3 |
| supportEmail (mail reply-to) | **new** `replyToEmail` | 3 |
| footer (short) | `footerNote` 300 (exists) | 3 |
| disclaimerText (5000) | **new** `disclaimer` | 3 |
| pageSize, margins ×4, body/heading font, baseFontSize, lineHeight, headingScale | **new** `pageLayout` JSON with Malafat's defaults | 3 |
| malafatBrandingEnabled / Position | stays in Malafat (ADR-290) | — |

New fields go in one new table `business_brand` (keyed by profile) plus `business_brand_locales`, so they exist before invoicing is set up (mail needs them too); what already lives in `issuer_details` / `issuing_setup` / Business details stays where it is. One read model joins them.

### Tiers

1. **Essential:** legal name, type and number; address; at least one of phone, email, website. Required before a document is issued (the issuing gate gains the contact rule).
2. **Recommended:** logo, brand colour, name and address in each document language, signature with signer, stamp, letterhead style. Never blocks; one "next" suggestion at a time, in that order.
3. **Extras:** trade name, tagline, social links, reply-to, footer, disclaimer, page layout. Collapsed; no nudges.

### Who reads it

- **MTB3A PDFs:** brand colour (replaces the accent when set), the name and address in the document's language, tagline, disclaimer, social links in the footer; page layout where the PDF engine supports it (size and margins first).
- **MTB3A mails** that carry the business (document send, reminders): logo, name, colour, reply-to, footer, social links.
- **Partner apps:** `GET …/business-identity` gains a `brand` block (images as short-lived URLs + sha256) and `business_identity.changed` fires on brand changes; the `business:read` scope covers it (ADR-557 door, no new scope).

### Ticket split (proposed, children of MUT-1883)

| Ticket | Scope |
|---|---|
| a · server record | migration, read model, `PUT /v1/business-brand`, the contact rule on the issuing gate, partner `brand` block + event, retire the push (410) and `firm:write`, flip the Malafat lock, MTB3A fix links, import script |
| b · portal editor | the picked layout, tiers, the next-step suggestion, drawers |
| c · PDFs and mail | MTB3A PDF and mail read the new fields |
| d · phone | MTB3A fix label and link |
| MAL-1704 | Malafat reads the profile (mac-2) |

### Decisions (Basel, 2026-12-17)

- **D1 layout: B**, Malafat's tabs: Identity · Documents · Mail · Invoicing, a dot on a tab with something missing (`mut-1883-wireframes.html`). Identity holds the essentials and the per-language block; Documents the letterhead style, signature, stamp, footer and disclaimer beside the preview; Mail the reply-to and social links; Invoicing the existing setup steps (bank, numbering, Tax Authority).
- **D2 letterhead styles:** MTB3A's three; Malafat's map classic→PROFESSIONAL, modern→MODERN, prestige→PROFESSIONAL.
- **D3 page layout: stored, not shown.** `pageLayout` holds Malafat's defaults (A4, margins 2.5/2.5/2.0/2.0 cm, Noto Sans, 11 pt, line height 1.6, STANDARD). Malafat reads it, MTB3A's PDFs keep their fixed layout, and nobody edits it yet. Malafat's push never carried layout, so MAL-1704 copies a firm's own values in once before its copy becomes a cache. Epic **MUT-2105** makes MTB3A honour and edit it: MUT-2106 (engine), MUT-2107 (editor), MUT-2108 (Documents add-on uses it).
- **D4 contact rule: essential.** A way to reach the business is required before a document is issued. In the build it is MUT-1617's existing rule, phone or email (a website alone does not count), for every profile, Malafat firms included, so there is one rule (2026-12-17).

## Solution

### Server

| Area | Change |
|---|---|
| `routes/integration.ts` | `PUT /v1/integration/brand-pack` becomes a stub: any authenticated integration caller gets 410 `GONE` `details.reason: BRAND_PACK_RETIRED`. `BrandPackRequestSchema` and `malafat-brand-push.ts` deleted. |
| `auth/scopes.ts`, `auth/writability.ts` | `firm:write` removed from the scope list and `MALAFAT_OPTIONAL_SCOPES`. Migration `array_remove(scopes, 'firm:write')` on `api_keys`. |
| `repositories/*brand-packs*`, `store-guard.ts` | `apply` removed; `get` and a new `remove` kept for the import script only. |
| `issuing/malafat-brand.ts` | `brandedIssuer` overlays only while a pack row still exists (the import deletes it); `brandPackChanges` deleted. `missingItems` gains `fixIn: 'MTB3A' \| 'MALAFAT'`. |
| `issuing/managed-by.ts` | The lock flips: brand fields are refused for a Malafat **delegated** caller (`BRANDING_IN_MTB3A`) and allowed for a portal session of a Partner. `FROM_BRAND_PACK` retired. While a pack row exists, a branding write is 409 `BRAND_IMPORT_PENDING` (minutes, between deploy and the import). |
| `routes/issuing.ts` | `PUT /v1/issuer`, `/v1/issuer/defaults`, logo/signature/stamp uploads: the managed-firm branch follows the flipped lock. `GET /v1/issuing/setup`: brand items get `fixIn: 'MTB3A'` and `fixUrl` = `${PORTAL_ORIGIN}/p/{id}/profiles/{id}/business` (name, address) or `…/invoicing?step=details|defaults` (contacts, footer); invoicing items keep Malafat's link. |
| `scripts/import-brand-pack.ts` | `--profile <id> [--apply]`. Dry run prints each field: pack value, issuer value, what it writes. Writes phone, email, website, footer, letterhead style (Malafat's style map), signer name into `issuer_details` through `putIssuer` (version bump, audit `issuer_details.brand_imported`), then deletes the pack row and its locales. Images are already in the issuer's own slots (MUT-1740 wrote them there), so nothing moves for them. The pack's per-language name and address go into `business_brand_locales` (the legal name stays Business details', ADR-557). Before deleting the pack, its Malafat link templates move to MTB3A's side of the Malafat connection, so items still fixed in Malafat (numbering) keep their link. With one identity, a missing VAT number or dealer type links to Business details in MTB3A. |
| OpenAPI | regenerated; API version bump; `schema.d.ts` regenerated. |

### Portal

Per the picked wireframe. Reuses the setup workspace's own forms (`ContactsStep`, the logo step, `LetterheadDesign`); no new form components. `MalafatFix` / `setupHint.ts`: an `MTB3A` fix navigates in-app (router) and reads «أكمل» / "Complete" / «השלמה» (existing keys where they exist); a Malafat fix keeps "Fix in Malafat".

### Phone (Flutter repo, `mutaba3a-flutter/mutaba3a`)

No editor (ticket: Flutter no). `InvoicingMissingItem` reads `fixIn`; an `MTB3A` item's button opens the portal page in the browser with the MTB3A label instead of the Malafat label (`firm_invoicing_screen.dart`, `setup_hint_gate.dart`, `issue_document_screen.dart`).

## Error states

| Case | Answer |
|---|---|
| Malafat pushes a pack | 410 `BRAND_PACK_RETIRED` |
| Key create/update asks `firm:write` | 400 `VALIDATION_FAILED` (unknown scope) |
| Malafat delegated write changes a brand field | 422 `BRANDING_IN_MTB3A`, `field` |
| Portal branding write while the pack row still exists | 409 `BRAND_IMPORT_PENDING` |
| Bookkeeper writes branding | 403 (unchanged role rule) |

## Reuse

`ContactsStep`, logo/sign-image upload, `LetterheadDesign`, `LetterheadPreview`, `MalafatMissing`, `MalafatFix`, `putIssuer`, `identityThroughOwners`. No new reusable component unless the picked wireframe needs one.

## Impact

- Malafat (MAL-1704, mac-2): its outbox gets 410 until it ships; any branding edit made in Malafat meanwhile does not reach MTB3A. Basel tells the Malafat session.
- Production: only Sader has a pack. `before-release.md`: run the dry run right after the API deploy, Basel reviews, then `--apply`.
- No cost change; removes a push and its audit volume.

## i18n

New strings only for the picked layout's labels and the MTB3A fix label, ar/en/he, through `arabic-copy-pass` and the glossary; to the Review Desk.

## QA scenarios

| id | Steps (as the user says them) | Promise |
|---|---|---|
| `portal.invoicing-malafat.brand-edit` | As a Partner of a Malafat firm, open the profile's invoicing settings, change the phone and the footer, save. | The letterhead preview and the next issued document show the new phone and footer; an earlier document still shows the old ones. |
| `portal.invoicing-malafat.setup-fix` (updated) | As a Partner of a Malafat firm with no footer… missing address, open invoicing settings, tap the missing address. | It opens MTB3A's Business details, not Malafat. |
| `portal.invoicing-malafat.bookkeeper-readonly` | As a Bookkeeper, open the same page. | Branding shows, nothing is editable. |
| `api.integration.brand-pack-retired` (API spec) | Push a brand pack with a Malafat key. | 410 `BRAND_PACK_RETIRED`; a key asking `firm:write` is refused. |
| phone `firm-invoicing.mtb3a-fix` | On the phone, open a Malafat firm's invoicing with a missing address, tap its button. | The portal's Business details page opens; the label names MTB3A, not Malafat. |
