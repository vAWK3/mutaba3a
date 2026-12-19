# MUT-2105 technical plan (epic-ops planner, 2026-12-19)

Shape: `shape.md`. Decision record: ADR-700 in `.claude/DECISIONS.md` (number reserved on this branch; renumber at merge if main took it). Code survey at mini-crm 5ec99ac25 / mutaba3a-flutter 25d9ca8a.

## What exists

- Record: `business_brand."pageLayout"` JSONB (migration `20261217120000_mut1883_business_brand`), types `ports.ts:8483-8500` (`BrandPageLayout`, `pageSize 'A4'|'LETTER'`, `headingScale 'COMPACT'|'STANDARD'|'FORMAL'`), defaults `business-brand/defaults.ts:9` (`DEFAULT_PAGE_LAYOUT`) and `pageLayoutOf()` :44, zod `business-brand/schemas.ts:24` (no bounds, fonts free strings), `PUT /v1/business-brand` (`routes/business-brand.ts`, owner, If-Match = version) **refuses** `pageLayout` (`.strict()`, `applyBrandPatch` copies it through). Partner read returns it (`business-brand/partner.ts:25`).
- PDF: pdfmake (`@digicole/pdfmake-rtl`, patched) via `server/src/pdf/print.ts`. Issued documents `issuing/pdf/render.ts` → look V2 `styles.ts` + `look.ts` (A4 and 595 pt literals, per-style margins, ~25 literal font sizes, `lookFrame` 9.5 pt / 1.3) or V1 `styles-v1.ts` (flag off). Letterhead preview `POST /v1/issuing/letterhead/preview/pdf` (`routes/issuing.ts:2432`). Statements `statements/pdf/layout.ts` (595/842 literals, `ROWS_PER_PAGE`, `frame()` 10 pt / 1.2). Fonts `pdf/fonts.ts` (FrankRuhl, PlexLatin, PlexHebrew, Assistant, ThmanyahSerif, ThmanyahSans) with per-character `fontRuns`; extraction gate `issuing/pdf/__tests__/gate.test.ts`; visual baselines `__visual__/`.
- Snapshot: `issuerSnapshot()` `routes/issuing.ts:173` → `issued_documents.issuer` JSON; originals' bytes stored (`getOriginalPdf`), copies re-render from the snapshot.
- Phone: draws no PDF; shows server PDFs (pdfrx). Branding editing in `InvoicingSetupScreen._DefaultsStep`; firms read-only in `FirmInvoicingScreen`; owner gate `profile.editsTransferDetails`-style (`auth.dart:956`).
- Not PDFs today: reports (CSV/XLSX), payslips (read only), no server mail attaches PDFs (every PDF a person downloads or shares comes from the renderers above, so honouring them covers attachments).

## Tickets and order

| # | Key | Ticket | Repo | Build | Size | Depends on |
|---|---|---|---|---|---|---|
| 1 | MUT-2298 | Server: page layout write path, customised flag, bounds, font families, copy-in import, contract | mini-crm | opus (partner contract + migration) | M | — |
| 2 | MUT-2106 | PDF engine reads the layout: issued documents, letterhead and draft previews, snapshot at issue | mini-crm | opus (no precedent; issued-document integrity) | L | 1 |
| 3 | MUT-2299 | Statements (customer, accountant, statement link) honour the layout | mini-crm | sonnet | M | 2 |
| 4 | MUT-2107 | Portal "Page and font" editor | mini-crm | sonnet | M | 1, 2, Basel's pick, copy |
| 5 | MUT-2300 | Phone "Page and font" (owner edits, Bookkeeper reads) | mutaba3a-flutter | sonnet | M | 1, 2, Basel's pick, copy |
| 6 | MUT-2108 | Documents add-on draws through the same layout core | mini-crm (+ BAR docs service) | sonnet | S | 2, MUT-1843, BAR-31 service |

Keys: MUT-2298 server write path, MUT-2299 statements, MUT-2300 phone (created 2026-12-19).

1 and nothing else can start now. 2 after 1 (the snapshot needs the customised flag). 3 after 2 (shares the geometry). 4 and 5 after Basel's pick; their server needs are 1 and 2. 6 waits for MUT-1843 and the documents service.

Flag: `PAGE_LAYOUT` (server env, default false; `/v1/me` feature `page_layout`). Off = renderers ignore the layout, PUT refuses `pageLayout` with 422 `PAGE_LAYOUT_OFF`, editors hidden. Requires `DOCUMENT_LOOK_V2` (look V1 is never extended).

---

## 1. MUT-2298: server write path

**Data.** Additive migration `<ts>_mut2105_page_layout_customised`: `ALTER TABLE business_brand ADD COLUMN "pageLayoutCustomised" BOOLEAN NOT NULL DEFAULT false`. Header states rollback (drop column). Prisma model, `BusinessBrandRecord.pageLayoutCustomised`, repo read/write, store contract test extended.

**Rules** (`server/src/business-brand/page-layout.ts`, pure):
- `PAGE_LAYOUT_BOUNDS`: top 0.9–5.0, bottom 1.8–5.0 (footer band and running header; Basel, 2026-12-19, inbox mut-2106-1219034246 A), left and right 0.5–5.0 cm, step 0.1; base size 8–16 pt step 0.5; line height 1.0–2.0 step 0.1. Values rounded to the step on write; out of range → 422 `VALIDATION` with the field.
- `FONT_FAMILIES = ['Sans','Serif','Plex']` (ids written by MTB3A), `FONT_ALIASES` mapping Malafat/legacy names → family (`Noto Sans`→Sans, `Assistant`→Sans, `Noto Serif`/`Frank Ruhl Libre`/`David`→Serif, `IBM Plex Sans`→Plex; unknown → Sans). `familyOf(name)` used by the renderer; the stored string stays what was written so Malafat keeps reading its own names until it maps them.
- Input schema `BrandPageLayoutInputSchema` (bounded numbers, fonts `z.enum(FONT_FAMILIES)`); the response schema keeps `z.string()` for fonts (records written by MAL-1704 import may hold Malafat names).

**API.** `UpdateBusinessBrandRequestSchema` gains `pageLayout?: BrandPageLayoutInput | null`. Object → stored, `pageLayoutCustomised = true`. `null` → reset: `DEFAULT_PAGE_LAYOUT`, `pageLayoutCustomised = false`. `applyBrandPatch` handles it and lists `pageLayout` among changed fields; audit `business_brand.saved` carries `fields`; `store.businessBrand.changed()` moves the identity version so `business_identity.changed` reaches Malafat. Owner only and If-Match version as today (409 `VERSION_MISMATCH`). `GET /v1/business-brand` and the partner `brand` block gain `pageLayoutCustomised` (additive). `GET /v1/business-brand` also gains `pageLayoutBounds` (the bounds above, so both editors read them) and `effectivePageLayout`: the stored layout when customised, else what MTB3A prints today for the profile's saved style, from `server/src/doc-layout/native.ts` (per-style native margins converted to cm, base 9.5 pt, line height 1.3, STANDARD, family Plex: today's look is IBM Plex + Thmanyah Sans). `native.ts` is pure data created here and consumed by MUT-2106, so the editor's default state shows real numbers (ux.md §API). Owners of Malafat firms edit it on the phone too (parity); the three families stay for every language. Flag off → a body with `pageLayout` gets 422 `PAGE_LAYOUT_OFF`; GET still returns the record.

**Copy-in.** `scripts/import-brand-pack.ts` (or a sibling `import-page-layout.ts`, same CLI shape) takes `--layout <file.json>` per profile: dry run prints the diff, `--apply` writes it with `pageLayoutCustomised = true` and an audit row `business_brand.layout_imported`. For MAL-1704 (Malafat's firms keep their layout).

**Contract.** OpenAPI regenerated (minor bump, `-mut2105`); `docs/analytics/events.json` minor bump: `brand_page_layout_opened {surface: portal|phone}`, `brand_page_layout_saved {surface, fields: string[], page_size, heading_scale, body_family, heading_family, from_default: boolean}`, `brand_page_layout_reset {surface}`, `letterhead_preview_opened.source` gains `page_layout`. `/v1/me` feature `page_layout`. Config `PAGE_LAYOUT` (`config.ts` beside `DOCUMENT_LOOK_V2`), tfvars entry `page_layout = false` in every env, docs/operations/before-release.md: migration before the revision serves.

**Tests (first).** Route: owner saves → 200, version+1, customised true; reset with null; Bookkeeper 403; stale If-Match 409; bounds 422 per field; flag off 422; partner read carries `pageLayoutCustomised`; `business_identity.changed` emitted. Unit: rounding, aliases, `familyOf`. Store contract (Postgres) for the new column. Import script dry run vs apply.

**Risks.** Partner contract additive only; the migration is one defaulted column (no backfill). Malafat firms imported later get `customised = true`.

## 2. MUT-2106: engine (issued documents and previews)

**Layout core** `server/src/doc-layout/` (no imports from routes, stores or issuing; it is what MUT-2108 shares):
- `geometry.ts`: `PAGE_SIZES = {A4: [595.28, 841.89], LETTER: [612, 792]}`, `cmToPt(cm) = cm * 72 / 2.54`.
- `resolve.ts`: `resolveLayout(input: {layout: BrandPageLayout | null, native: NativeLayout}) → ResolvedLayout {pageSize, width, height, margins: [l,t,r,b] pt, contentWidth, base: number, k: number /* base / native.base */, lineHeight, heading: number /* COMPACT 0.85, STANDARD 1, FORMAL 1.2 */, fonts: Record<DocumentLanguage, {head, body}>}`. `layout = null` (never customised, flag off, or an old snapshot) → the native values, byte-identical output.
- `fonts.ts`: family → per-language chains built on `pdf/fonts.ts` families: Sans = Assistant (he/en) + ThmanyahSans (ar); Serif = FrankRuhl + ThmanyahSerif; Plex = PlexHebrew/PlexLatin + ThmanyahSans. Numbers stay Plex in every family (ux.md §8 of MUT-1611). Arabic always Thmanyah (ADR-261 d3).
- Physical margins: pdfmake `[left, top, right, bottom]` are physical, so RTL documents need no swap; the record's left/right are physical too.

**Look V2.** `LookKit` gets `layout: ResolvedLayout` and `sz(n) = round(n * k, 0.25)`, `hz(n) = sz(n) * heading`. Every literal `fontSize` in `look.ts`/`styles.ts` goes through `sz`/`hz` (titles, names, section heads use `hz`); `595`/`SIDE`/`BAND` derive from `layout.width`/`margins`; Modern's bleed band uses the resolved margins; `lookFrame` takes `pageSize`, margins, `fontSize: layout.base`, `lineHeight`. Each style defines its `NativeLayout` (today's margins, 9.5 pt, 1.3) so `layout = null` reproduces today's PDF exactly. The closing group stays unbreakable only while it fits the content height (else it may split), so big margins and 16 pt never overflow a page.

**Snapshot (ADR-260).** `issuerSnapshot()` adds `pageLayout` (the stored record, plus `family` ids resolved) only when `PAGE_LAYOUT` is on and the profile's `pageLayoutCustomised` is true. Render reads `doc.issuer.pageLayout`; absent → native. Original bytes are never re-rendered (unchanged). The issue form's draft preview (`/v1/issued-documents/preview/pdf`, phone and portal) uses the profile's current layout. `POST /v1/issuing/letterhead/preview/pdf` accepts an optional unsaved `pageLayout` (input schema from ticket 1; `null` = the native look) and returns `X-Page-Count`.

**Tests (first).** `doc-layout` unit tests (cm→pt, Letter geometry, k, heading factors, native passthrough). Golden: flag off and never-customised produce the same PDF text and the same visual baselines as today (no baseline changes). New visual baselines: 3 styles × {A4 custom, Letter custom} × {ar, he, en} (18 PNGs, `UPDATE_VISUAL=1`). Extraction gate per family × language. Page-break tests at the bounds (5 cm margins, 16 pt, 2.0) for a 30-line invoice: totals and signature together on the last page. Snapshot: issue with layout A, change to B, copy re-renders A; old document without `pageLayout` renders native. Letterhead preview with an unsaved layout.

**Risk.** Hidden literals: a grep test (`look.ts`/`styles.ts` contain no bare `fontSize: <number>` and no `595`) keeps them out.

## 3. MUT-2299: statements

`statements/pdf/layout.ts`: replace `595/842`, `CLIENT_MARGINS`/`ACCOUNTANT_MARGINS`, `frame()` sizes with `resolveLayout` (native = today's values; the accountant statement keeps landscape: width/height swapped). `ROWS_PER_PAGE` becomes `rowsPerPage(layout)` from content height and row height. Fonts from the family chains. Statements are made on demand, not issued, so they read the profile's current layout (no snapshot); the statement link's PDF (`/v1/statement-links/pdf`) too. Tests: native golden unchanged; Letter + custom margins for client and accountant; long statement pagination at the bounds; ar/he/en extraction.

## 4. MUT-2107 portal editor

Waits for Basel's pick (wireframes `wireframes.html`, `ux.md`). Server ready from 1 and 2. `businessBrandQueries.ts` gains the save/reset mutations (If-Match), the editor sits in `DocumentsPanel` per the pick, preview reuses `LetterheadPreview` with the unsaved layout (debounced), page count from `X-Page-Count`. Bookkeeper read-only; flag off hidden. Events `brand_page_layout_opened/saved/reset` via `portalAnalytics.ts`. Copy from the approved deck (glossary rows added, `npm run i18n:glossary`). QA: `qa/features/portal/brand.yaml` adds `page-layout-edit`, `page-layout-reset`, `page-layout-readonly`; mock API `qa/support/portalApi.ts` `brandAnswer` gains `pageLayoutCustomised`. Detailed AC after the pick.

## 5. MUT-2300: phone editor

Waits for Basel's pick. `invoicing_repository.dart` (or a new `business_brand_repository.dart`) gets GET/PUT `/v1/business-brand` with If-Match; a "Page and font" screen reached from the Invoicing settings (both `InvoicingSetupScreen` defaults and `FirmInvoicingScreen` for firm owners), enum pickers as bottom sheets (`reminders_settings_screen.dart` pattern), sliders for numbers (the icon set has no minus icon, so no −/+ stepper; ux-refined.md), preview via the letterhead preview PDF in pdfrx. Owner edits, Bookkeeper read-only; old server or flag off → the entry is hidden (`/v1/me` feature). Analytics contract copy (mini-crm events.json version from ticket 1) and `PhoneEvent` entries. ar/en/he ARB keys from the deck. QA: `qa/features/ios/invoicing.yaml` adds `ios.invoicing.page-layout` (owner edits margins, preview updates, saves) and `ios.invoicing.page-layout-readonly`. Detailed AC after the pick.

## 6. MUT-2108 Documents add-on

The documents service (BAR-31, own repo) must draw through the same rules. `server/src/doc-layout/` (ticket 2) is published as a workspace package `@barmajiyat/doc-layout` (pure TS, no app imports; fonts are referenced by family id, files stay in each service) with fixtures: a JSON set of (layout → resolved geometry) cases both repos test against. The service reads the profile's `brand` block (letterhead, colour, languages, `pageLayout`, `pageLayoutCustomised`) through the partner door with `firm:read`/`docs:*` scopes (MUT-1843) and keeps no layout of its own. AC: an add-on document and an MTB3A invoice of the same business share page size, margins, fonts and sizes (fixture test in both repos). Blocked by MUT-1843 and the service's first PDF.

## Adversarial review (plan-eng-review checklist, done by the planner)

- **Defaults print exactly as today?** Yes: `customised = false` → native layout; golden tests guard it. The stored defaults remain Malafat's, so Malafat is unaffected.
- **Reset restores Malafat's defaults?** The record goes back to `DEFAULT_PAGE_LAYOUT` with `customised = false`; Malafat prints its default, MTB3A its native look. Both ACs hold.
- **Issued documents keep theirs?** Snapshot at issue; original bytes never re-rendered; old snapshots → native.
- **Malafat edits?** None (no partner write; MUT-1883 removed `firm:write`); one-time import for its firms.
- **Concurrency.** If-Match version as for every brand save; the phone and portal both send it.
- **Performance.** Geometry is computed per render (microseconds); `printPdf` concurrency unchanged; preview debounced.
- **Fonts.** No new font files; only gate-passing families offered.
- **Two-step edits.** Brand edits keep MUT-1883's rule (no extra step).
- **Fixes made after review:** closing-group overflow at the bounds (unbreakable only when it fits); the grep guard for literals; flag requires `DOCUMENT_LOOK_V2`; statements read the live layout rather than a snapshot (they're not issued).
