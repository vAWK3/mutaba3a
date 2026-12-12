# MUT-713 Shape: invoicing on Malafat firms

Planner: epic-ops planner, 2026-12-11. Basel's decisions of 2026-11-23, amended 2026-11-29 (MUT-305 R2), 2026-12-04 (MUT-723 comments) and confirmed 2026-12-11 (Partners and Bookkeepers issue), are settled.

## Problem
A law firm connected to Malafat cannot issue a tax invoice, a receipt or a credit note anywhere. MTB3A turns issuing off for Malafat firms in three places (`server/src/issuing/invoicing-on.ts`, the gate in `server/src/routes/issuing.ts`, `income-invoices/gate.ts` MALAFAT_FIRM), because MUT-568 D1 kept them off until the roles and the setup owner were decided. They now are: MTB3A is the only store of documents, numbering, logo and the Tax Authority connection; Malafat edits the setup and shows the documents through MTB3A's API and stores nothing.

## Who it is for
- **Partner** (MTB3A OWNER) of a 2-10 person Arab law firm in Israel, at the desk in Malafat after a hearing or at month end, or on the phone when a client pays by transfer or cheque.
- **Bookkeeper** (MTB3A BOOKKEEPER, a new Malafat role): the firm's internal money person; sees money, never client files.
- Office admin, associates, interns (MTB3A SUBMITTER): see no documents.

## Jobs
- When a client pays, I want to issue the receipt (or invoice-receipt) on that payment from wherever I am, so the client has it the same day.
- When a retainer or a stage of a matter is due, I want to issue the tax invoice on the Owed for that matter, so it carries the matter and the allocation number.
- When something is billed outside Owed (a one-off consultation), I want to issue a free-standing document on a client and a matter.
- When an issued document is wrong, I want a credit note, so the books stay legal.
- When I open a client or a matter in Malafat, I want to see its documents and open each PDF.
- When the firm's address or VAT number changes in Malafat, I want the next document to carry it without touching the old ones.

## Success and the events that show it
- Share of Malafat firms with setup complete (`issuing_setup_changed {managedBy: MALAFAT}` and `firm_details_synced`, then a first `document_issued`).
- Documents issued on Malafat firms per week by app (`document_issued` gains `surface: portal|phone|malafat` and `managedBy`).
- Refusals by reason (`issuing_refused {reason, surface}`: `TWO_STEP_REQUIRED`, `ISSUING_SETUP_INCOMPLETE`, `HAS_DOCUMENT`, `ROLE`, `MATTER_REQUIRED`), to spot friction.
- Usage today: none (issuing is off on Malafat firms; Basel is the only real user, memory 2026-11-29). PostHog was not queried for this plan: the MCP would not switch to project 304889; the events above are the baseline from launch.

## v1 scope
1. Server: open the gate for Malafat firms to OWNER and BOOKKEEPER (one role row), through session and delegated token.
2. Two-step: delegated calls carry Malafat's asserted two-step; portal and phone use MTB3A's own (MUT-710).
3. Setup managed by Malafat: delegated read/write of numbering, logo, VAT type, Tax Authority connection; portal/phone read-only with `managedBy: MALAFAT`; firm details synced from Malafat apply from the next document.
4. Free-standing documents on a Malafat firm require a client and a matter of that firm.
5. Documents by client and matter for Malafat (list + PDF link), Partners and Bookkeepers only.
6. Portal and phone: issue from Owed, payment, or free-standing; credit note; read-only setup with "Managed in Malafat"; unavailable-offer reasons.
7. Malafat side (MAL tickets, mac-2): Bookkeeper role, setup screen, issue actions, documents on client/matter.

## Later
Documents in Malafat's client portal; emailing documents from Malafat (uses MTB3A's MUT-1297 copies first); bulk issuing at month end.

## Out of scope
Malafat storing any document, file or setting; issuing by Submitters; editing an invoiced record directly.

## Risks
- Two independent 2FA sources: a delegated token without Malafat's assertion must never issue (security, Opus build).
- Plan caps: MUT-1722 (in progress, another session) caps Malafat to its connected profile at Firm limits; issuing counts against the Firm plan's document metering, nothing new here.
- MUT-1368 (business and firm become one, Planned) changes how a "firm" is detected; this epic keys on `isMalafatFirm` / `managedInMalafat`, which MUT-1368 keeps.
- Firm-details sync overwriting issuer details a partner typed in MTB3A before connecting: Malafat wins from the connect onward (setup is managed in Malafat).

## Open product questions
- Q1 decided by Basel 2026-12-11 ("partners and bookeeps is the rule to keep and follow"): Partners (OWNER) and Bookkeepers (BOOKKEEPER) issue invoices, receipts and credit notes on a Malafat firm; Submitters never. Keeps MUT-305 R2 (`FIRM_ROLE_MATRIX` row `issuing`), overrides the 2026-11-23 "Partners only".
- Q2 (pick, inbox): the portal/phone layouts for the read-only setup and the issue entry points on a Malafat firm (three wireframe alternatives).
