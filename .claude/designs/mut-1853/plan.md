# MUT-1853 · Tax details required (plan)

Epic MUT-1401. Planner: epic-ops `plan-mut-1853`, 2026-12-12. Branch `plan/mut-1853` (mini-crm).
Wireframes: `wireframes.html` (published as an Artifact; link on MUT-1853). UX: `ux.md`. Research: `research.md`.

## Basel's ask (2026-12-12, picked "Both")

1. A customer (زبون) marked as a business can't be saved, or invoiced, without its tax ID (ח.פ / ע.מ).
2. Every business profile fills its own tax details before it issues documents.
Individuals (Person customers, personal profiles) are unaffected.

## Shape

**Problem.** A business customer can be saved and invoiced with no registration number, so its tax invoice
can't carry the buyer's number and, above the Israel Invoices threshold, can't get an allocation number
(`needsAllocation` is skipped today when `customer.taxId` is null: `routes/issuing.ts` ~857). A business
profile's own tax identity (ADR-474) can stay at "Later" or lack its number while invoicing works, because
issuing checks only issuer details (address, city, phone|email) and the numbering answer.

**Who.** Owners and co-owners of business profiles who issue (portal and phone); bookkeepers who issue but can't
edit the profile's tax details; accountant offices that edit a client's customers (write grant, MUT-1725).

**Jobs.** When I add a business as a customer, I want to type its number once so every invoice to it is valid.
When I issue an invoice, I want to be stopped only by what I can fix now, and fix it without losing the draft.

**Success (PostHog).** `tax_details_blocked` per reason falls to near zero within two weeks of the flip;
`tax_details_fixed` / `tax_details_blocked` ≥ 0.8 (people fix and go on, rather than abandon);
`document_issued` count per issuing profile does not drop after the flip.

**v1.** Server rules behind `TAX_DETAILS_REQUIRED`; portal and phone screens per Basel's pick; events; QA.
**Later.** Registry lookup to fill a customer's number from the name (MUT-699); requiring the income-tax track.
**Out.** Person customers; personal profiles; receipts and payment requests (see Q2); Jordan/KSA rules.

## Decisions taken (technical, RULES §3)

- **D1 · One flag** `TAX_DETAILS_REQUIRED` (Terraform `tax_details_required`, default false; `/v1/me features`
  gets `tax_details_required` when on; `createLocalApp({ taxDetailsRequired })` for signed-out mode). Off: nothing
  changes. The flag turns on only after the phone build carrying the phone tickets is live (old builds would show a
  generic refusal), recorded in `docs/operations/before-release.md`.
- **D2 · Customer save rule (server).** `POST /v1/customers` with `kind: BUSINESS` and no `taxId` → 422
  `VALIDATION_FAILED`, `field: taxId`, `reason: TAX_ID_REQUIRED`. `PATCH` refuses the same when the result is a
  business without a number **and the patch touches `kind` or `taxId`** (switching to Business, clearing the number).
  Whether any other edit of an existing business customer is also refused waits for Basel's pick (Q1); it is one
  extra condition in the same helper (`customerTaxIdGap`). System writes are never refused: the office client link
  (`client-records/customer-link.ts`), CSV import (creates Person), the send action filling phone/email.
- **D3 · Issue rule (customer).** Document types in the jurisdiction pack's `issuing.customerTaxIdRequiredFor`
  (data, default `[TAX_INVOICE, TAX_INVOICE_RECEIPT, CREDIT_NOTE]`, *pending Basel Q2*) to a `BUSINESS` customer
  without `taxId` → 409 `CONFLICT`, `reason: CUSTOMER_TAX_ID_REQUIRED`, `details: { customerId }`. Applies to
  `POST /v1/issued-documents`, Issue all (`documents-due.ts`, per item `failed` with that reason), settle-and-issue.
  Preview and preview PDF are **not** blocked (a draft can always be looked at).
- **D4 · Issue rule (profile).** `setupMissing` adds `TAX_IDENTITY` for a business profile whose tax identity lacks
  any field in the pack's `taxIdentity.requiredForIssuing`: business type; legal name; the number by type
  (COMPANY, NONPROFIT, PARTNERSHIP → company number; LICENSED, EXEMPT → ID number or VAT file number). The income-tax
  track is not required (Basel, Q3, decided). The refusal stays `409 ISSUING_SETUP_INCOMPLETE` with `missing`
  including `TAX_IDENTITY` and a new `taxIdentityFields: ('businessType'|'legalName'|'companyNumber'|'idNumber')[]`.
  `GET /v1/issuing/setup` reports the same so screens show it before Issue. Malafat-managed firms: `missingItems`
  adds `{ item: 'taxIdentity', source: 'invoicing', required: true }` (the tax identity lives in MTB3A, not Malafat).
- **D5 · Existing data: no migration.** No schema change. Before the flip, the operator re-runs the idempotent
  `POST /jobs/v1/tax-identity/backfill-ids` (ADR-474) so dealers whose issuer `vatId` is their ID number pass, and runs
  the read-only count query in `docs/operations/before-release.md` (business customers without a number; business
  profiles that would be refused). Counts only, never names, in the log.
- **D6 · Roles unchanged.** Bookkeepers still can't edit the profile's tax identity (they get the refusal and, in the
  UI, who can fix it); offices with a write grant edit customers (so D2 applies to them) and never tax identity
  (MUT-1725); the individual accountant's `/v1/clients/{id}/tax-identity` door (MUT-1410) is untouched.
- **D7 · Contract.** Additive: two reasons (`TAX_ID_REQUIRED`, `CUSTOMER_TAX_ID_REQUIRED`), one `missing` value, one
  details field, one feature string. Contract minor bump, `openapi:check`. `COUNTED_REFUSALS` gains
  `CUSTOMER_TAX_ID_REQUIRED`. ADR in DECISIONS.md (next free number at merge).
- **D8 · Events** (`docs/analytics/events.json`, shipped by the server ticket so the phone can use them; amended
  after the UX pass, `ux.md` §9): extend `document_issue_refused.code` (`customer_tax_id_required`,
  `profile_tax_details_required`), `customer_saved` (`tax_id_added`, `where`), `tax_identity_answered.at`
  (`issue`, `before_issue`); new `customer_tax_id_required_shown` and `tax_details_required_shown`;
  `tax_details_owner_reminded` only if Q4 is yes. No numbers, names or ids in properties.
- **D9 · One store for the profile fix.** Any inline or screen fix of the profile writes
  `PUT /v1/profiles/{id}/tax-identity` (ADR-474 d2 mirrors legal name and dealer type into issuer details).
  Bookkeepers edit customers (`firm-roles.ts`) but not the profile's tax identity.

## Open product questions (Epic Inbox `pick`, recommended first)

- **Q1 (the pick).** Wireframe alternative A / B / C: where the requirement shows, what happens to existing records,
  what a blocked person sees. See `ux.md` for the recommendation.
- **Q2.** Which documents need the business customer's number: tax invoice, invoice-receipt and credit note
  (recommended), or every document including receipts and payment requests.
- **Q3.** Income-tax track required before issuing: no (recommended; it is not printed and Basel said MTB3A only asks
  for it).
- **Q4.** A bookkeeper's "Remind the owner" (push + mail): yes (recommended); adds a small server endpoint.
- **Q5.** A business customer abroad with no Israeli number: a "business abroad" choice with a country (recommended);
  adds `Customer.taxIdCountry` and a migration.
- **Q6.** Existing business customers without a number are caught only when invoiced, not at any next save
  (recommended with A).
- **Q7.** One name for the customer's number on phone and portal: «رقم المشتغل أو رقم الشركة» (recommended).

Wireframes: https://claude.ai/artifact/FoNNVbY929HVdcPR5zYHuw · Epic Inbox `mut-1853-1212193851`.

## Tickets (build order)

1. **MUT-1853 · Server** (rewritten): D1–D8. Size M. Build: opus (API contract the phone reads + issuing correctness).
   Builds now (no UI).
2. **Portal · business customer needs its tax ID** (CustomerForm, picker, issue drawer customer gap, list per pick).
   Size M. Build: sonnet. Waits on the pick.
3. **Portal · business profile's details before issuing** (issue drawer TAX_IDENTITY state, owner and bookkeeper
   paths, Business details return to the draft). Size M. Build: sonnet. Waits on the pick; after 2 (same drawer).
4. **Phone · business customer needs its tax ID**. Size M. Build: sonnet. Waits on the pick; after 1.
5. **Phone · business profile's details before issuing**. Size M. Build: sonnet. Waits on the pick; after 4.

The flag flips (D1) after 1–5 are merged and the phone build is live. The Client books guide (Confluence 35323905)
and the Issue documents guide are updated by the housekeeper after the release.

## QA scenarios (release-qa)

Portal `qa/features/portal/customers.yaml` and `issuing.yaml`; phone `qa/features/phone/…` (Flutter kit):
- `customer-business-tax-id-required`: new business customer without a number → refused on the field; valid number → saved.
- `customer-person-no-tax-id`: a Person saves without a number (unchanged).
- `issue-business-customer-missing-tax-id`: tax invoice to an existing business customer without a number → blocked
  as picked → number added → issued; draft kept.
- `issue-receipt-business-customer-no-tax-id`: a receipt to the same customer issues (Q2 default).
- `issue-profile-tax-identity-missing-owner`: owner on a profile with business type Later → blocked → fills → issues.
- `issue-profile-tax-identity-missing-bookkeeper`: bookkeeper sees who can fix it; nothing to edit.
- Each in ar and en, light and dark on one run; offline: the fix is kept as a draft and the issue waits.

## Review (plan-eng-review checklist, by the planner)

- Race: two devices; the customer gains a number on one while the other issues → the issue reads the customer inside
  the issue transaction (already the case), so the newer number prints. OK.
- Idempotency: a refused issue doesn't consume a number (refusal happens before `nextNumber`). Verify in tests.
- Issue all: one refused item never stops the rest (existing per-item contract). Test.
- Old phone builds: a new `missing` value they ignore → generic message; mitigated by D1 flip timing.
- Credit note to a customer whose number was removed later: still requires it (D3) — acceptable; the fix is one field.
- Local (signed-out) mode runs the same routes: tests in `src/hosted/local/__tests__` with the flag on and off.

## Basel's answers (2026-12-12, inbox mut-1853-1212193851)

- **Q1: A**, "with same UX as issuing a document to a new customer": the missing number on an existing business
  customer is filled with the issue flow's own inline add-customer fields, reused (refined in `ux.md`).
- **Q2:** tax invoice, invoice-receipt and credit note require it. Receipts and payment requests print a saved number
  and never ask.
- **Q3: not required** (Basel, 2026-12-12, decided). Issuing never blocks on the income-tax track; it stays asked in
  the one-time prompt and in Business details as today, and out of the pack's `requiredForIssuing`.
- **Q4: yes.** D10: `POST /v1/profiles/{id}/tax-identity/remind` (bookkeeper only; push kind `tax_details_reminder` +
  mail `tax-details-reminder` to owners and co-owners; once per profile per 24 h via
  `profile_tax_identities.ownerRemindedAt`; `GET /v1/issuing/setup` returns it).
- **Q5: yes.** D11: `customers.taxIdCountry` (nullable ISO-2, null = IL). The Israeli check digit and the business
  requirement apply only to IL; a foreign number is optional, free-form (1–32), never sent to the Tax Authority, and
  printed after its country code.
- **Q6:** existing business customers are caught only when invoiced (no next-save block).
- **Q7:** «رقم المشتغل أو رقم الشركة» everywhere, phone included.

MUT-1853 grows to L (one migration: `customers.taxIdCountry`, `profile_tax_identities.ownerRemindedAt`).

## After the pick (2026-12-12)

- A refined in `ux.md` / `wireframes.html` v2 (A only; B and C kept as history). The portal's «إضافة زبون «…»» would
  open the same inline panel instead of creating from the name: back to Basel as decision `mut-1855-1212195557`
  (rec yes); MUT-1855 waits on it, the rest moved to Planned.
- Moments pass: nothing for Claude Design. Icons reuse ErrorIcon (portal `src/components/icons/generated/ErrorIcon.tsx`,
  phone `lib/presentation/theme/icons/generated/error_icon.dart`). Motion: existing `--ease-spring` /
  `--duration-toggle`, opacity only under reduced motion. Phone haptics: light impact on «حفظ ومتابعة» and on a sent
  reminder, selection click on a field error or flagged fields, medium on a version conflict; the firm-only heavy
  impact on refusal stays. No sound.
- Status: MUT-1853 Planned (L, opus); MUT-1856, 1857, 1858 Planned (M, sonnet); MUT-1855 Backlog until the decision.
