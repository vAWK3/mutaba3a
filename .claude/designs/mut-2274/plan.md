# MUT-2274 "How to pay": shape and technical plan

Planner (epic-ops), 2026-12-18. Ticket MUT-2274 (Story under epic MUT-2005). Sprint mode: builders plan, build, test and merge themselves; no QA now; merges held by the orchestrator until the release QA pass is over.

Files here: `research.md`, `ux.md` + `wireframes-how-to-pay.html` (ux-architect), this file.

## Shape

**Problem.** A reminder (MUT-2006) carries only the statement link, so the customer has to ask how to pay, and the owner re-types bank details into WhatsApp.

**For.** Business profiles that collect from customers (freelancers, offices, the livestock-farm pilot). Personal profiles: not offered (no business details, no payment accounts to share).

**Jobs.** When I remind a late customer, I want the message to carry everything they need to pay, so I don't get "what's your account number?" back. When I open a payment message, I want the amount and the ways to pay on one page, so I can pay from my bank app in a minute.

**Success (PostHog).** Share of reminders whose link has at least one method (`customer_reminder_sent.has_pay_methods`); `pay_page_opened` per link sent; `pay_method_used` (copy / call / maps / pay link) per page open; time from reminder to the receivable's payment (existing payment events) for links with methods vs without. Ticket-level: Basel stops seeing "send me your account" replies at the pilot.

**v1.** Methods: bank transfer (the printed account), payment link (the business's own https URL, *pending Basel*), phone, office (address + Maps + hours), cheque payee, cash at the office. Business defaults, customer override, per-request override in the Remind drawer/sheet and the statement Send sheet. The section on the existing statement page `/s`. Carriers: the person's own WhatsApp, mail, copy, share (all MUT-2006/2212/2213 hand-offs).

**Later.** Bit/PayBox phone method; a real payment provider for customers (card payments) with a Pay button driven by the provider; MTB3A's own WhatsApp sender for businesses (MUT-988 is accountant → client only today; when a business sender exists, the statement link is a template variable); in-app message to a customer who has an MTB3A account (no such channel exists for a business's customers); the link on issued-document emails (document_email) and the monthly statement mail.

**Out.** Card numbers of any kind; collecting payment on our side; a separate pay route or a second token.

**Risks.** Bank details on a public URL (mitigated: opt-in per method, one-time consent, 60-day window, revocable link, token in the fragment, no replay); a request override changes what an earlier message's link shows (latest send wins, documented).

## Technical decisions (planner, RULES §3)

- **T1 Same page, same token.** The section lives on the statement link page `/s#token` (one live link per customer and currency, HMAC token in the fragment, noindex, no-store, revocable with 10-minute Undo, 120/min/IP). The reminder already carries that link. No new route, no second token. A new route would duplicate the token, revoke, rate-limit and archive rules and split the customer's view of "what I owe" from "how to pay".
- **T2 Data.**
  - New `PayMethod` (business methods): `id, organizationId, kind (BANK_TRANSFER|PAY_LINK|PHONE|OFFICE|CHEQUE|CASH), position, onByDefault bool, paymentAccountId? (BANK_TRANSFER: must be the live onDocuments BANK account), url? (PAY_LINK, https only, <= 300), chequePayee? (<= 80, defaults to the legal name at read), officeHours? (<= 80, OFFICE), bankSharedConfirmedAt?/ByUserId? (the one-time consent), archivedAt, version, createdAt, updatedAt`. One live row per kind per profile (partial unique). CHECKs per kind.
  - PHONE and OFFICE never copy data: they read `IssuerDetails.phone` and the address (`IssuerDetails.address/city`, falling back to `Organization.addressLine1/city`) at render (suite rule: one business identity). Incomplete data → the row is not served.
  - Customer override: `customer_pay_methods (customerId PK, organizationId, payMethodIds uuid[], updatedAt, updatedByUserId)`; no row = follow the business.
  - Request override: `StatementLink.payMethodIds uuid[] null` and `StatementLink.payDetailsUntil timestamptz null`.
- **T3 One resolver.** `server/src/pay-methods/resolve.ts` `resolvePayMethods({link, customerOverride, businessMethods, issuer})`: request (link.payMethodIds) > customer > business (`onByDefault`), intersected with live, complete methods, in business `position` order. Used by the public read and by the draft (so the drawer shows what the link will show).
- **T3a Snapshot at send (from ux.md §1/§8, planner accepts).** Every send (reminder record, statement send/share) stores the resolved set on the link: `link.payMethodIds = request ticks ?? (customer ?? business)`. The page shows `link.payMethodIds ∩ (methods on and complete now)`. Turning a method off hides it on every live link at once; turning one on reaches a customer with the next send. Links with `payMethodIds = null` (sent before this ships) show none (*pending Basel*, inbox `mut-2274-1218165119-2`; if he picks "at once", null falls back to customer > business). Copy all stays next to per-field Copy (planner's call). Personal profiles: no ways to pay in v1.
- **T4 Consent.** Bank transfer can't be turned on (business or customer or request) until `bankSharedConfirmedAt` is set, which only the in-place confirm in settings sets (owner or co-owner). Server refuses `BANK_SHARE_NOT_CONFIRMED` otherwise. Changing the printed account clears it (new account, new confirm).
- **T5 Window.** `payDetailsUntil = sentAt + 60 days`, set on each reminder record and each statement send/share of that link. Past it (or null on links made before this ticket), BANK_TRANSFER and PAY_LINK are not served; PHONE, OFFICE, CHEQUE, CASH stay. *Pending Basel* (decision item); the constant is `PAY_DETAILS_WINDOW_DAYS`.
- **T6 Public payload.** `LiveStatement.pay: {methods: [{kind, …fields}]} | null` (null when the flag is off for the org or nothing resolves). Only the resolved fields; full account number only for BANK_TRANSFER inside the window. `amountDue` already derivable from `closing`; no new money fields (ADR-004: one currency per link).
- **T7 Events on a public page.** The page loads no PostHog and no replay. It posts `POST /v1/statement-links/pay-event {token, event, method?, field?}` (same public guard chain: same-origin, per-IP limit, token lookup), which emits server events `pay_page_opened {methods_count, has_bank, has_pay_link, days_since_sent_bucket}` (once per link per 30 min), `pay_method_used {method: bank|pay_link|phone|office|cheque|cash, action: copy|copy_all|call|maps|open}`; org group only, no person, no customer id, no amounts. Owner side: client event `pay_methods_changed {scope: business|customer|request, count, has_bank}`; `customer_reminder_sent` gains `has_pay_methods` (phone and portal).
- **T8 Language.** The page speaks the link's language. The reminder record sets `link.language = messageLanguage` (the person chose it for this customer), so the next open matches the message.
- **T9 Permissions.** Business methods and customer overrides: owners and co-owners write (same rule as payment accounts / business details); bookkeepers can choose per-request within the business's methods; accountants read only. Personal profiles: 404 `NOT_A_BUSINESS_PROFILE`.
- **T10 Flag.** `HOW_TO_PAY` → `how_to_pay` in `/v1/me.features`. Routes 404 off; the public payload omits `pay` off.
- **T11 Security.** PAY_LINK must be `https:`, no credentials in URL, opened `rel="noopener noreferrer"`; `Referrer-Policy: no-referrer` on `/s`; audit rows `pay_method.changed`, `pay_method.bank_share_confirmed`, `customer.pay_methods_changed` (no values); bank fields never logged (existing PaymentAccount rule); purge catalog entries for the new tables; nothing about other customers in the payload (resolver scoped by link's org and customer).
- **T12 Message.** Clients compose the text (MUT-2006 rule); only the statement line changes to the "View and pay" line when the resolved methods are non-empty. Shared copy key in both apps.
- **ADR**: one ADR (next number at build time, after ADR-648 plus whatever lands first) "How to pay rides the statement link: methods, precedence, consent, 60-day window, server-side events".

## Tickets (parent MUT-2005; MUT-2274 blocks the rest)

| Key | Title | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|
| MUT-2274 | Server: ways to pay (business, customer, request), resolver, statement page payload, consent, window, events, flag | mini-crm | L | opus (public exposure of bank details, auth) | nothing |
| MUT-2275 | Server: reminders and statement sends carry the request's ways to pay and language | mini-crm (stacked on MUT-2006) | S | sonnet | MUT-2274, MUT-2006 |
| MUT-2276 | Portal: "Ways to pay" on the customer's statement page `/s` | mini-crm | M | sonnet | MUT-2274, pick, icons |
| MUT-2277 | Portal: set the business's ways to pay, a customer's, and the request's (settings, customer page, Remind drawer, Send statement) | mini-crm | M | sonnet | MUT-2274, MUT-2212, pick, icons |
| MUT-2278 | Phone: set the business's ways to pay, a customer's, and the request's (settings, customer screen, Remind sheet, Send statement) | mutaba3a-flutter | M | sonnet | MUT-2274 server merged contract, MUT-2213, pick, icons |

QA scenarios (release-qa, end-of-sprint pass): `portal.client-statement.pay-methods` (customer page shows methods, copy, maps, call; bank hidden after window; link off), `portal.how-to-pay.settings` (turn on bank with confirm, order, customer override, request untick in Remind), `ios.how-to-pay.settings` and `ios.owed.remind-pay` (Remind sheet methods row, message line). Written into `qa/features` by each UI ticket; specs written, run at the end-of-sprint pass.

Wireframes: https://claude.ai/artifact/9LwYAu3k8AK4DiuEMnk51L (pick in inbox `mut-2274-1218165119`, recommended B). Decisions in inbox: `mut-2274-1218164111` (pay link), `-2` (60 days), `-3` (one bank account), `mut-2274-1218165119-2` (old links).
