# MUT-665: print, save or send a client's statement

Status: approved; built 2026-11-29 on `feature/mut-665-statement` (not yet run). ADR-364 records the decisions; the portal entry follows ADR-355 point 9 (below).
Jira: MUT-665 (Planned). Blocked by MUT-664 (Done). Relates MUT-640 (PDF engine), MUT-646 (letterhead and logo), MUT-560 (share links), MUT-478 (statement build).
Full plan: `~/.gstack/projects/vAWK3-mutaba3a/mut-665-plan.md`. Design: canvas `M4eNpADUeUzannZb18FGa9` (pages MUT-665 · Statement, Gap-HebrewPDFs, Decisions); P1/P3 artifact `ALywGybLFmhydHpKECjAx2`.
Test plan: `.claude/designs/mut-665-statement-tests.md`.
Wireframes: `.claude/designs/mut-665-statement/wireframes.html` (supersede the canvas boards where they differ). Claude Design brief and assets: `.claude/designs/mut-665-statement/claude-design-prompt.md`, `mtb3a-client-statement-2026-11-29.zip`.

## Decisions (Basel)

- **Scope: full slice.** Client PDF, accountant PDF with QR, Print / Save PDF on the portal, send sheet on the phone, and the live link with its public page.
- **Public host: `app.mtb3a.com`.** The live page is served by the portal, so no website release is needed. The design board shows `mtb3a.com/s/…`; the board gets corrected.
- **No live link: the QR block is hidden on the accountant layout**, together with its caption. No "No live link" text is printed.
- **Sample dataset: the P1 dataset.** QA fixtures and the design boards use the P1 / P3 / live-page figures (opening 0, billed 9,400, credited 4,900, balance 4,500). The 665-Pages page 2 board is to be redrawn to match (not yet done in the artifact).
- **Language picker (D17).** The PDF language is chosen in the portal dialog and on the phone sheet, defaulting to the UI language. Hebrew strings live only in PDF labels and the live page template; no Hebrew app locale.
- **Hebrew wording (D16).** Needs a Hebrew reader's check before release, one sample per layout.

## Problem

A business hands a client "here is what's open" and gives the accountant the full ledger. Today that is a screenshot or a spreadsheet. The statement must match the ledger card exactly, in Arabic, Hebrew or English.

## Acceptance criteria (from MUT-665)

1. From a client's ledger card, the person picks "For the client" or "For the accountant" and a period, and gets a PDF whose figures match the ledger card.
2. "For the client" shows the business logo when set, otherwise the business name as type.
3. Arabic, Hebrew and English PDFs render in the right direction, with Levantine month names in Arabic.
4. A long statement paginates with page x of y, and the table header repeats on each page.
5. The share link opens the live statement; the QR on the accountant layout leads to it. The QR is hidden when no live link exists.
6. Release-QA flows pass for: portal Print / Save PDF in both layouts; the live link; phone share sheet.

## Proposed solution

### Server (`server/src`)
- `statements/pdf/model.ts`: pure `statementViewModel(page, ctx)`. Money via `formatMoney`, dates `dd/MM/yyyy`, title and period lines.
- `statements/pdf/labels.ts`: `STATEMENT_LABELS` for he, ar, en.
- `statements/pdf/months.ts`: `periodLabel(from, to, lang)`. Levantine Arabic table, not Intl.
- `statements/pdf/layouts.ts`: `clientLayout` (A4 portrait) and `accountantLayout` (A4 landscape, nine columns, QR node only when a link exists). Both reuse `issuing/pdf/layout.ts`; the frame gains a `pageOrientation` option.
- `routes/statements.ts` (new, registered beside customers):
  - `POST /v1/customers/{id}/statement/pdf`: body `{ layout, currency, from?, to?, language, note? }`, returns `application/pdf`. Scope `receivables:read`. Figures come from `buildStatement`.
  - `GET|POST /v1/customers/{id}/statement-links`: list, and create (returns the existing live link if one exists). Owner only.
  - `DELETE /v1/statement-links/{id}`: turn off. Owner only.
  - `POST /v1/statement-links/{id}/restore`: undo within 10 minutes, and only if no newer live link exists. Otherwise 409.
  - Public: `POST /v1/statement-links/view` (JSON) and `POST /v1/statement-links/pdf` (client layout, no note), the token in the body (ADR-364; replaces `GET /v1/public/statement-links/{token}`). noindex, same-origin, IP rate limit, open count.
- Data: `StatementLink` table. The token is never stored; it is an HMAC of the link id, looked up by digest. A partial unique index on `(organizationId, customerId, currency) WHERE revokedAt IS NULL` makes creation race-safe.

### Portal (`src/hosted`)
- **Superseded by ADR-355 point 9 (built):** no "Print / Save PDF" and no `StatementPrintDialog`. The ledger card's one **Statement** button opens MUT-9's drawer, which now starts with the format: For the client (PDF), For the accountant (PDF), Spreadsheet (CSV). The period is the card's, for every format. Currency, statement language and note (client layout only) show for the PDFs; Open PDF uses `openPdf`. Signed out only Spreadsheet shows.
- `StatementLinkSection` under the PDF fields: create, copy, open count, turn off (in-place confirm) with an Undo toast. Owner only, PDF formats only.
- Public route `/s#<token>` (token in the fragment, ADR-364) in `router.tsx`, served from `app.mtb3a.com`. Local strings for ar, he and en; noindex.

### Phone (Flutter)
- `statement_repository.dart`: pdf bytes, links, create, turn off, restore.
- `send_statement_sheet.dart`, opened from the ledger card ⋯ menu and the client screen. Make PDF → temp file → `ShareOut.shareFiles`, deleted after.
- `statement_link_section.dart`, owner only.

### Refusals and errors
- Turned-off link: 410 `STATEMENT_LINK_OFF`. Unknown, deleted client, closed account: 404 `STATEMENT_LINK_UNAVAILABLE`. The visitor sees the same page for both.
- Over 3000 lines: 422 `STATEMENT_TOO_LONG` ("Pick a shorter period").
- Empty period: the UI disables Make and Open ("No movements in this period").

## Reuse analysis

- `buildStatement` (MUT-478) for every figure. Keeps AC1 true by construction.
- MUT-640 PDF engine, fonts, RTL and page x of y. Refactor limited to the orientation option; issued-document PDF tests must stay green.
- MUT-560 share-link rate limiter and refusal style.
- `openPdf`, `download.ts`, `ShareOut` (existing seams).
- No new dependencies: the QR is built into pdfmake.

## Impact

- Touches `documentFrame` in `issuing/pdf`. Run `issuing/pdf/__tests__`.
- New table and migration `…_mut665_statement_links`. Warn before merge: a migration restarts the main dev server.
- Pepper rotation turns every statement link off; document in INFRA.md.
- Signed-out local mode does not register the PDF or link routes; signed out the drawer offers only Spreadsheet (ADR-355 point 9).

## i18n and l10n

- Portal and phone: ar and en keys for the dialog and the section only.
- Hebrew: PDF labels and the live page template only.
- Arabic months: Levantine names (كانون الثاني …).
- A note is typed text: capped at 500 characters, rendered through `kit.text`, never on the public PDF.

## Cost and scale

- PDF computed per request, never stored. One `statementSources` read and one render, capped at 2 concurrent.
- Public page: one indexed digest lookup plus the same read. IP rate limit bounds abuse.

## Infra

- No new services. Public page is a route on the existing portal host.

## QA scenarios (release-QA)

- Portal `qa/features/portal/client-statement.yaml` (built): `pdf-client`, `pdf-accountant`, `live-link` (create, copy, open `/s#…`, turn off, the off page). MUT-9's six `export-*` flows gain one step: pick Spreadsheet.
- iOS `qa/features/ios/clients.yaml`: `ios.clients.statement`, share the PDF through `RecordingShareOut`, flow `integration_test/qa/clients_statement_test.dart`.
- Fixture: one dataset, agreed before recording (see the open decision above).

## Estimate

About 24 hours: server PDF 7 h, links 4 h, portal 5 h, phone 5 h, QA 3 h.

## Open items

- The canvas's 665-Pages board still shows the old figures and `mtb3a.com/s/…`; the repo wireframes carry the P1 dataset and `app.mtb3a.com`. Redraw the board only if the canvas stays the reference.
- At build: move the layout glyphs from `.claude/designs/mut-665-statement/art/illustrations/` into `assets/illustrations/source/`, add them to `MOMENTS` in `scripts/validate_illustrations.mjs`, and run `npm run illustrations:generate` (generated code, so not done in the design commit).

## Art and motion (Claude Design, received 2026-11-29)

- **Layout glyphs:** `statement-layout-{client,accountant}[-selected][-rtl].svg` (56 × 76 and 76 × 56), in `.claude/designs/mut-665-statement/art/illustrations/`. Quiet = outline and bars at reduced opacity of the primary ink; selected = full ink, and the nuqta marks the pick. Converted for the generator: Claude Design drew the quiet state with `fill-opacity` / `stroke-opacity`, which the generator rejects; fill-only and stroke-only shapes now use `opacity`, and the ten outlined shapes with a fill are split into an opaque fill plus a translucent outline, which paints identically. All eight parse with `sceneFromSvg`.
- **Making the statement:** `docs/design/motion/2026-11-29/statement-making/` (key frames with `-rtl`, still, spec, reference MP4 and GIF). One 1800 ms pass of rows drawing from the inline start; nothing animates if the file is ready within 400 ms; the portal keeps a thin bar.
- **Live link:** `docs/design/motion/2026-11-29/statement-link/motion-statement-link-spec.md` (On chip 200 ms fade with a 350 ms fold, "Link copied" 2 s). It reuses the undo-toast motion with two changes: a 6 s drain bar, and Undo reopens the section when the restore call returns (a 409 shows the error toast instead).
- **Off page:** reuses `link-closed`.
- Hebrew wording check (D16), by a Hebrew reader.
- Confirm MUT-663 is merged. The build order needs it before 665, and it was not verified.
- Confirm `MMotion` and `ShareOut` exist in the Flutter repo.
