# MUT-2105 Shape: page and font from the business profile

Epic-ops planner, 2026-12-19. Research: `research.md`. Code survey: mini-crm 5ec99ac25, mutaba3a-flutter 25d9ca8a.

## Problem

MUT-1883 (ADR-542 / ADR-634) stores a page layout on every business profile (`business_brand.pageLayout`: page size A4/LETTER, four margins in cm, body and heading font, base size in pt, line height, heading scale COMPACT/STANDARD/FORMAL), with Malafat's defaults. Malafat reads it. MTB3A ignores it: every PDF is drawn by pdfmake with literal A4 widths (595/842 pt), per-style margins of about 1.4 cm, 9.5 pt body text and 1.3 line height. Nobody can edit the layout: `PUT /v1/business-brand` refuses `pageLayout`. So a business that prints on its own letterhead paper, or wants its MTB3A invoices to match the legal documents it sends from Malafat, can't do either. The Documents add-on (MUT-1840) will draw documents too and must not grow a third layout.

## Who it's for

- The **owner (Partner)** of a business profile, at setup or the first time a printed invoice looks wrong: letterhead paper with a printed header, an envelope window, text too small or running onto a second page. They decide on the desktop portal and check the result as a PDF on their phone. Phone parity: they can do the same from the phone.
- **Malafat firms** (Sader first): one layout for the firm's legal documents and its invoices.
- **Bookkeepers** see the layout and cannot change it.

## Jobs

- When I print on my own letterhead paper, I want a bigger top margin, so my printed header and the document don't overlap.
- When my client says the invoice is hard to read, I want larger text or more space, so it reads well on a phone and on paper.
- When my invoices run onto a second page, I want tighter spacing, so one invoice is one page.
- When I send documents from Malafat and from MTB3A, I want them to share fonts, margins and heading size, so my firm looks like one firm.
- When I change any of this, I want documents I already issued to stay as they were, so my records don't change.

## Success, and the events that show it

- Documents follow the profile: visual and extraction tests per style × language × page size; no "my letterhead overlaps" reports.
- Owners use it where it matters: share of business profiles with a customised layout; share of those that also issued a document after the change (they kept it).
- Events (contract in `docs/analytics/events.json`, phone mirror):
  - `brand_page_layout_opened {surface: portal|phone}`
  - `brand_page_layout_saved {surface, fields[], page_size, heading_scale, font_family, from_default}`
  - `brand_page_layout_reset {surface}`
  - `letterhead_preview_opened` gains `source: page_layout`.
- Usage today (PostHog 304889, 60 days, raw counts including Basel's test traffic): `letterhead_style_changed` 4 events from 1 person, `issue_document_started` 10 from 1 person, `statement_confirmed` 17 from 4 people. So there is no real usage to learn from yet; Basel's own profiles and Sader are the first real users. No Sentry errors for the PDF engine were checked, because the engine itself isn't changing behaviour.

## v1 scope

1. **One engine reads the layout** for every PDF MTB3A draws under the business's identity: issued documents of every kind (look V2), the letterhead preview, and customer and accountant statements (including the statement link's PDF). Page size A4 or Letter, four margins, body and heading font family, base size (scales every text size in the look), line height, heading scale.
2. **Nothing changes until someone edits.** A profile whose layout was never customised prints exactly today's look (each style keeps its own margins and sizes). The first save marks the layout customised; reset clears that and puts Malafat's defaults back in the record, so each app prints its own default again.
3. **Snapshot at issue** (ADR-260): an issued document stores the layout it was issued with; copies re-render from that snapshot; documents issued before this epic re-render with today's look.
4. **Fonts are families MTB3A can draw in Arabic, Hebrew and English**: each family is a per-script chain that passes the word-for-word extraction gate (Arabic is always Thmanyah, ADR-261 d3). Malafat's names (e.g. "Noto Sans") map to the nearest family through an alias table; the stored name is kept for Malafat.
5. **Editing**: portal "Page and font" in the business profile's Documents tab, with the live letterhead preview (the server PDF, same code as the issued PDF) and reset. Phone: the same settings and preview for the owner, read-only for a Bookkeeper.
6. **Malafat's copy-in**: an operator import (dry run, then apply) writes a firm's Malafat layout into its profile once (MAL-1704's prerequisite).
7. **Documents add-on**: the layout core is a self-contained module with a contract test, so the documents service (BAR-2) draws through the same rules.
8. Flag `PAGE_LAYOUT` (server; `/v1/me` feature `page_layout`): off = the renderer ignores the layout and the editor is hidden.

## Later

- A5, landscape documents, per-document-type layouts, custom font upload, mirrored margins for duplex printing.
- A "letterhead paper" preset that also hides the printed header (logo/address) on documents.
- Look V1 (the pre-MUT-1611 look, flag off) keeps its fixed layout; it is retired, not extended.

## Out of scope

- Form 101 (statutory form, fixed positions), the inbound mail-to-PDF, payslips (MTB3A reads payslips, it doesn't draw them), reports (none are PDFs today; the period pack is CSV/XLSX).
- Colour, style and logo (MUT-1611, already live).
- Malafat's reader (MAL-1704, mac-2).

## Risks

- **Second pages**: larger margins or text push invoices onto a second page. Mitigation: page-break tests at the bounds; the preview shows the real page count.
- **Arabic shaping and extraction**: a new font family can fail the extraction gate (that's why Noto Arabic was rejected). Mitigation: only gate-passing families are offered; the gate runs per family.
- **Hard-coded geometry**: 595/842 literals and Modern's bleed band assume A4. Mitigation: one page-geometry object, Letter tests for every style.
- **Issued-document integrity**: the original PDF bytes stay as stored; only copies re-render, from the snapshot.
- **Partner contract**: the partner read already returns `pageLayout`; adding `customised` is additive. Malafat sees edits through `business_identity.changed`.
- **Release order**: the migration (one additive column) must run before the new revision serves, as with MUT-1883.

## Open product questions (recommended answer first; pending Basel)

1. **Editor layout**: three wireframe alternatives (portal and phone), recommended one marked. *Pick in the Epic Inbox.*
2. **Which font families to offer**: recommended three, each with its Arabic/Hebrew/Latin faces: **Sans** (Assistant + Thmanyah Sans), **Serif** (Frank Ruhl + Thmanyah Serif), **Plex** (IBM Plex Sans Hebrew/Latin + Thmanyah Sans). Shown in the wireframes; decided with the pick.
3. Decided from the epic text, not asked again: phone parity (Basel, 2026-12-19); defaults print exactly as today; issued documents keep their layout; reset restores the defaults.
