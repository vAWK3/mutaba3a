# MUT-1416: what a business profile does (its activity)

Planner: epic-ops, 2026-12-08. Inputs: MUT-1417 D7 and D8, Basel's calls of 2026-12-08
("services first; no goods businesses"; "MTB3A keeps double-entry books for everyone"),
MUT-1406 (tax identity, built), MUT-1409 (Business details, planned).

## The two answers a business profile carries

1. **Business type** (legal and VAT form): licensed dealer, exempt dealer, company,
   partnership, nonprofit. Built in MUT-1406, asked at setup by MUT-1409. It already sets the
   document set (an exempt dealer issues receipts and payment requests only) and VAT periods.
2. **Activity** (this ticket): what the business does. The directives pick the bookkeeping
   appendix by main activity (§2(ב)); the accountant and the ledger's chart template
   (MUT-1279 Q1) need it.

## Decisions

- **A1. Values in v1:** `SERVICES` (default) and `LIBERAL_PROFESSION` (מקצוע חופשי: lawyers,
  accountants, doctors, engineers…). Goods businesses (retail, wholesale: delivery notes,
  inventory, order book, nameless retail receipts) are out (Basel). The enum is extensible.
- **A2. Never asked at setup.** Every business profile starts as Services; the owner (or the
  accountant with edit access) changes it in Business details. No prompt, no Books check
  finding (nothing is missing when the default fits). Principle: nothing to set up.
- **A3. It changes no document set and no Income step in v1.** The document set stays with the
  business type. "Double entry required" is not derived from it (Basel: double entry for everyone).
- **A4. Where it is used in v1:** shown in Business details; on the accountant's client card
  and desk (MUT-1412 reads the tax identity); a column in the accountant export / period pack
  (MUT-1162). Read by the ledger's chart template when MUT-1279 is built.
- **A5. Storage:** `profile_tax_identities.activity` (`ProfileActivity`, not null, default
  SERVICES), in `fieldChanges` like the other registration fields (OWNER | ACCOUNTANT).
  Personal profiles have no tax identity, so no activity.

## Copy

Label per the MTB3A glossary (Money in, 2026-12-08): "Business type" already names the legal form, so this one is **Line of business**, never "type". Internal name: activity.

| | ar | en | he |
|---|---|---|---|
| Field | مجال العمل | Line of business | תחום פעילות |
| SERVICES | خدمات | Services | מתן שירותים |
| LIBERAL_PROFESSION | مهنة حرة | Liberal profession | מקצוע חופשי |

## QA scenarios

`portal.profiles.business-details-activity`: open Business details of a business profile →
Line of business shows Services → change to Liberal profession → Save → reopen: Liberal profession; the
accountant's client card shows it. Phone: `ios.profiles.business-details-activity`, same steps.

## Tickets

| Key | What | Repo | Size | Build |
|---|---|---|---|---|
| MUT-1416 | Server field + portal field in Business details + export column | mini-crm | S | sonnet |
| new | Phone: the Line of business field in Business details | mutaba3a-flutter | S | sonnet |
