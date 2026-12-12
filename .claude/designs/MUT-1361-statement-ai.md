# MUT-1361: an AI fallback on statement rows for vendor, category and matching (epic MUT-1369, under MUT-790)

Decisions: Basel, 2026-12-07 (ticket and memory `statement-rows-to-profiles-mut-1358`). The receipt AI rules apply unchanged: opt-in per person, paid plans only, the monthly AI-read cap, the Anthropic API (memory `receipt-ai-fallback-decisions-2026-12-02`, override 2026-12-06). This brief takes the technical calls (RULES §3). ADR-535 records the build.

## Problem
Bank text such as "PAYPAL *ADOBE 4029357733" doesn't match vendor memory, so the row gets no category. The same-purchase rule (`expenses/similarity.ts`: same currency and amount, within 3 days) also misses a purchase that was charged in another currency or posted late. The person sorts these rows by hand.

## What the AI may fill (only where our rules left a gap)
Only **transaction** rows whose rules suggestion is `EXPENSE` qualify: never undecided or unreadable rows (ADR-362 "nothing guessed"), never a row the rules settled (dup, card total, own transfer, sign, LINK match, refund, Malafat), never income.

| Field | Rule first | AI when the rule found nothing |
|---|---|---|
| Vendor name | none | a clean vendor name from the bank text ("Adobe"), at most 80 characters |
| Vendor | `vendorCategoryOf` on the bank text | one of the profile's existing vendors (an id from the list sent). Never creates a vendor |
| Category | the vendor's last category: on the bank text, then on the clean name, then on the AI's vendor | one of the profile's live categories (an id from the list sent; the automatic Other is never offered). Never creates one |
| Link | `rankMatches` (same currency and amount, within 3 days) | one of the row's **wider candidates**: the profile's expenses with the row's original currency and amount (a purchase made abroad) within 3 days, or the row's own currency and amount 4 to 7 days away. These are expenses the rule cannot see, so the AI only has to judge whether the vendor fits |

**Ticket wording, noted on MUT-1361:** the AC "a same-amount expense 2 days away gets an AI LINK" is already met by the rules today: the rules link any same-amount, same-currency expense within 3 days, and the suggestion is a rules LINK. The AI link therefore covers the two cases the rule misses: the original amount and currency of a purchase made abroad, and a charge that posted 4 to 7 days after the purchase. Linking a row to a To-review **receipt** needs a receipt link kind in Confirm (today `link.kind` is only `expense`). That is out of scope here and filed as a follow-up.

## When it runs: once, when the read finishes
- The statement job (`bank-statements/job.ts`) reads the last window and builds the reading. It then works out the rules suggestions for the **upload's profile**, picks the qualifying rows, and makes **one** model call. The result is stored with the read in a new column, `bank_statement_reads.aiSuggestions` (JSON, nullable). Migration `20261212120000_mut1361_statement_ai` is additive. The read goes `DONE` only after the AI step, so the review opens complete.
- The context code (`suggestIn` in the route) moves to `bank-statements/context.ts`, so the job and the route load a profile's candidates, vendors and categories the same way. The route keeps its behaviour.
- One call per statement, text only. The call carries:
  - rows as `{i, date, text, amount, currency, original?}`
  - the profile's vendors as `{id, name}`, at most 200, most used first
  - its categories as `id: name`, at most 60
  - each row's wider candidates as `{id, date, vendor, amount, currency}`, at most 5
  
  No file, no image, nothing from another profile (ADR-371 d3). The model is `RECEIPT_AI_MODEL` (Haiku) with one forced tool, `suggest_statement_rows`, through `toolCallFields`. There is no Sonnet escalation: one statement means one read.
- At most `STATEMENT_AI_MAX_ROWS` (150) rows are sent, earliest first. A longer statement has its remaining rows read by rules only.

## The gate and the meter
- **Gate:** `loadReceiptAiGate(store, { organization: upload profile, uploaderUserId: read.uploadedByUserId })`. It needs the `RECEIPT_AI` flag, the uploader's opt-in, a paid plan for the payer of the upload's profile (the same payer the scan was metered to), and reads left under the cap. A gate that says no means no call, and the read is exactly today's.
- **New server flag `STATEMENT_AI`** (default false, refused without `RECEIPT_AI`). The server ships dark until the portal (MUT-1829) and the phone (MUT-1360) show the AI mark, because Basel's rule is that an AI value is never shown unmarked.
- **Meter after success:** the AI read is recorded only once the answer has parsed. It is recorded with `usage.record(usageEvent(…, { kind: 'AI_READ', detail: 'STATEMENT', entityKey: 'statement-ai:<readId>' }), cap)` and is idempotent by entity key, so a retried job never counts twice.
  - A timeout, a model error or an answer that doesn't parse means no count and rules only.
  - A `cap` answer at that point means another read took the last slot while we were calling: the answer is dropped, rules only.
  - `AI_READ` gets the detail `STATEMENT` in `usage/kinds.ts`. No migration is needed for that.

## How a stored AI answer is applied (each GET and Confirm)
`aiSuggestions = { v: 1, profileId, model, rows: { [rowKey]: { vendor?, vendorId?, categoryId?, linkId? } } }`. In `suggestIn`, after `suggest(...)`, `applyAi(results, ai, profileId, context)`, which is pure and runs only on rows still qualifying:
1. `vendor` (the clean name) applies wherever the row goes. It sets `suggestion.vendor`, and the vendor's last category in **that** profile is looked up by the clean name (still a rule: vendor memory).
2. `vendorId`, `categoryId` and `linkId` apply only while the row goes to `ai.profileId` (the upload's), and only if that vendor, category or expense still exists there and is live. A row moved to another profile keeps only the clean name, so nothing the AI picked from one profile shows in another (AC3).
3. Our rules always win: an AI category never replaces a rules category, and an AI link never replaces a rules match.
4. An AI link turns the suggestion into `LINK` with reason `match`, and the expense is added to `matches`. The person sees it, and the review picks it like any match.

`RowSuggestion` gains two optional fields: `vendor?: string` (the clean name) and `ai?: ('vendor' | 'category' | 'link')[]`, which lists the fields the AI chose. Both are additive in OpenAPI, and the contract gets a minor bump. Clients that don't know them see the suggestion they always got. **Confirm** uses the clean name as the expense's vendor when the person didn't edit the text (`textOf`: the choice's description, else `suggestion.vendor`, else the bank text).

Nothing is written before Confirm. A suggestion is what Confirm writes for a row the person leaves alone, exactly as with the rules today (ADR-362). The `ai` mark is how the person tells AI values apart.

## Privacy and telemetry
- No statement text in logs, Sentry or PostHog. The log line is `{ readId, phase: 'ai', outcome, code, model, rows, filled }`.
- `AiReadError` codes only; the SDK error is scrubbed (`aiErrorOf`).
- The prompt is never logged.
- Audit: nothing new. The read's own audit stays as it is.
- The event `statement_ai_read` `{ outcome, reason, model, rows_sent, filled_count }` goes through the receipts' API event path (`posthog-events.ts`, ADR-090 rules), plus `docs/analytics/events.json`.

## Out of scope
- AI choosing the profile.
- AI reading undecided or unreadable rows.
- Creating vendors or categories.
- Linking to To-review receipts (follow-up).
- The UI mark: portal MUT-1829, phone MUT-1360. Both wait for Basel's pick on the MUT-1360 wireframe (Epic Inbox `mut-1360-1212124655`).

## Tests (TDD)
- `bank-statements/__tests__/ai.test.ts` (pure):
  - which rows qualify
  - wider candidates (original currency, 4 to 7 days, never the rules' window)
  - parse: ids outside the sent lists dropped one by one, vendor trimmed and capped
  - `applyAi`: rules win, other profile gets the name only, archived category or deleted expense dropped, a link turns into LINK with the expense in matches
- `bank-statements/__tests__/ai-model.test.ts`: the Claude adapter over a stub `MessagesClient` (one forced tool, Haiku, text only, a scrubbed error).
- `__tests__/routes-bank-statement-ai.test.ts` (harness of `routes-bank-statement-split`, fake model). The cases map to the acceptance criteria:
  - **AC1:** PAYPAL *ADOBE gets Adobe and Adobe's last category, marked AI. Confirm writes vendor "Adobe".
  - **AC2:** a USD purchase charged in ILS links to the USD expense. Confirm links it and creates nothing.
  - **AC3:** a row moved to profile B keeps only the clean name, with B's own category through vendor memory.
  - **AC4:** each of these makes no model call, and the read equals the flag-off read: not opted in, Starter, at the cap, `STATEMENT_AI` off.
  - **AC5:** one statement meters exactly one `AI_READ`. A failing or unparseable model meters nothing and leaves the rules result. A job retry counts nothing more.
  - **AC6:** a SECRET in the bank text appears in no log line, report or event.
- Store contract: `aiSuggestions` round-trips through `finish` (memory and Prisma).

## QA scenarios (release-QA)
The server ships dark. The scenarios are recorded with the portal mark (MUT-1829, `portal.statements.ai-suggestions`) once that is built:
1. Opted in on Solo, a statement with "PAYPAL *ADOBE …" in a profile that has vendor Adobe: the row shows Adobe and Adobe's category, both marked. After Confirm the expense's vendor is Adobe.
2. Not opted in: the same statement shows no AI marks and no vendor names.
