# MUT-1400 Shape (epic-ops planner, 2026-12-08)

## Problem
An accountant knows each client by a number and a registration: their own client number (1xx companies, 2xx licensed dealers…), the ח.פ. or ת.ז., the withholding file. MTB3A knows a client profile only by its display name, and knows its VAT status only if the owner set up invoicing. So the accountant cannot find a client by what they have in hand, cannot keep their numbering, and cannot trust or fix the classification the client picked, which drives VAT period reminders and the documents a profile may issue. On the other side, a business owner cannot send a document straight to their own customer's email or phone.

## Who
Accountants with client books (desk on portal, phone and iPad); business owners setting up or editing a business profile; owners issuing documents to their customers.

## Jobs
- When a client calls or a letter arrives with a number, I want to type any number or name I have and land on that client, so I don't scroll a list of display names.
- When I take on a client, I want them numbered my way (by entity type, next free number), so MTB3A matches my office's files.
- When a client set themselves up, I want to see what they declared and correct it, so reminders and documents follow the real registration.
- When I open a client, I want every identifier, contact and status on one card, with one-tap copy, so I can fill a form or call them.
- When I open a business profile, I want one question about what I'm registered as, so the app sets itself up right; and my accountant can fix it if I get it wrong.
- When I issue a document, I want to send it to my customer's email (or phone) in one action, so I don't download and forward it.

## Success (PostHog, release builds, `surface` on each)
- `client_search_used {matched_field}` and `client_card_opened` on the desk: accountants use number/ID search (target: most desk sessions with 10+ clients use search).
- `client_number_set {source: proposed|typed}`: proposed numbers are accepted most of the time.
- `tax_identity_answered {vat_status, at: setup|prompt|settings}` and `tax_identity_later`: share of new business profiles with a status within 7 days.
- `tax_identity_edited {by: accountant}`: how often accountants correct what clients picked.
- `document_sent {channel: email|sms}` vs today's downloads.
No identifiers, names or numbers in any event (ADR-090 strict guard).

## v1
1. A profile's **tax identity**: legal name, trade name, business type (licensed dealer, exempt dealer, company, partnership, nonprofit), income-tax track (regular, small business; company implied), ח.פ. / ת.ז. (sealed), withholding file, VAT file if different. One source of truth that invoicing setup and VAT periods read (MUT-1406, ADR-474).
2. Setup asks the business type and, for individual dealers, the income-tax track as an explained step (Basel, 2026-12-08) (portal and phone), with Later → a Books check finding and one prompt on existing profiles (MUT-1409, phone ticket).
3. The accountant edits; the owner is told what changed; an owner's change of a registration field shows the accountant "Changed by the client" on that field until they open the client (MUT-1410). No approve step (Basel, 2026-12-08).
4. Accountant client numbers and private notes, ranges as a per-accountant setting with the meeting's ranges as default (MUT-1407).
5. Search clients by any name or number, folding Arabic and Hebrew spelling and digits, on the desk and the Who step (MUT-1408, phone ticket).
6. One client card on the desk (portal, phone, iPad) (MUT-1412, phone ticket).
7. Customer identifying details on one card, and send a document by email from it or from the document (MUT-1411 + server send ticket + phone ticket). SMS behind Basel's provider decision (own ticket).

## Later
Numbering per firm once business and firm are one (MUT-1368); client number in the accounting export (MUT-1162); registry check of ת.ז./ח.פ. against the Tax Authority (no open API); WhatsApp sending (MUT-1081 family); identifiers on issued documents beyond what MUT-566 already prints; Form 101 (MUT-1429).

## Out of scope
The Arabic عميل / زبون split everywhere (MUT-1433, epic MUT-1404); business type for document sets (services/retail, MUT-1416, epic MUT-1401); add-customer flows and registry lookup in Add client (MUT-714, MUT-699, MUT-650, epic MUT-566); two-way messages and invites (epic MUT-1403); legal declarations or signatures.

## Risks
- **PII:** ת.ז. is sensitive: sealed at rest (TokenBox, like payroll), digest for exact search, last 4 for display in lists, full number only on the card (audited), never in logs, audit metadata or analytics.
- **Two sources of the VAT status** (issuer details vs tax identity) drifting: ADR-474 makes tax identity the source, issuer `dealerType` a mirror written in the same transaction, and a backfill from issuer details.
- **Reminder behaviour change:** VAT periods follow the stored status; a profile whose status changes gets a new default period kind only when the accountant has not chosen one (ADR-343 d6 unchanged).
- **Numbering collisions** between colleagues of one office: per accountant in v1; MUT-1368 moves it to the firm.
- **Search scale:** client-side search over the desk list (hundreds of rows) is fine; a full ת.ז. is matched server-side by digest.
- **Phone contract drift:** Flutter models are hand-written; each phone ticket names the API version it mirrors.

## Open product questions (Basel's inbox; my recommendation goes ahead, marked *pending Basel*)
1. Hebrew word: an accountant's client vs a business's customer. Recommend A: לקוח for both (the market's word; desk surfaces already say whose).
2. One label per concept for the dealer/company number (three variants per language today). Recommend: "VAT file or company number" / «رقم المشتغل أو رقم الشركة» / «מספר עוסק או ח.פ.» everywhere one combined field remains; the new separate fields are "Company number (ח.פ.)" and "ID number (ת.ז.)".
3. Client numbering defaults: recommend A, the meeting's ranges as each accountant's default (companies 100s, licensed 200s, exempt 300s, partnerships 400s, nonprofits 500s, other 600s; 700+ free), editable per accountant.
4. Income-tax track values: recommend Regular / Small business (בעל עסק זעיר, real since 2025) / Company (implied by business type).
5. SMS for documents: recommend email now, SMS later via an Israeli SMS provider metered as plan usage.
6. Wireframes: pick A, B or C (ux.md).
