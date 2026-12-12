# MUT-1027 research: suggestions that learn (vendor, category, amount)

Planner: epic-ops plan-mut-1027, 2026-12-12. Read with `ux.md` (ux-architect) and ADR-525 in `.claude/DECISIONS.md` (on this branch).

## 1. The person's life

- **Who:** a freelancer or a small business owner (and, on a firm profile, a bookkeeper logging for the firm). Logging happens on the phone, mostly iOS, right after paying: at the café counter, in the car after parking, at the fuel station, leaving the supermarket. One hand holds the phone, the other the card, the coffee or the receipt. Interruptions are constant (the queue moves, the car behind honks).
- **When:** the same purchases repeat on a rhythm: the café on weekday mornings, parking on the days at the client's office, fuel once a week, the internet bill monthly. A smaller group logs in batches at the desk (portal) at the end of the day or the week, with a pile of receipts, where the entry date is not today.
- **What they do today:** type the amount on Capture, open the Details sheet ("Anything to add?"), tap Vendor, and type or scroll for the same vendor they picked yesterday. With nothing typed the list is "most recent" only (ADR-183 §5), so yesterday evening's one-off sits above this morning's regular. On the portal the Add expense drawer has the same typeahead. Many skip the vendor entirely because it costs more taps than it is worth, which leaves the books thinner (no vendor → no category fill, no VAT fill on firms).
- **What it costs them:** 3-6 taps and some typing per expense, every day, in the exact moment they least want to spend attention. Missing vendors also weaken Books check, bills and the accountant export.

## 2. Usage (PostHog project 304889, test accounts filtered, 2026-10-01 → 2026-12-12)

| Month | `expense_recorded` iOS | portal | Android |
|---|---|---|---|
| 2026-10 | 43 | 1 | 3 |
| 2026-11 | 54 | 0 | 1 |
| 2026-12 (to the 12th) | 9 | 27 | 2 |

- About 140 expenses in 60 days from 13 distinct people (raw, before test filtering), mostly Basel and pilot testers ("no payers yet", memory 2026-11-29).
- `expense_recorded` has no property saying where the vendor came from, so today we cannot measure how often a vendor is set, typed or skipped. **MUT-1029 adds `vendor_source` to `expense_recorded`** so the epic's success metric (≥ 40% of new expenses on profiles with ≥ 30 expenses take their vendor from a suggestion) is measurable.
- Real history is small, so the replay in MUT-1028 runs on a synthetic generator of realistic rhythms first and on real profiles only as an aggregate-only operator run (no vendor names leave the database).
- Sentry: no vendor-typeahead errors to plan around (the route is a plain read).

## 3. Similar apps

Full notes with links: below, condensed from the research run (marks: [V] verified on a live/official page, [I] inferred, [?] not found).

- **YNAB** [V]: picking a payee fills its category; the default flips only when 2 of the payee's last 3 transactions used another category ("last wins" caused bad defaults after one fix). Fills only when the category is empty; never rewrites history. Mobile also offers the payee's next few recent categories. Nothing about time, weekday or amount.
- **Expensify** [V]: learns category per merchant, applies only to expenses with no category, not retroactive. No memory of past merchants in the merchant field, and users complain about it.
- **QuickBooks Online** [V/I]: vendor record has a manually set default category; complaints that it does not fire on every entry path (uploaded receipts). Bank rules are setup-first.
- **Xero** [I]: contact defaults (account, tax) set by hand; bank rules opt-in. Dext adds "this contact is always coded X" inference on top.
- **Toshl** [V]: learns category from corrections; tags ranked by frequency conditional on the chosen category.
- **Copilot / Monarch** [V]: name-matching rules that rewrite past and future transactions and cannot be undone; ML moves the second guess up after a correction.
- **Wallet (BudgetBakers)** [V, reviews]: users ask for a payee list that autocompletes after a few letters; templates stand in for it.
- **Regional:** Green Invoice / Morning [V] reads expense documents and lets the expense type and recognised VAT be changed at any stage; no supplier default memory found. Qoyod [V] has fixed default accounts for utilities, not learned. Daftra, iCount [?].

**Headline:** no app documents ranking the vendor list by moment (hour, weekday) or typed amount when nothing is typed. Everyone does "pick a vendor, then fill its category". MTB3A's ranking is ahead of the field; the risk is over-claiming in copy, not copying.

## 4. Content

- Words: Arabic «المورّد» / «البائع» are both in use; the portal and phone already say Vendor via `hosted.expenses.drawer.vendor` and `vendor` ARB keys, keep those. No new noun is needed: suggestions are the vendors themselves, so there is no "Suggested" label (minimal copy). Hebrew ספק is the existing term on the portal.
- No explainer ("because you often…"), no "learned" badge, no onboarding: the feature is invisible until it is right.
- Amount: show the vendor's usual amount as the amount itself in the field's own format (currency first per locale), never as a sentence.

## 5. Steal / avoid

Steal:
1. **YNAB 2-of-3 category:** the category a vendor fills is the one used in at least 2 of its last 3 expenses, else its last category (ADR-525 §6). One correction does not hijack it.
2. **Fill only what is empty, only the entry being logged** (YNAB, Expensify): the rule MTB3A already has (ADR-239, `vendorDefaultFills`).
3. **Infer, never ask** (Dext on Xero): no "set a default" screen, no rules editor.
4. **Conditional ranking** (Toshl): once a vendor is set, its category is offered first; once an amount is typed, vendors near that amount rise.
5. **Same behaviour on every path** (QuickBooks's failure): Capture Details sheet, phone expense form, portal drawer, signed-out local mode: one server ranking, one fill rule.

Avoid:
1. Rules that rewrite history (Copilot).
2. Setup-first rules with an empty first screen (Xero, Monarch): below the cold-start threshold the list is exactly today's recent list.
3. "Last wins" defaults (old YNAB).
4. Forgetting past vendors (Expensify): the ranking reads every vendor in the window, not only the 50 most recent (MUT-869).
5. Explaining the magic in the UI (all of them avoid it; so do we).

No competitor text or art is copied; patterns only.
