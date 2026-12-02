# MUT-1067 plan: Receipts by email

Planner: epic-ops, Plan · MUT-1067, 2026-12-02. Inputs: research.md, shape.md, code-today.md, and ux.md (from the ux-architect).

Technical choices are the planner's (RULES §3). Product questions are marked *pending Basel*.

## Cross-cutting decisions (planner)

- **D1 · Routing**
  - receipts@mtb3a.com gets an apex MX for the inbound provider the spike picks. Sending stays on notify.mtb3a.com, so nothing changes for outbound mail.
  - Every other local part on the apex is dropped.
- **D2 · Provider preference (the spike decides and writes the ADR)**
  1. Cloudflare Email Routing + an Email Worker. The zone is already on Cloudflare. It gives raw MIME and Authentication-Results. The Worker POSTs raw MIME to the API with an HMAC signature. It is free.
  2. Resend Receiving, if its headers carry Authentication-Results. It is metadata plus fetch, with a second API call.
  3. SES eu-west-1, the fallback.

  Our API never trusts verdicts it cannot check. It re-verifies DKIM itself on the raw MIME (mailauth library) and evaluates DMARC alignment. The provider's verdict is only a second signal.
- **D3 · Who sent it**
  - **Manual forward:** DMARC pass, aligned, on the header From, and the From matches a VERIFIED sender.
  - **Automatic forward:** the From is the shop. Accept it only when all three hold:
    - the envelope MAIL FROM passes SPF for a provider domain on an allow list (gmail.com, googlemail.com, outlook.com, hotmail.com, live.com, icloud.com, or a custom domain with SPF pass and DMARC on its own From);
    - its forwarder identity matches a verified sender: Gmail's `X-Forwarded-For` / `+caf_` local part, or Outlook's `X-MS-Exchange-Inbox-Rules-Loop` / `Resent-From`;
    - the ARC chain is valid with a seal from that provider.

    If the spike can't prove this on Gmail and Outlook, automatic forwards are dropped in v1. Only manual forwards file.
  - **Everything else:** no file, no reply, counted.
- **D4 · Data (mini-crm Prisma)**
  - `ReceiptEmailSender`
    - Fields: id, userId, email (normalised), profileId, status PENDING|VERIFIED|DISABLED, disabledReason, tokenDigest, tokenExpiresAt, verifiedAt, createdByUserId, timestamps.
    - Uniqueness: a partial unique index on email where status ≠ DISABLED. One address belongs to one account.
    - The account email is a VERIFIED row, created lazily on first read when `emailVerifiedAt` is set. Its profile is the personal profile.
  - `InboundEmail`
    - Fields: id, userId?, profileId?, senderId?, messageIdHash, receivedAt, outcome, mode MANUAL|AUTO, receiptCount, rawStorageKey?, shop?, orderRef hash?, gmailConfirmUrl? (encrypted), timestamps.
    - Rows exist only for mail from a verified sender, plus Gmail confirmations. Unknown or spoofed mail is counted in logs and metrics only and never stored.
  - `ExpenseReceipt` gets three columns:
    - `source` EMAIL|UPLOAD, default UPLOAD, backfilled;
    - `inboundEmailId?`;
    - `contentSha256?`.
- **D5 · The original email**
  - The raw .eml goes to `org/{profileId}/inbound-emails/{id}.eml` in the attachments bucket.
  - Viewers never get the .eml. They get:
    - the attachment, which is the receipt file;
    - the rendered body PDF, which is the receipt file for body-only mail;
    - an "original email" PDF rendered from the body for receipts that came from attachments.
  - Retention: the .eml lives as long as any receipt that points to it. Outcome-only rows keep no .eml after 30 days.
- **D6 · Shared intake**
  - `server/src/receipts/intake.ts`: `intakeDocument({profileId, userId, bytes, mimeType, filename, source, inboundEmailId, requestId})`.
  - It does the storage write, a READY TO_REVIEW receipt, usage, and the read enqueue, in one place.
  - The upload `/complete` path is refactored onto it. MUT-1084 (WhatsApp) calls it.
- **D7 · Meter**
  - New usage kind `EMAIL_RECEIPT` and meter `EMAIL_RECEIPTS`, with a plan-limit field `emailReceiptsPerMonth`.
  - Starter is 0. The paid defaults are *pending Basel*; recommended Solo 100, Business 500, Firm 2000.
  - Emailed receipts don't also count as SCAN (*pending Basel*, recommended).
  - The cap is hard and the over-cap gift doesn't lift it. That matches AI_READS: it is a cost line.
  - Over cap: the InboundEmail is kept with outcome OVER_CAP and can be filed later with one action once there is room. The account email gets one notice per month.
- **D7b · Who pays and who reads**
  - The plan, the Starter gate and the meter belong to the payer of the target profile. Usage rows already use the payer.
  - `uploadedByUserId` is the sender row's userId. For an accountant-added sender, that is the accountant.
  - The AI opt-in checked for a body or AI read is the profile payer's. That way an accountant can never send a client's mail to the AI reader on the accountant's own opt-in.
- **D8 · Flags**
  - Deploy flag `EMAIL_RECEIPTS` (env, default false) gates the webhook and routes.
  - Per-account feature `email_receipts` in FEATURES runs stage 2.
  - Deploy flag `EMAIL_RECEIPTS_ALL_PAID` runs stage 3.
  - The phone and portal read `/v1/me` features plus the self-service door `emailReceipts`.
- **D9 · Telemetry**
  - Server outcomes are a logger line, `receipt_email_received {outcome, mode, source, attachments}`, with no addresses or content, plus a Cloud Monitoring log-based metric.
  - Client events go to PostHog through events.json:
    - `receipt_email_sender_added {verified, surface}`;
    - `receipt_email_onboarding_seen` and `receipt_email_onboarding_dismissed {surface}`;
    - `receipt_email_address_copied {surface}`;
    - existing approval events gain `source`.
  - Dashboard (MUT-1080): PostHog for the client funnel, plus the Cloud Monitoring chart for outcomes, linked from the epic.
- **D10 · Mail we send**
  - A verification link email to the added address.
  - One cap notice per month.
  - A Gmail-confirmation notice.
  - All go to the account's own verified email, except the verification link. Templates go through the Mailer (`copy.ts`, en/ar/he).
  - Nothing ever goes to an unverified From.

## Tickets

| Key | Title | Repo | Size | Build | Depends on | Status after planning |
|---|---|---|---|---|---|---|
| 1068 | Spike: inbound route, provider, auth, auto-forward attribution | mini-crm | S | opus (security; no precedent) | none | Planned |
| 1072 | Senders API | mini-crm | M | opus (auth/permissions) | 1068 (ADR only) | Planned |
| 1073 | Intake pipeline | mini-crm | M | opus (security + cross-repo contract + metering) | 1068, 1072 | Planned |
| NEW | Automatic forwards + Gmail forwarding confirmation | mini-crm | M | opus (security) | 1073 | Planned |
| 1074 | Body-only order emails (classifier, shop rules, HTML→PDF, AI) | mini-crm (API + OCR sidecar) | M | sonnet | 1073 | Planned |
| 1078 | Fingerprints | mini-crm | M | sonnet | 1073 | Planned |
| 1069 | Copy deck | mini-crm docs | S | sonnet | 1070 pick | Planned (deck drafted; native check + sign-off left) |
| 1070 | Three wireframe alternatives | docs | S | n/a | none | Backlog: waiting for Basel's pick |
| 1071 | Claude Design brief | docs | S | n/a | 1070 | Backlog: waits for the pick |
| 1075 | Portal | mini-crm | M | sonnet | 1072, 1073, 1069, 1070 | Backlog: waits for the pick |
| 1076 | Phone | flutter | M | sonnet | 1072, 1073, 1069, 1070 | Backlog: waits for the pick |
| 1077 | Onboarding | both | M | sonnet | 1075, 1076, 1071 | Backlog: waits for the pick |
| 1079 | Privacy + help | mini-crm | S | sonnet | 1073 | Planned |
| 1080 | Launch | both | L | sonnet | all | Planned |

---

## MUT-1068 · Spike: incoming mail for receipts@mtb3a.com and sender authentication

**Goal.** Pick the inbound provider and prove we can authenticate both forwarding modes. Write it up as an ADR.

**Steps**
- Set up a test zone or subdomain route (e.g. `receipts@in-test.mtb3a.com`) on Cloudflare Email Routing with a Worker that posts raw MIME to a throwaway endpoint. The endpoint is a local script that saves .eml files to the scratchpad. **No production DNS change.**
- Also try Resend Receiving on its `*.resend.app` address: check the headers for Authentication-Results and the body size.
- Send these cases:
  - manual forwards from Gmail web and app, Outlook.com, iCloud, and a Workspace custom domain with DMARC;
  - Gmail filter auto-forward, including the confirmation mail;
  - Outlook rule forward and redirect;
  - a forged From through an open SMTP tool, to prove rejection.
- Measure body and attachment limits.
- Cost per 1,000 and monthly cost at 100 and 1,000 paying users.
- Write `server/src/email/inbound/auth.ts` as a design sketch only (no merge): mailauth DKIM/DMARC/ARC verification against the saved .eml fixtures.

**Deliverables**
- ADR (next free number; check DECISIONS.md, latest is 379): provider, region, raw retention, the auth rules for D3, and the exact DNS records (apex MX plus SPF include if needed). The records are written down, not applied.
- Anonymised .eml fixtures under `server/test/fixtures/inbound/`.

**AC.** As on the ticket, plus:
- the auto-forward attribution rule is proven or rejected, per provider (Gmail, Outlook);
- the Gmail confirmation mail sample is saved.

**Risk.** Real mailboxes are needed. Use Basel's test accounts only with his OK. Until then, use the planner's own test Gmail if one is available, or mark the case unproven.

## MUT-1072 · Server: allowed senders

**Goal.** Verified sender addresses per account, each pointing to one writable profile.

**API** (OpenAPI; session auth; hosted only; behind `EMAIL_RECEIPTS` plus the feature or paid gate):
- `GET /v1/receipt-email` → `{address:"receipts@mtb3a.com", senders:[{id,email,profileId,status,verifiedAt,isAccountEmail}], month:{used,cap}, lastReceivedAt, gmailConfirmations:[…]}`.
- `POST /v1/receipt-email/senders {email, profileId}`, with Idempotency-Key. Sends the verification link.
  - 409 `SENDER_TAKEN` when the address is active on any other account. The response never says which account.
  - 422 `SENDER_ADDRESS_REFUSED` for disposable or relay addresses (reuse `email/domains`).
- `POST /v1/receipt-email/senders/{id}/resend` and `PATCH /v1/receipt-email/senders/{id} {profileId}`.
- `DELETE /v1/receipt-email/senders/{id}`.
- `POST /v1/receipt-email/verify {token}`. The token comes in the body, from the link's `#fragment` (pattern from ADR D3, MUT-559).
  - The link opens the portal `/verify-sender#t=…` page, which works signed out and confirms in one tap.
  - The token is HMAC-digested, expires after 72 h, and is single use.

**Rules**
- The profile must be writable by the caller.
- An accountant with a grant on a client profile can add senders that point to that profile. Accountant grants are read-only today (MUT-559 D2 store guard). This is a narrow write exception: it creates only sender rows for that profile, and the receipts still land in To review for the owner. *Flag in the ADR.*
- Losing write access or deleting a profile sets its senders to DISABLED (`disabledReason`), by hook in the membership, grant and profile delete paths.
- Rate limits:
  - add: 5 per hour per account;
  - verification sends: 3 per address per day, plus the Mailer per-recipient cap.
- The account email row is implicit and cannot be deleted; its profile can be changed.
- Max 10 senders per account (data constant).

**Tests.** Unit and DB tests for every rule:
- the clash;
- expiry;
- reuse of a used token;
- the accountant path;
- profile deletion;
- rate limits;
- idempotent replay.

Plus an OpenAPI snapshot.

**Telemetry.** A logger line `receipt_email_sender_added {verified}` on the server. The client fires the PostHog event.

## MUT-1073 · Server: intake pipeline

**Goal.** An inbound email becomes To-review receipts in the right profile, once, safely.

**Code**
- **Webhook:** `routes/receipt-email-inbound.ts`, `POST /v1/email/inbound`.
  - Raw MIME body, at most the spike's measured limit (e.g. 25 MB).
  - HMAC signature header from the Worker (or Svix if Resend), checked before anything is parsed.
  - 401 plus an IP fail budget, modelled on `email-webhook.ts`.
- **Parse:** `email/inbound/parse.ts` uses mailparser. `auth.ts` from the spike, then `match.ts` applies the D3 rules.
- **Unwrap:** `unwrap.ts` reads the original From, Date and Subject behind the Gmail, Outlook and Apple Mail forward blocks (including their ar and he header labels, from fixtures) and inside a `message/rfc822` attachment.
- **Split:** each PDF, JPEG or PNG attachment of at least 2 KB becomes one receipt. Inline signature logos are skipped: an image under 20 KB, or one referenced by cid in the signature block. HEIC is converted if the existing upload path does. Everything else is ignored and counted.
- **Body-only:** no qualifying attachment → hand to MUT-1074. Until 1074 lands, the email lands as one receipt whose file is the body rendered to PDF, with empty fields.
- **Dedupe:**
  - Message-ID hash plus `contentSha256` per attachment, within the profile, over 90 days → outcome DUPLICATE, nothing filed.
  - For body-only mail, (shop, order ref hash) is checked in 1074.
- **Gates:**
  - no plan or Starter → outcome NO_PLAN, one notice per month;
  - cap → outcome OVER_CAP, InboundEmail and .eml kept, one notice per month, `POST /v1/receipt-email/arrivals/{id}/file` files it when there is room.
- **Intake:** `receipts/intake.ts` (D6). Sets `uploadedByUserId` to the sender's owner, `source=EMAIL`, `inboundEmailId`, `receivedOn` from the original Date in the profile's timezone, and enqueues the read.
- **Arrivals:** `GET /v1/receipt-email/arrivals?limit=20` → `[{id, receivedAt, subject (original, truncated 80), outcome, receiptIds[], profileId}]`.
  - Verified senders only. Kept for 30 days for outcome-only rows.
  - It backs the "last received" line and the history.
- **Order:** idempotent per Message-ID. The webhook returns 200 fast and does the work in a Cloud Task (reuse the ReadDispatcher pattern), so a provider retry is harmless.
- **Logging:** never logs addresses, subjects or bodies. The outcome line follows D9.

**Migrations.** `receipt_email_senders` (if not landed by 1072), `inbound_emails`, and the ExpenseReceipt columns (D4) with a backfill of source=UPLOAD.

**AC.** As on the ticket, plus:
- outcome NOT_A_PURCHASE is reserved for 1074;
- the arrivals API;
- file-later for OVER_CAP;
- no row is ever stored for unknown or spoofed mail;
- the existing upload `/complete` is refactored onto `intakeDocument` with its tests unchanged and green.

**Tests:**
- every outcome on .eml fixtures from the spike;
- a signature failure writes nothing;
- a provider retry and a duplicate forward each file once;
- a cap race (two emails at cap-1: exactly one files);
- unwrap fixtures in ar, he and en.

## NEW · Server: automatic forwards and Gmail's forwarding confirmation

**Goal.** Supplier emails forwarded by a mail rule file like manual ones, and Gmail's confirmation step is surfaced to the person.

- **Auto-forward match (D3).** Gmail and Outlook first; iCloud only if the spike proves it. InboundEmail.mode=AUTO.
- **Gmail confirmation.**
  - Recognised by: From `forwarding-noreply@google.com`, DKIM pass for google.com, and the subject and body pattern (fixtures in en, ar and he).
  - Parse the requesting address and the confirmation URL.
  - If the requesting address is a VERIFIED sender, store it (encrypted, 7-day expiry) as outcome GMAIL_CONFIRMATION. It appears in `GET /v1/receipt-email` `gmailConfirmations`, and one notice goes to the account email.
  - Otherwise drop it.
  - We never click the link server-side: the person confirms it themselves.
- **Outlook.** No confirmation step; nothing to do.

**Tests.** Fixtures from the spike: confirmation from a verified sender, from an unknown one, and a forged confirmation with no google.com DKIM.

## MUT-1074 · Server: order emails with no attachment

**Goal.** Body-only order emails become To-review receipts with fields read.

**Steps**
1. **Classify** (`email/inbound/classify.ts`): shop detection by the original sender domain (from unwrap) plus the shop rule table, then the email kind: ORDER/PAYMENT, SHIPPING, DELIVERY, REFUND, CANCEL, OTHER.
   - Use subject and body keywords per shop in en, ar and he.
   - SHIPPING, DELIVERY and CANCEL → outcome NOT_A_PURCHASE, shown in arrivals with a one-tap "File anyway".
   - REFUND → a receipt marked for review with a negative-amount suggestion left empty and the refund flag (never guessed).
2. **Extract.** First schema.org Order JSON-LD or microdata if present. Then per-shop rules (`receipts/extract/shops/{aliexpress,amazon,shein,asos,ebay,next}.ts`): total, currency, order date, vendor (the shop name; for marketplaces "AliExpress" / "eBay", with the seller in the note only if the rule finds it reliably), and the order number in `readIdentifiers`.
   - Multiple orders in one email → marked for review, total left empty.
3. **Dedupe:** the (shop, order ref hash) pair within the profile.
4. **Render** the body to PDF in the OCR sidecar: a new endpoint `POST /render-email`, WeasyPrint.
   - No network: remote images are blocked, and cid images are inlined from the MIME.
   - Arabic and Hebrew fonts are bundled. The full length is kept.
   - The API passes the sanitised HTML (DOMPurify-equivalent server-side sanitiser, scripts and forms stripped).
   - The PDF becomes the receipt file.
5. **AI:** for OTHER shops, or when the rules leave fields empty, the MUT-1006 AI reader gets the body *text*, only if the owner opted in and is under the AI cap. It reuses `receipt_ai_read` with `source=email_body`. Without opt-in, no body text leaves our servers.
6. **Fixtures:** at least 3 real anonymised emails per shop (ar, he and en where the shop sends them). Basel and team forward real orders to a collection address during the spike. Anonymise with a script that replaces names, addresses and order numbers.

**AC.** As on the ticket, plus:
- the classifier outcomes;
- refund and multi-order never guessed;
- the rendered PDF keeps RTL;
- no network fetch during render (tested).

**Build:** sonnet. The OCR sidecar change is Python and needs a WeasyPrint dependency and a licence check (`check_licenses.py`).

## MUT-1078 · Server: sender and layout fingerprints

**Goal.** The second receipt from the same shop arrives with vendor, category and currency filled.

**Model.** `ReceiptFingerprint` (profileId, senderDomain, layoutHash, vendor, categoryId?, currency, hits, lastApprovedAt), unique on (profileId, senderDomain, layoutHash).

**Layout hash**
- HTML body: a hash of the tag-path skeleton with text and numbers removed.
- PDF: producer plus the first-page line template, with digits stripped (from the OCR text the reader already has).

**Behaviour**
- Written on approve (the existing approve route) for EMAIL and UPLOAD receipts.
- Applied after the reader finishes. It fills only fields still empty, with suggestion source `fingerprint`.
- It never crosses profiles.
- It works together with the MUT-1006 vendor memory (`lastCategoryId`): vendor memory wins for category when the vendor is known.

**Telemetry.** The edit rate by source includes `fingerprint`: the suggestion source is already recorded per field.

**Tests:** match, no match, changed layout, a reader-filled field left untouched, profile isolation.

## MUT-1069 · Copy deck

The ux-architect's `copy-deck.md` drafts every UI string in ar, en and he.

**Left on this ticket**
- A native check of the [kn] terms.
- Store and landing lines: authored fresh in Arabic by a separately-briefed native-Arabic agent (memory rule), and Hebrew likewise, not translated.
- Basel's sign-off on the deck, after his wireframe pick.
- Brand and feature lines are already picked.

The deck file goes on the plan branch at `.claude/designs/mut-1067/copy-deck.md`.

## MUT-1070 · Wireframes

Three alternatives published. **Waiting for Basel's pick (inbox).** The ux-architect refines the pick and runs the /apple-design pass.

## MUT-1071 · Claude Design brief

The draft asset list is in `claude-design-brief.md`. After the pick: start a Design artifact in Brand v2 with the brief, plus the zip (brief, tokens, MUT-626 export, picked wireframes, current screenshots).

## MUT-1075 / 1076 / 1077 · Portal, phone, onboarding

These are planned against the IA in ux.md. Layout details wait for the pick. Common technical plan:

**Portal (`src/hosted`)**
- Data hooks `data/receiptEmailQueries.ts`.
- Settings page as a profile child route `/p/:id/you/receipts-email`, linked from You.
- "From email" chip in `ReceiptCard.tsx` and `ReceiptReview.tsx`.
- Original-email viewer (signed GET of the rendered PDF).
- Arrivals list; cap line from `/v1/receipt-email`.
- QA in `qa/features/portal/receipts-email.yaml`.

**Phone**
- `lib/presentation/screens/settings/receipts_email/` (tile modelled on `receipt_ai_tile.dart`).
- Source chip in `receipt_row.dart` and `receipt_review_sheet.dart`.
- Original email in `receipt_viewer_screen.dart`.
- Repository `receipt_email_repository.dart`; strings in `app_{ar,en,he}.arb`.
- QA `qa/features/ios/receipts-email.yaml` with flows: add sender → verify (dev outbox link) → emailed receipt in To review with source.
- QA drives inbound through a dev-only `POST /admin/v1/dev-inbound` that feeds a fixture .eml into the pipeline. It is non-production only, like dev-outbox.

**Onboarding**
- A one-time card. State is kept server-side on the user (`receiptEmailIntroSeenAt`) so it shows once across devices.
- Empty state; one line in the welcome and upgrade emails.
- Reuses MUT-626's confirm moment on the first approved emailed receipt.

## MUT-1079 · Privacy and help

**Privacy policy paragraph (ar, en, he)**
- What we receive: emails you or your verified addresses forward.
- What we keep: the email and its files, as long as the receipts.
- Mail from unknown senders: not kept.
- The inbound provider as a sub-processor.
- AI only if you opted in.

Basel approves the text; it goes live before stage 2.

**Help page.** Forward; add an address; Gmail and Outlook auto-forward, with our in-app confirmation; what lands where; the limit; "we keep the original; ask your accountant about tax documents". Published per MUT-690. The feature guide is handed to the housekeeper.

## MUT-1080 · Launch

**Stages**
1. Internal accounts (feature grant).
2. Selected paid accounts (grant), one week clean.
3. All paid plans (`EMAIL_RECEIPTS_ALL_PAID`).

**Also**
- The DNS MX change and provider setup happen on Basel's command at stage 1.
- PostHog dashboard (project 304889) plus the outcome chart.
- Usability test: 5 or more people (personal and firm, ar and he), script in `ux.md` QA scenarios.
- Landing, store, release notes and screenshot on his command.
- 30-day review.
