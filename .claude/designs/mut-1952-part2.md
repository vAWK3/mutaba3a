# MUT-1952 part 2: every refusal says what to do next, and offers help (design brief, DRAFT)

Epic MUT-566. Part 1 (merged, ccb0fe9d4) made every refusal visible, added `src/hosted/data/issueRefusals.ts` (`GENERIC_CODES`) and the server log `issuing_request_refused`. This brief is planning only: no product code until Basel approves the wireframe and the copy.

Sources read: MUT-1952 and its two comments; `issueRefusals.ts`; `server/src/routes/issuing.ts`, `issuing/*.ts`, `routes/tax-authority.ts`, `routes/support.ts`, `routes/threads.ts`; `src/hosted/support/*`, `src/hosted/conversations/*`; the phone's `issue_document_screen.dart`, `core/api/api_client.dart`, `core/errors.dart`.
Copy: `mut-1952-refusals-copy.md`. Wireframes: `mut-1952-wireframes/index.html` (options A, B, C).

## 1. Problem and acceptance criteria

Part 1 left: a per-code next step, Ask for help, new copy for 40 codes (4 Tax Authority, 21 own checks, 15 envelope), and the phone. Acceptance (from the ticket, sharpened):

- [ ] Every code in `GENERIC_CODES` has its own line or a shared line, and an action (or Ask only), portal and phone, from one map; a test fails on an unmapped code on both.
- [ ] Ask for help on every refusal where the person is signed in: to the accountant when the profile has one, else a support ticket with code, request id and draft. Nothing is sent without a tap; the person sees and can edit the text first.
- [ ] The draft survives (part 1 tests it; Ask keeps it too).
- [ ] The phone shows the request id (copyable) and has the same map and Ask.
- [ ] Events fire (section 6). Release-QA scenarios pass (section 7).

## 2. Code inventory (server source, what the person can do)

`GENERIC_CODES` today (40). `src` = where it is raised on the issue path; **action** = what the person can do.

### Tax Authority (the first four)
| Code | Raised at | Status | Fires when | Action |
|---|---|---|---|---|
| `ALLOCATION_REFUSED` | `routes/issuing.ts:413` (`allocationError`, outcome `refused` from `jurisdictions/il/tax-authority/service.ts:264`) | 422 `VALIDATION_FAILED`, `details.errors[{code,message,param}]` | The approval call answered coded errors that are not 460/461 (`client.ts:277-280`). | Fix the client's number or the amounts; or a manual number (MUT-711); Ask |
| `ALLOCATION_HELD` | `issuing.ts:411` (outcome `held`, `service.ts:262`; codes 460/461, `client.ts:228`) | 409 `CONFLICT`, `details.choices`, `details.message` | The Tax Authority withheld the number. The held request stays open there. | Issue without a number (re-send with new key and `withoutAllocation.heldKey`, which reports CONTINUE); Cancel (`POST /v1/issuing/allocation-decisions` CANCEL); Ask for a review (FURTHER_OBJECTION); Ask |
| `TAX_AUTHORITY_UNAVAILABLE` | `issuing.ts:415` (outcome `unavailable`, `service.ts:257,269`) | 502 | Network error, 5xx, timeout. Nothing issued. | Try again (same key, safe); or manual number; Ask |
| `ALLOCATION_GRANT_NUMBER_MOVED` | `issuing.ts:418` (`issuing/allocation-grant.ts:27`) | 409 | A retry of the same request would take another document number than the one a granted number was recorded for (ADR-556). | None of the person's: the operator settles the grant. Ask only |

Also on the path with a line already, but no action yet: `TAX_AUTHORITY_NOT_CONNECTED` (`issuing.ts:409`; the same code for a missing token and for an expired or revoked connection, `service.ts:252,267`), `ALLOCATION_NUMBER_REQUIRED` (`:646`), `ALLOCATION_NUMBER_MOVED` (`:421`), `ALLOCATION_NOT_NEEDED` (`:633`).

Two findings that change the work:
1. **The portal has no UI for a held allocation.** `allocation-decisions` and `withoutAllocation` exist only in the API schema (`src/hosted/api/schema.d.ts`); the drawer never calls them. The phone says "Continue in the portal" (`issueHeldBody`), which has nowhere to continue. Part 2 must build the held choices (portal), or the phone's text points at nothing.
2. **The phone shows a Tax Authority outage as "the document may have been issued".** `issueFailureOf` sends every `serverError` with status >= 500 to `unknown` (`issue_document_screen.dart:137-141`); a 502 `TAX_AUTHORITY_UNAVAILABLE` is a definite "nothing was issued". `api_client.dart` already special-cases Stripe's 502 (`stripeUnavailableReason`); the same is needed for this code.

### Our own checks (21)
| Code | Raised at | Action |
|---|---|---|
| `LINES_REQUIRED`, `TOO_MANY_LINES` | `issuing/compose.ts:195-196` (max 200) | Go to the lines |
| `DESCRIPTION_REQUIRED`, `DESCRIPTION_TOO_LONG` | `compose.ts:199,201` (max 300) | Go to the line |
| `AMOUNT_INVALID` | `compose.ts:204` (negative price) | Go to the line |
| `CURRENCY_NOT_SUPPORTED` | `compose.ts:188` | Change to shekels |
| `CURRENCY_MISMATCH` | only in the published reason list (`schemas.ts:4009`); no raise found on the issue path | Same line as above; verify when it can fire |
| `FX_RATE_INVALID` | `issuing/fx.ts:52` | Edit the rate |
| `FX_RATE_NOT_APPLICABLE` | `issuing.ts:951` | None (form never sends it) |
| `FX_RATE_FIXED_BY_ORIGINAL` | `issuing.ts:957` | None |
| `VAT_TREATMENT_NOT_APPLICABLE`, `VAT_TREATMENT_FIXED_BY_ORIGINAL` | `issuing/export.ts:56,51` | None |
| `CHEQUE_DETAILS_REQUIRED` | `issuing/payment-method.ts:11` | Go to the cheque fields |
| `REFERENCE_REQUIRED` | `issuing.ts:727`, `issuing-payment-lines.ts:64` | Go to the field |
| `PAYMENT_OR_PAYMENTS` | `issuing.ts:1002` | None |
| `PAID_PART_NOT_ALLOWED` | `issuing.ts:920` | None |
| `FIELD_NOT_ALLOWED_FOR_TYPE` | `issuing.ts:993` | None |
| `FEATURE_OFF` | `issuing/transfer.ts:88`, `export.ts:46`, `issuing.ts:710` | None |
| `VAT_ID_INVALID` | `issuing.ts:830,1123` (setup routes) | Open the invoicing setup |
| `COUNTRY_LOCKED` | `issuing.ts:826,1120` (setup routes) | None |
| `JURISDICTION_NOT_LIVE` | `issuing/jurisdictions.ts:31` (setup) | None |

### Envelope (15)
`CONFLICT`, `NOT_FOUND`, `VALIDATION_FAILED` (a reason the map doesn't know), `UNAUTHENTICATED`/`SESSION_EXPIRED` (sign in again), `INSUFFICIENT_SCOPE` and `READ_ONLY_PROFILE` (role, `issuing.ts:504-506`), `PERIOD_CLOSED` (`app-shell.ts:192`, a date in a closed month: the person can fix it), `IDEMPOTENCY_KEY_REQUIRED`/`_REUSED` (client bugs), `OPERATION_IN_PROGRESS`, `RATE_LIMITED`, `INTERNAL`, `NETWORK`, `UNKNOWN`.

**Codes the person can never cause from the drawer** (they keep a short line plus Ask for help, group `NOT_ISSUED`): `FEATURE_OFF`, `FIELD_NOT_ALLOWED_FOR_TYPE`, `PAID_PART_NOT_ALLOWED`, `PAYMENT_OR_PAYMENTS`, `FX_RATE_NOT_APPLICABLE`, `FX_RATE_FIXED_BY_ORIGINAL`, `VAT_TREATMENT_NOT_APPLICABLE`, `VAT_TREATMENT_FIXED_BY_ORIGINAL`, `COUNTRY_LOCKED`, `JURISDICTION_NOT_LIVE`, `VALIDATION_FAILED`, `CONFLICT`, `NOT_FOUND`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `INSUFFICIENT_SCOPE`. The form never sends these fields or headers wrongly; a hit means a stale client or a flag out of step. Not changed: the ones that carry a message in part 1.

Groups (shared lines) are in the copy deck: 20 groups cover the 40 codes.

## 3. Ask for help: flow and APIs

**Rule (ticket):** the profile has an accountant: a message to them with the draft attached; otherwise a support ticket. Nothing is sent without the person's tap. Both exist; no new endpoint is required for v1.

1. **Who.** `useConversationsOn()` (`accountant_threads` in `/v1/me` features, `useConversations.ts`) and `GET /v1/threads?profileId=` returns `threads` (accountant threads, with live access) and `startable` (accountants with an ACTIVE grant and no thread). The phone has `ConversationRepository.list/start/write` already.
2. **To the accountant.** One live thread or one startable accountant: use it. `POST /v1/threads {profileId, grantId}` (start or get, Idempotency-Key), then `POST /v1/threads/{id}/messages {body}` (Idempotency-Key). Body max 2000 characters (`CONVERSATION_BODY_MAX`). `409 THREAD_ENDED` (access ended) falls to support with the line "Your accountant no longer has access". Several accountants: a small picker in the sheet (name chips). Cadence, quiet hours and 429 are the thread API's (`deferredUntil`: the message shows at once either way).
3. **To support.** `POST /v1/support/threads {category, body, context, profileId, channel}` (Idempotency-Key, `SUPPORT_DESK_ENABLED` and `support` in features; AskDrawer's "error door" already opens it with `errorRequestId`). Category: `tax_authority` for the Tax Authority codes and `TAX_AUTHORITY_NOT_CONNECTED`, else `money`. Body max 5000.
4. **What is attached ("the draft").** The draft is a text summary written into the body: document type, client name, date, total and currency, one row per line (at most 10, line description and amount), plus code and request id. The person sees the whole text in the sheet, can edit it, and can turn "Attach the draft" off (the code and reference stay). No email, phone number, address or note fields. This needs no server change: both APIs take text. A structured attachment (a card the accountant can open and copy into their own issue) would need a message `attachment` field on both threads: not in v1 (open question 3).
5. **Code and reference for support staff.** The context allow-list (`support-schemas.ts` `ContextInput`) has no error code. Server change S1: add `errorCode` (string, `[A-Z0-9_]{1,64}`) to the allow-list, to the operator thread view, and to the support desk's context line; the request id goes in `lastRequestIds` and `lastErrorId` as today. The code is also written in the body, so support works before S1 ships.
6. **No desk, no accountant.** Ask for help is hidden (as `AskHelpAction` is today). The reference and Copy remain. Signed out (local mode, or a session that ended): no Ask; `SESSION` shows Sign in.
7. **Default recipient** is the accountant when there is one (the ticket's rule). The sheet offers "Ask MTB3A instead" when both exist. `ALLOCATION_GRANT_NUMBER_MOVED`, `INTERNAL` and the `NOT_ISSUED` group are system faults: support first, with "Ask your accountant instead" (open question 2).
8. **Existing code to reuse.** `AskHelpAction` (`src/hosted/support/AskHelpAction.tsx`) shows only for unexplained save failures; it becomes the shared button, with a `target` and a prefilled body. `useSupportDrawers().openAsk({door:'error', errorRequestId})` stays the support path; `contextPack.ts` stays the context builder. Phone: `SupportRepository.open`, `ConversationRepository.start/write`, `ApiError.requestId` (already carried, "never shown": it becomes shown).

## 4. The map, one source for both clients

- Portal: `issueRefusals.ts` gains `{ key, group, actions[], help: 'accountant' | 'support' | 'none' }` per code instead of only a key; `GENERIC_CODES` ends empty and the test asserts it. Groups are the copy deck's.
- Phone: `issueFailureOf` becomes a table of the same groups; the enum `IssueFailure` grows by the groups, and `ApiError` needs the envelope `code` as well as `reason` (today only `reason` is read, so codes like `INTERNAL`, `RATE_LIMITED`, `PERIOD_CLOSED` cannot be told apart).
- One pinned list keeps them in step: a script in this repo exports the codes and their groups to JSON (`scripts/export-issue-refusals.ts`), copied into the phone as a test asset like the guides bundle (pin the sha256). The phone test reads it and fails on any code without a group, and on any group without an ar/en/he string.

## 5. Server changes (list)

| # | Change | Needed for | Size |
|---|---|---|---|
| S1 | `errorCode` in the support context allow-list, operator view and desk line; openapi + tests | support can read the code | S |
| S2 | None for accountant messages (text) | | none |
| S3 | `ALLOCATION_HELD`: expose the held request's key on the refusal (`details.heldKey` = the request's Idempotency-Key) so the phone can resume after a reload; today the client must remember it | held choices survive a reload | S |
| S4 | Optional: map the Tax Authority's `errors[].param` to our field (`details.field`: the client's number, an amount) so "Check the client" can focus the field; params are learned in the sandbox (`client.ts:224`) | refused action precision | S (after learning the params) |
| S5 | Verify `CURRENCY_MISMATCH` can fire on the issue path, else drop it from the map | inventory | XS |
| S6 | Held choices on the phone (`allocation-decisions` needs `requireTwoFactor`, scope `issuing:write`; the phone has the two-step prompt) | only if Basel wants in-app (open question 1) | none (client) |

No migration, no flag. API 1.x additive.

## 6. Analytics (never skipped)

Existing: `document_issue_refused {doc_type, code, currency_kind}` (`portalAnalytics.ts`, `ISSUE_REFUSAL_CODES` lists 10 codes plus `other`; the list grows to the groups' codes so no refusal is `other`), `support_ask_opened {door}`, `support_message_sent`, `accountant_thread_*` events. New, same names on web and phone (`surface` property):

| Event | Properties | When |
|---|---|---|
| `issue_refusal_action` | `code`, `group`, `action` (fix, manual_number, retry, connect, issue_without, cancel_invoice, review, sign_in, change_date, open_setup) | the person taps an action in the refusal |
| `issue_help_opened` | `code`, `to` (accountant, support) | Ask for help sheet opens |
| `issue_help_sent` | `code`, `to`, `with_draft`, `edited` | the send succeeded |
| `issue_help_failed` | `code`, `to`, `reason` | the send failed (not sent) |
| `issue_allocation_decision` | `choice` (continue, cancel, review), `result` | held choice reported |

No amounts, names, numbers or free text in any event. The server already logs `issuing_request_refused` (status, code, reason, request id).

## 7. QA scenarios (release-QA)

Portal (`qa/features/portal/issuing.yaml` + specs; web, Playwright):
1. `refusal-tax-authority-refused`: sandbox client returns a refused answer; the line, Check the client focuses the number, Enter a number by hand shows the number field; the draft is intact.
2. `refusal-held-choices`: held dealer (sandbox 777777723): the three choices; Issue without a number (after confirm) issues without a number; Cancel reports CANCEL; Ask for a review reports FURTHER_OBJECTION.
3. `refusal-outage-retry`: Tax Authority stubbed unreachable; the line; Try again issues once the stub answers; one document, not two.
4. `refusal-expired-connection`: expired token: the not-connected line; Connect; the draft is kept after returning.
5. `ask-help-accountant`: a profile with an accountant: Ask opens the message, send; the accountant's thread shows it with the code and request id.
6. `ask-help-support`: a profile without one: a support thread in the desk with category, code, request id, draft text; nothing is sent before the tap.
7. `map-complete`: unit test, not a recording: every code in the map has ar/en/he.

iOS (`qa/features/ios` in the Flutter repo's QA, phone on "QA iPhone"; "QA iPhone Small" for the line lengths):
1. refused (a Tax Authority refusal), 2. held, 3. outage (the "nothing was issued" line, not the "may have been issued" one), 4. expired connection, 5. Ask for help to the accountant, 6. Ask for help to support, 7. the request id is shown and Copy works.
Re-run rule: only these flows; no other flow is touched (the change is the issue screen and its map).

## 8. Reuse and impact

Reuse (COMPONENT_REGISTRY): `Drawer`, the banner slot (DESIGN.md), `AskHelpAction`, `AskDrawer`/`contextPack`, `conversationsApi`, `CopyField`, `hosted.issue.fx.tryAgain`, `hosted.issue.reference`. New: `RefusalBanner` (line, actions, reference), `AskForHelpSheet`, `heldDecision` helpers. Impact: the issue drawer, `IssueDocumentDrawer.tsx` (refusal block and `refusalMessage`), `issueRefusals.ts` and its test, i18n ar/en/he, `portalAnalytics.ts`; phone: `issue_document_screen.dart`, `errors.dart`, `api_client.dart`, l10n arb x3, support and conversation providers.
i18n: ar first, en, he (ADR-354); Arabic through `docs/i18n/arabic-copy.md`; draft until Basel approves. Cost: none (no new infra).

## 9. Wireframe options (three; recommendation A)

- **A, banner in place** (recommended): DESIGN.md's banner slot with the actions inside; the form and footer do not move; Ask is a pane (portal) or sheet (phone).
- **B, footer takes over:** the footer's primary becomes the next step; Ask at the footer start; sheet.
- **C, result pane:** the refusal replaces the body: icon, line, stacked actions, Ask, Back to the draft.
Judged against /apple-design (spatial consistency, feedback near the cause, restraint, interruptible): A keeps the draft and the field at fault on screen and moves nothing; B changes the meaning of the primary and puts a destructive choice beside it; C is calm but hides the draft. Icons: all from the custom set (Error, Pending, Offline, Support, Accountant, Copy, Refresh); missing, optional: a distinct "held" mark and a "review" mark.

## 10. Ticket split

| Ticket | Scope | Size |
|---|---|---|
| Server (new, child of MUT-1952) | S1 `errorCode` in support context + operator view; S3 `heldKey` on the held refusal; S5 verify `CURRENCY_MISMATCH`; openapi | S |
| Portal A: the map and lines | groups, actions, all lines ar/en/he (after approval), test fails on unmapped, `ISSUE_REFUSAL_CODES` complete, analytics `issue_refusal_action`, QA 1,3,4,7 | M |
| Portal B: held choices | Cancel, Issue without a number (confirm), Ask for a review; 2FA; QA 2 | M |
| Portal C: Ask for help | sheet, recipient rule, accountant thread and support ticket, draft text, events, QA 5,6 | M |
| Phone A: the map and request id | `code` on `ApiError`, the 502 case, the table, the JSON pin and test, request id with Copy, l10n | M |
| Phone B: Ask for help (+ held) | sheet, accountant/support, events; held choices in-app if Basel says yes (else the "open the portal" button now points at the held choices) | M (L with held) |
| QA (iOS) | the seven iOS scenarios | S |

Order: Server and Portal A together; Portal B and C after; Phone A then B. Copy approval (the deck) gates every UI ticket.

## 11. Open questions (for Basel)

1. **Held on the phone:** build Issue without a number / Cancel / Ask for a review in the app (needs the two-step prompt, M to L), or keep "continue in the portal", pointing at the portal's new held choices? Recommendation: portal first, phone points to it, in-app later.
2. **Who gets Ask first:** the ticket says the accountant when there is one. For system faults (`ALLOCATION_GRANT_NUMBER_MOVED`, `INTERNAL`, `NOT_ISSUED`) the accountant can't fix them. Recommendation: support first for those, the accountant offered as the other choice; accountant first for the rest.
3. **"Attached" as text or as a card:** v1 puts the draft summary in the message text (editable, no server change). A structured attachment the accountant can open and copy needs a field on both thread APIs. Recommendation: text now, card later if accountants ask.
4. **Issue without a number:** the server lets any held invoice go out without one. Is it allowed for every client, or only where the client doesn't need the number? The confirm text needs the accountant's wording (what the client loses); I did not invent it.
5. **Show the Tax Authority's own message** on a held or refused answer (it is Hebrew or English, not translated)? Recommendation: no; the code and reference go to support.
6. **Hebrew for FURTHER_OBJECTION:** «בקשת בחינה מחדש» is a placeholder; the Tax Authority's own term should be copied from its page.
7. **"Refused" action precision:** S4 (map the Tax Authority's `param` to a field) waits for the sandbox params. Until then "Check the client" opens the client's number and the lines.
8. **The accountant's cadence:** the thread API limits a client's pushes to the accountant (once per 15 minutes, quiet hours 21:00 to 08:30). An urgent refusal still lands in the thread at once; is that enough?
