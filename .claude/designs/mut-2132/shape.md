# MUT-2132 Shape: Issue first

Epic: MUT-2132 (Highest; top of the MTB3A standing order, 2026-12-17). Planner: epic-ops, 2026-12-17.
Sources: the epic, MUT-2140/2141/2142, the pilot (livestock farm, `pilot-livestock-farm` memory), `research.md`, `code-survey-portal.md`, `code-survey-phone.md`.

## Problem
A business owner's income starts with a paper: a quote, a transaction invoice, a tax invoice or a tax invoice/receipt. MTB3A still leads most places with "Add income", and the issue form opens on a tax invoice whatever the client usually gets (portal: hard-coded at `IssueDocumentDrawer.tsx:193`; phone: `invoicing_providers.dart:511`). Once a document is issued, nothing says what comes next or shows the documents it is linked to: a tax invoice doesn't show its receipts, a receipt doesn't show the invoice it pays, and no screen shows the whole chain. The pilot knows the papers but not how they connect.

## Who
Owners and staff who issue on a **business profile that issues here** (licensed dealer, exempt dealer, company, nonprofit), on the portal (the pilot's main surface) and the phone. Not: personal profiles, businesses that issue in another system (`issuesInvoicesElsewhere`), the accountant's desk.

## Jobs
- When a client orders, I want to issue the right document straight away, so I don't record income and then come back to issue.
- When I pick a client, I want the type they usually get already chosen, so I don't think about it each time.
- When I open a document, I want to see what comes next and do it in one tap, so the paper trail is complete without me knowing the law.
- When I or my accountant ask "where does this invoice stand?", I want to see every linked document in order, so I can answer without searching.

## Success (PostHog 304889; one real user, so no baseline)
- `document_issued.type_source` (preference | last_to_client | last_by_business | default | chosen) and `type_kept` (bool): share of issues where the suggestion was kept (target ≥ 80%).
- `issue_document_started.from` per place, both surfaces (portal gets the event, MUT-2103): issuing starts from Issue, not from income-then-issue.
- `document_next_step_taken {from_type, to_type, main}`: share of follow-on documents started from the next step rather than from a blank form.
- `document_chain_opened {from_type}`: linked documents are opened.

## v1 scope
1. **Server, one source for both apps** (no UI; buildable now):
   - Suggested type per client: client's documents preference → last opening type issued to that client → last opening type this business issued → the pack's `defaultType`. "Opening" = not issued as the next step of another document (credit notes, receipts against an invoice, documents issued from a quote don't count). Never a type the business may not issue.
   - The flow map in the jurisdiction pack (`DealerRule.nextSteps`), per business type, and on each document read: `nextSteps {main, others[]}` and `chain[]`.
2. **Issue first** (portal + phone): wherever a business that issues here can add income, Issue document is the main action; recording without a document is secondary. The issue form preselects the suggested type; the person can always change it.
3. **Next step and linked documents** (portal + phone): each document page shows one main next step and the other legal ones behind it; the linked documents in order, each opening its own page; the next document starts with the same client, lines and the open amount.
4. **Words**: Issue from quote replaces Convert (Basel, 2026-12-17, glossary Question 2); transaction invoice is חשבונית עסקה / فاتورة صفقة everywhere; Next step and Linked documents are new glossary rows, approved with the wireframe pick.

## Later
Receipt covering several invoices at once (Morning's pattern; needs the multi-document receipt, MUT-1325 follow-up). Delivery note → tax invoice steps (MUT-2143, once delivery notes exist: the flow map gains rows, no redesign). Customer accepts a quote by link (MUT-2010).

## Out of scope
Personal profiles; businesses that issue elsewhere; new document types; donation receipts (MUT-2060); issuing without the person's tap; the portal's business Home layout (MUT-2131/2145 places Issue there; this epic supplies the action and the suggestion).

## Risks
- **Legal flow map**: a wrong step is a wrong document. Mitigation: the map lives in the pack with contract tests; `DOCUMENT_FLOW` stays off until the accountant has reviewed `flow-map.md` (MUT-1325 comment).
- **Suggesting a wrong type silently**: always shown, always changeable, and the analytics record whether it was kept.
- **Overlap with MUT-2131/2145 (portal Home), MUT-1956 (customer step), MUT-2103 (portal issue event), MUT-2025 (document-backed states)**: see "Overlaps" in `plan.md`.
- **Old phone builds** ignore new response fields (additive only).

## Product questions (Basel)
1. Wireframe pick A/B/C (MUT-2140). *Recommended in the inbox item.*
2. New words Next step / Linked documents (ar/he) approved with the pick.
3. Accountant review of the flow map, before `DOCUMENT_FLOW` goes on. *Recommended: send `flow-map.md` to the pilot accountant; build behind the flag meanwhile.*
Settled without asking (technical, RULES §3): suggestion order (the ticket's), what counts as "opening", flags, API shape.
