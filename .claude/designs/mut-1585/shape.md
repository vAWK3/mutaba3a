## Shape (epic-ops planner, 2026-12-10)

**Problem.** The issued-documents list (Income › Documents on the portal and the phone, and a client's Documents tab) shows only the newest 50 documents, says "Issued" for nearly every row, and offers nothing but opening one document at a time. To answer "who hasn't paid and did I even send it?", a person opens each document. To send ten unpaid invoices, they send ten times. To give the accountant last month's documents, they download them one by one. iCount (the customer's comparison) does filter → select all → act.

**For whom.** The owner or bookkeeper of a business profile that issues documents (portal at a desk for batch work, phone for "send me the March invoice"). An accountant with a read grant reads the same list (state, preview, download; never send).

**Jobs.**
- When I sit down at the end of the week, I want every unpaid document that hasn't gone out, so I can send them all at once.
- When a customer asks for an old invoice, I want to find it by their name, its number or its amount, so I can send it while they're still on the line.
- When the month closes, I want last month's documents in one file, so my accountant has them.
- When I open a document from the list and come back, I want the list exactly as I left it, so I don't redo my filters.

**Success.**
- A person goes from the list to "N sent" in one filter, one select-all and one send (acceptance 1).
- Coming back from a document lands on the same filters, search, sort and scroll (acceptance 2).
- Same on phone and desktop, in ar/he/en (acceptance 3).
- PostHog: `documents_list_filtered` (which chip, search used, sort), `document_preview_opened` (surface), `documents_bulk_sent` (count bucket, skipped reasons), `documents_zip_downloaded` / `documents_zip_refused`. Watch: share of sends that come from bulk vs single; share of list opens that end in a filter.

**v1 scope.**
1. Server: the list filters by state (Unpaid incl. Partly paid, Overdue, Paid, Cancelled) and delivery (Not sent), searches customer name, document number and amount, sorts by date or amount (both directions), pages properly, and returns per-chip counts. One state derivation (MUT-1605) for list and page.
2. Server: send many documents in one request (only to customers with an email and consent on record; the rest come back as skipped with a reason) and a zip of selected documents (kept original, else a signed copy; never a counted copy).
3. Portal (Income › Documents and the client tab): status chips with counts, state per row with the MUT-1584 words, search, sort, Show more, all in the URL. Row opens the document beside the list. Select rows (or all matching) → Send, Download.
4. Phone: the same chips, state per row, search and sort; row opens the document without losing the list; long-press to select → Send, Share the zip.
5. Analytics events above, in `events.json` first.

**Later.** Saved views; reminders (manual Send reminder on Overdue, then automatic); WhatsApp bulk; mark as handled; bulk record payment (Daftra/Xero batch deposit); CSV export of the list; Files list (`/documents`) search.

**Out.** The Files list (`/p/$profileId/documents`, attachments): not this epic. Converting money between currencies: never (ADR-004; counts only, no cross-currency totals). The issue flow and the document page itself (MUT-1584, done).

**Risks.**
1. State lives in memory, not SQL: filtering by state must read more rows than it returns. v1 scans with a per-request cap; a stored state column is the follow-up if a profile passes a few thousand documents (tech-debt ticket).
2. Bulk send and consent: MUT-1184 consent is per address. Bulk can't collect it for many customers at once without a product/legal decision → v1 skips them (Q2).
3. Rate limit 60 sends/hour/profile: a bulk of 50 uses most of it. The cap per bulk is 50 and the answer says how many were held back.
4. Zip and the original/copy rule: zipping must not produce a counted copy (the first counted copy is the original). Reuse the period-downloads rule (kept original, else signed copy, write nothing).
5. Phone has no single Send yet (MUT-1439). Phone bulk send uses the new bulk endpoint and does not wait for it, but consent capture on the phone does.

**Product questions (recommended answer; *pending Basel*).**
- **Q1 — Which chips?** *Rec:* All · Unpaid · Not sent · Overdue · Paid · Cancelled, each with its count; one chip at a time, plus "Not sent" combinable with Unpaid (Unpaid + Not sent = the acceptance filter). Partly paid is inside Unpaid. Not sent shows only while MTB3A can send (MUT-1584 Q8).
- **Q2 — Bulk send to customers with no consent on record?** *Rec:* skip them and say so ("3 skipped: need consent"), with a tap that filters the list to them; consent stays per document (Send drawer). No bulk consent checkbox in v1.
- **Q3 — Sent documents inside a bulk selection?** *Rec:* send again (the person chose them); the confirm says "2 already sent".
- **Q4 — Cap per bulk send:** *Rec:* 50 (iCount's number; fits the hourly limit). Zip: 200 (receipts zip).
- **Q5 — Files in the zip named?** *Rec:* "{type} {number}.pdf" in the profile's language (e.g. «فاتورة ضريبية 1047.pdf»), plus nothing else (no index.csv in a selection zip).
- **Q6 — Layout:** three alternatives in the wireframes (pick).
