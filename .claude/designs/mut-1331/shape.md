# MUT-1331 Receipts library v2: Shape (epic-ops planner, 2026-12-06)

## Problem
Expenses › Receipts (`/p/$profileId/expenses/receipts`) is a grid with three tabs (To review / Filed / All) and Show more. A PDF shows a "PDF" tile (MUT-260 D5), images load the full original as a thumbnail (MUT-840), the only way to get several files out is the period download, and there is no way to narrow the list by date, source or type. At month or VAT-period end the owner (or their accountant) has to find "the receipts of Sep–Oct" and hand them over; today that means opening receipts one by one.

## Who
Freelancers and small-firm owners on the portal (desktop for bulk work, phone width for a quick look); read-only viewers on the same page (download is reading). Signed-out local mode has no receipts library (`receiptsLibrary: false`), so nothing here applies there.

## Jobs
- When my accountant asks for "Sep–Oct receipts", I want to narrow the page to those dates and download them as one zip, so I hand them over in one go.
- When I look for one receipt, I want to search by vendor or file name and see real previews (PDF too), so I recognise it at a glance.
- When I tidy up, I want to see what arrived by email vs upload, what the books check flagged, and what still has no date.
- Dates: two separate dates, usable together (Basel, comment 15915): **invoice date** (Filed: the expense's date; To review: the date read from it, else none) and **upload date** (`receivedOn`, any source). Each has its own from–to; sort on either.

## Success (PostHog, portal, release-only per ADR-236)
Today: no data. The portal sends no pageviews for this page and no receipts-library events exist (checked 2026-12-06: only `receipt_email_*`). New events: `receipts_filtered {filters: csv of kinds}`, `receipts_layout_changed {layout}`, `receipts_selected_downloaded {count, mode: ids|filter}`, `receipts_zip_refused {reason}`, `receipt_preview_opened {type: image|pdf, has_thumb}`. Success = zips downloaded per active profile at period end; share of PDF cards with a thumbnail ≥ 95%.

## Basel's cut (2026-12-06)
Dates only: invoice-date and upload-date ranges, "No date yet", sort by invoice date. No source, type, books-check or search filters; no layout toggle (list on desktop, grid on tablet/phone); no saved views. See ux.md.

## v1 scope (original, superseded where it conflicts with the cut above)
1. Server thumbnails (≈480 px WebP) for PDFs (page 1) and images (MUT-840), made after the clean scan, backfilled by the same sweep; cards load the thumbnail; fallback = today's behaviour.
2. Server list filters: invoice-date range, upload-date range, "no invoice date yet", source (Upload / Email), file type (image / PDF), books-check flagged, search (vendor or file name), sort (upload date ↑↓, invoice date ↑↓, amount ↓), matching count; all in the URL.
3. Selection zip: pick receipts (or "all N matching"), download one zip with originals + index.csv; cap 200 files / 500 MiB, said before anything is fetched.
4. Portal: filter bar, search, sort, grid or list layout, selection mode with a sticky bar.

## Later
- "From phone" as its own source (needs the Flutter app to tag uploads; separate ticket).
- Phone app (Flutter receipts tab) uses the new thumbnails and filters.
- Saved views (pending Basel; recommended: URL only in v1).
- Bulk actions beyond download (move, delete, file) — MUT-970.

## Out of scope
Local (signed-out) mode; merging PDFs into one PDF; other attachment kinds (expense attachments, invoices).

## Risks
Rendering untrusted PDFs on the API (only after ClamAV CLEAN, worker thread with time and memory limits, no scripting/eval); native image libs on node:22-alpine (musl builds must be verified in the Docker image); keeping denormalised receipt facts (invoice date, vendor, amount) in step with expense edits; zip of hundreds of photos (cap + streaming, ADR-248 writer).

## Open product questions (each with recommendation, pending Basel)
1. Layout of filters / selection / list (pick A/B/C wireframes).
2. To-review receipts with no read date under an invoice-date filter: excluded, plus a "No date yet" option (recommended).
3. Saved views or URL only: URL only in v1 (recommended); the URL is shareable and bookmarkable.
