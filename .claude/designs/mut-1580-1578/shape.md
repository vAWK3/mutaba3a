# MUT-1580 + MUT-1578 The business's details: Shape

epic-ops planner, 2026-12-09. One joint plan (Basel, 2026-12-09, comments on both tickets).

## Basel's decision (fixed, not re-asked)

The business's own identity and payment details are one piece, "the business's details":
1. Asked in an onboarding/setup step when the person sets up their profile.
2. Asked again, optional, on each new invoice they issue.
3. Never in the invoice template's setup: payment terms and the free-text bank box leave Style and defaults; the due date is per document.

## Problem

Three things about a business are asked in the wrong place or not explained. The invoice template's Style and defaults step asks for payment terms (a per-document term) and a free-text bank box that everyone sees, including people who never take transfers; neither is printed on the real PDF today (only on the setup preview: `pdf/model.ts` never reads `bankDetails`, and the due date isn't printed either). The sign-up toggle "We issue invoices in another system" is not understood (watched Arabic user), and switching it is a real fork in what MTB3A shows. A business that wants to be paid by transfer has nowhere structured to say so, and customers ask on WhatsApp "send me your account number".

## Who it's for

Business profiles (exempt and licensed dealers, companies) in Israel and Palestine, Arabic first. Owners and co-owners set the details; bookkeepers use them when issuing; accountants read them.

## Jobs

- When I set up my business, I want to say once how customers pay me (and give my account if by transfer), so every invoice tells them where to pay.
- When I issue an invoice, I want to see which account it will print, and change or skip it for this one, so a customer who pays cash doesn't see my account and a customer abroad sees my IBAN.
- When I'm asked "do you issue invoices elsewhere?", I want to understand it in one line, so I don't switch off something I need.
- When I issue a tax invoice or payment request, I want to set its due date there, from a sensible default, without having set "payment terms" anywhere.

## Success and events

- Share of new business profiles that answer the transfer question (yes/no, not skipped): `business_details_answered { pays_by_transfer: yes|no|skipped, surface, source: signup|profile_create|settings }`.
- Share of tax invoices / payment requests issued with transfer details printed: `issue_document_transfer { state: printed|changed|removed|added, doc_type, surface }` (sent with the issue).
- (i) opens: `issues_elsewhere_info_opened { surface, source }` (MUT-1578 AC).
- Due date changed from the suggestion: property `due_changed: bool` on the existing issue event.
- Today: Basel is the only real user (memory: no payers yet); no PostHog baseline worth quoting. Sign-up funnel step drop-off is checked after release.

## v1 scope

- Data: the business's receiving bank account(s) with printable transfer details (bank, branch, account number, account holder, optional IBAN; free-text bank name for non-Israeli banks), and a profile answer "customers pay by transfer: yes/no/unanswered". Reuses `PaymentAccount` (MUT-1472) BANK rows extended with transfer details; one account marked to print on documents.
- Setup: a "How customers pay you" moment in business sign-up and in creating a business profile (portal + phone), skippable; the issues-elsewhere toggle gets the (i) and the plainer label, there and in Invoices settings. Edited later in the profile's Business details.
- Per invoice: on tax invoices and payment requests, an optional transfer-details row prefilled from the profile (change account, add one, or leave off for this document). Hidden entirely for a profile that answered No (asked again only if they switch it on).
- Printed: the PDF prints the transfer details the document was issued with, and the due date (both missing today).
- Template: Style and defaults loses payment terms and the bank box (portal + phone); the letterhead preview loses them.
- Due date: per document, defaulted from the last due offset used for this customer, else on this profile, else the legacy payment-terms value, else none (due on the document date).

## Later

Several accounts per document; QR / payment link (Bit, PayBox) on the PDF; bank detail lookup from an account-confirmation letter scan; a payment-terms phrase (שוטף+30) printed.

## Out of scope

Card numbers or any full card data (never); changing MUT-1584's issued page; the Tax Authority step (MUT-1581); business customer fields (MUT-1582); tax identity fields (MUT-1406, done).

## Risks

1. **Security invariant of MUT-1472** ("only the last 4 digits are ever stored"). Printing transfer details needs the full receiving account number. Recommended: allow full transfer details only on BANK accounts the business marks to print on documents (its own receiving account, printed on every invoice it sends), never on CARD rows, never in logs/Sentry/PostHog; ADR override of MUT-1472 AC3 for that case. *Decision for Basel (security), queued; built with the recommendation.*
2. PDF renderer is also touched by MUT-1605 (PRINT copies): the server PDF ticket builds after MUT-1605 merges.
3. `InvoicingSteps.tsx` is being edited by MUT-1581 (Tax Authority step): the portal template ticket builds after MUT-1581 merges.
4. Old phone builds keep sending `paymentTermsDays` / `bankDetails` to `PUT /v1/issuer/defaults`: still accepted and stored, ignored for printing (no 4xx).
5. Existing free-text `bankDetails`: never printed so far; the Business details form offers a best-effort prefill parsed from it, which the owner confirms.

## Product questions (recommended answers; *pending Basel*)

- Q1 Layout A/B/C (wireframes).
- Q2 Full transfer details on the business's own printed account (security decision above). Recommended yes.
- Q3 A profile that issues elsewhere isn't asked the transfer question (nothing of ours is printed). Recommended yes.
- Q4 Due-date default = last offset for this customer, then this profile, then none. Recommended yes.
- Q5 Label: «أُصدر فواتيري في برنامج آخر» / "I issue invoices in another program" / «אני מפיק חשבוניות בתוכנה אחרת», with the (i) line. Drafts for the copy pass.
- Q6 Receipts and invoice-receipts don't print transfer details (already paid; they print the method). Recommended yes.
