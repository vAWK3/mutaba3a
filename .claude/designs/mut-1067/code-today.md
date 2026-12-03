# MUT-1067: code today (survey 2026-12-02; mini-crm main 1cd4bf61a, flutter main 9269f7dc)

M = mini-crm, F = mutaba3a-flutter/mutaba3a. Server: M/server/src (Hono + zod OpenAPI, Prisma, Cloud Run).

## Inbound mail and receipts

- **No inbound mail code exists.** Email is send-only:
  - Resend, M/server/src/email/: Mailer, templates in copy.ts (en/ar).
  - Bounce webhook: POST /v1/email/resend/webhook, Svix-verified (routes/email-webhook.ts, email/svix.ts), 64 KB limit, IP fail budget.
  - Sending domain: notify.mtb3a.com. The apex mtb3a.com has no MX. The zone is on Cloudflare (frontdoor/email.tf). DMARC on the apex is p=none.
- **Receipts library: routes/receipts.ts.**
  - Upload flow: POST /v1/receipts/uploads → signed PUT → /complete. /complete records SCAN usage and queues the read.
  - Model ExpenseReceipt (expense_receipts):
    - filingStatus TO_REVIEW|FILED, readStatus, captureHint SCANNED|PHOTO;
    - uploadedByUserId (reading needs an uploader);
    - storageKey org/{org}/expense-receipts/{id}.
  - No `source` column and no content hash, so there is no dedupe today.
  - Limits: PDF/JPEG/PNG, 10 MB (MAX_ATTACHMENT_BYTES, attachments/rules.ts).
- **Reading:**
  - Pipeline: receipts/reading/* (ReadDispatcher.enqueue, Cloud Tasks; InlineDispatcher in dev).
  - OCR sidecar: M/server/ocr (Python, no egress).
  - AI reader: receipts/ai/* (opt-in, paid plan, AI_READS hard cap); events go to logger lines (`receipt_ai_read`).
- **Idempotency:** idempotency.ts (Idempotency-Key header on writes).

## Plans, flags, events

- **Plans: billing/plans.ts.**
  - PLAN_LIMITS {businesses, partners, documentsPerMonth, scansPerMonth, aiReadsPerMonth}.
  - Values: starter 1/0/3/12/0, solo 1/0/50/100/100, business 3/2/250/500/500, firm 6/2/1000/2000/2000.
  - Runtime overrides: plan_limit_changes (MUT-950; billing/plan-limits*.ts).
  - Meters live in usage/kinds.ts and caps.ts; refusals use UsageCapReached and plan-limit bodies.
- **Flags:**
  - Server env flags are z.enum true/false in config.ts and are published via GET /v1/self-service doors.
  - Per-account flags: features.ts FEATURES (agent_access, accountant_access, invoicing, partner_program), operator-granted, exposed as /v1/me user.features.
  - The phone reads features from /me (auth.dart).
- **Events:** the API has no PostHog client; server events are logger.info lines. Client events are enum-checked in M/docs/analytics/events.json.

## Accounts, profiles, tokens

- **Account email:** User.email is normalised. emailVerifiedAt is set at signup or on a recovery redeem. There is no email-change flow.
- **Profiles:** Organization = profile (PERSONAL|BUSINESS, personalOwnerUserId). Memberships OWNER|BOOKKEEPER|SUBMITTER. AccountantGrant gives read-only access.
- **Default profile:** phone-local only (default_capture_profile.dart). The server has no notion of it.
- **Token patterns:** AccountSetupToken, SignInCode, AccountantGrant.tokenDigest (HMAC digests, expiry, used/cancelled).

## UI

- **Portal:**
  - Home strip: ToReviewGroup.tsx.
  - Gallery and review: /p/$id/expenses/receipts → ReceiptsGallery.tsx, ReceiptReview.tsx, ReceiptCard.tsx (status chip only, no source).
  - Settings: "You" area, /p/:id/you/{profiles|account|app|get-started}, plus profile children /you/sharing and /you/invoicing (router.tsx ~511).
- **Phone:**
  - Receipts: receipts_tab.dart (All / To review), receipt_row.dart, receipt_review_sheet.dart, shared_receipt_review_screen.dart.
  - Settings: settings_screen.dart (sections; receipt_ai_tile.dart is the model for a server-gated tile). Per-field suggestion sources are qr, ocr and ai.
- **QA catalogs:**
  - Phone: F/qa/features/ios/receipts.yaml, settings.yaml, share.yaml.
  - Portal: M/qa/features/portal/receipts.yaml, home.yaml, sharing.yaml, paid-caps.yaml.
- **ADRs:** M/.claude/DECISIONS.md (latest ADR-379 on 2026-12-02).
