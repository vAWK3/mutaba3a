# MUT-1006 plan: Receipt AI fallback

Epic-ops planner, 2026-12-02. Source of truth is Jira (epic Shape, ticket descriptions, "Plan (epic-ops planner)" comments); this file is the same plan in one place. Research: `research.md`. UX, flows, copy and wireframes: `ux.md`, `wireframes.html`. ADR draft: `adr-draft.md`.

Basel's decisions (2026-12-02, memory `receipt-ai-fallback-decisions-2026-12-02`) are taken as given and not reopened: LLM only when OCR leaves date, total or vendor empty, or the total is below the re-check threshold; opt-in per person, default off; paid plans only with a monthly cap as plan-limit data; category from vendor memory, then AI from the profile's own list; no notes; Claude Haiku 5.5 on Vertex AI `eu`, Sonnet 5.5 only when Haiku leaves a field empty; called from the API, never from receipt-ocr.

## Shape

**Problem.** The server's OCR leaves a field empty on most real receipts (prod 2026-12-02: amount right 42%, date 61%, vendor 22%; amount and date both right 27%), and 3 of 33 totals were wrong-but-confident pre-VAT lines. Every empty field is typing, and an empty date was approved as the upload date.

**For.** Paying freelancers and small firms (Solo, Business, Firm) who capture receipts on the phone or the portal, mostly Hebrew, Arabic, English and French receipts, many from thermal paper. Accountants uploading into a client's books count as the uploader.

**Jobs.**
- When I scan a receipt, I want date, total and vendor already there, so I only glance and approve.
- When I buy from a new shop, I want the category guessed from my own list, so I don't pick it every time.
- When I care where my receipts go, I want reading by an outside AI to be my choice, so nothing leaves without it.

**Success** (opted-in people, 30 days after launch): share of receipts approved with date, total and vendor unedited rises from 27% to ≥ 70% (MUT-252's bar); wrong saved dates (approved = upload day while the receipt shows another) go to ~0; opt-in rate among paying people. PostHog: `receipt_ai_toggled {on, surface}` (client), `receipt_ai_read {outcome, model, filled_count, recheck}` (server, no receipt text), existing `receipt_approved` gains `edited_fields_by_source`. Admin: `/admin/v1/receipts/edit-rates` split by source (ocr, ai).

**v1.** Server AI reader with the re-check; category suggestion; opt-in and consent; per-plan cap and meter; ADR and privacy policy; portal and phone toggle and review treatment.
**Later.** Batch prediction at 50% off when volume justifies it; AI reading of bank statements and invoices; a second look at confidence thresholds once the edit rate by source is in.
**Out.** Notes, creating categories, Starter, the signed-out local portal, learning across profiles, replacing OCR.

**Risks.** (1) Wrong-but-confident AI fields: kept fill-absent except the totals re-check, marked as suggestions, edit rate by source watched. (2) Cost runaway: hard per-plan cap, Sonnet only for still-empty fields, one AI read per receipt ever. (3) Latency: OCR fields show first, the AI step runs as its own job. (4) Privacy: opt-in with consent recorded, EU processing, no receipt text in logs. (5) The Anthropic-on-Vertex model must be enabled in the GCP project (an operator step).

**Product questions** (queued to Basel's inbox; work goes on with the recommendation, marked *pending Basel*):
1. **Where to turn it on.** Decided (Basel, 2026-12-02): "A as always, but B as the one-line offer": the switch under You, AI fields look like OCR fields, cap line under You only, plus B's one-line offer in the review when OCR leaves a gap. Refined in `ux.md` and `wireframes.html`.
2. **Does the over-cap gift (MUT-733) lift AI reads?** Decided (Basel, 2026-12-02): no gift; OCR alone until the 1st.
3. **On opt-in, read waiting receipts?** Decided (Basel, 2026-12-02): yes, once, the last 30 days of To-review receipts that still miss date, total or vendor, counted against the cap.

## Tickets and build order

| # | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| 1 | MUT-1007 Spike: accuracy on the 33 graded receipts, re-check threshold, per-plan cap | mini-crm (scratch only) | S | sonnet | — |
| 2 | MUT-1008 ADR + privacy policy (ar, en, he) + DPA check | mini-crm | S | sonnet | 1 |
| 3 | MUT-1013 Server: AI reading opt-in, AI-read cap and meter | mini-crm | M | opus (cross-repo contract, plan gating) | — |
| 4 | MUT-1014 Infra: Vertex AI access for the API | mini-crm | S | sonnet | — |
| 5 | MUT-1009 Server: AI fallback reader + totals re-check | mini-crm (server + server/ocr) | L | opus (cross-repo wire, lease/concurrency, money) | 1, 2, 3, 4 |
| 6 | MUT-1010 Server: suggested category | mini-crm | M | sonnet | 5 |
| 7 | MUT-1011 Portal: toggle, review offer, cap line | mini-crm | M | sonnet | 3, 5, 6 |
| 8 | MUT-1012 Phone: toggle, review offer, cap line | mutaba3a-flutter | M | sonnet | 3, 5, 6 |

Flag: everything ships dark behind `RECEIPT_AI` (Terraform `receipt_ai_enabled`, default false). Nothing turns it on in production before MUT-1008 is Done (privacy policy live).

## Technical plans

### MUT-1007 spike
- Read-only prod pull as barmajiyatltd@ (`npm run db:run`, `gcloud storage cp` into the session scratchpad; never the repo). Reuse the 33 graded receipts from 2026-12-02.
- Script in the scratchpad calls Haiku 5.5 on Vertex `eu` (thinking off, image 1,000–1,500 px long edge, the tool schema from MUT-1009 below), then Sonnet 5.5 on the fields Haiku left empty. Score per field: right / wrong / empty, vs the graded truth; category vs approved.
- Re-check threshold: for candidate OCR total confidences (0.70, 0.80, 0.85, 0.90), count right totals that would also go to the AI and wrong ones Haiku fixed. Pick the lowest threshold that catches all 3 known wrong totals.
- Cap: recommended AI-read cap = the plan's scan cap (Solo 100, Business 500, Firm 2,000) unless the numbers say otherwise; cost per plan at the cap with the measured Sonnet escalation share.
- Output: a comment on MUT-1007 and `.claude/designs/mut-1006/spike-results.md` (tables only, no receipt text or images), threshold and caps copied into MUT-1009 / MUT-1013.

### MUT-1008 ADR and privacy
- `adr-draft.md` here becomes the next free ADR number in `.claude/DECISIONS.md`, with the override log for ADR-199 §2 ("self-hosted, no third party"), ADR-220 §5 (fill-absent, totals only) and the "An LLM or a third-party OCR API. Rejected" alternative; add the override rows to the overrides table (DECISIONS.md ~line 680).
- Privacy pages `src/pages/landing/**` (ar, en, he): Google Cloud (Vertex AI), EU, as an optional sub-processor used only for people who turn AI reading on; what is sent (the receipt image or its read text, the profile's category names), no training, retention per Google's terms. The exact wording goes to Basel as an inbox `decision` with the diff (legal copy), as ADR-220's AC9 did.
- DPA check: Google Cloud's service-specific terms for Vertex AI partner models (Anthropic): no training on customer data, abuse-monitoring retention, whether Anthropic is a sub-processor under Google's terms, `eu` multi-region processing. Notes with links in the ADR.
- Consent text version: `RECEIPT_AI_CONSENT_VERSION = '2026-12'` in `server/src/receipts/ai/consent.ts`, bumped when the policy wording changes.

### MUT-1013 opt-in, cap and meter (new)
- **Data.** `User.receiptAiConsentAt DateTime?`, `User.receiptAiConsentVersion String? @db.VarChar(16)`; on = consentAt not null. Turning off sets both null. Migration `2026120xxxxxxx_mut1013_receipt_ai_opt_in`. Precedent: `pilotWatchConsentAt` (prisma.ts ~4670).
- **API.** `PUT /v1/me/receipt-ai {on: boolean}` (session and phone token; never Malafat, MCP or accountant-on-behalf). Refuses 403 `PLAN_REQUIRED` on Starter or no paid plan for every profile the person belongs to; 200 returns the state. `GET /v1/me` gains `receiptAi: { on, available, cap: { used, limit, level, resetsOn } | null }`; `available` = the person has any profile on Solo/Business/Firm. Audit event `user.receipt_ai_changed` (on/off, version). OpenAPI updated, `openapi:check`.
- **Cap.** `PlanLimits.aiReadsPerMonth` (`billing/plans.ts`; starter 0; solo/business/firm from the spike, provisional = scans), `LIMIT_FIELDS` gains it (MUT-950 table, operator console MUT-951 edits it like the others, public `GET /v1/plans` shows it). Usage kind `AI_READ` (an image read or re-check) and `AI_CATEGORY` (text-only category call, metered, not capped); meter `AI_READS` → `aiReadsPerMonth`. Always hard-capped: `hardCapOf` returns the cap for `AI_READS` on every plan, and the MUT-733 gift never lifts it (Basel, 2026-12-02). Counted per organization per month with the existing conditional upsert, so concurrent reads can't pass the cap.
- **Gate function** `receiptAiGate(store, receipt) → { ok: true } | { ok: false, reason: 'flag_off' | 'no_uploader' | 'not_opted_in' | 'plan' | 'cap' }` in `server/src/receipts/ai/gate.ts`, pure over a loaded context; used by MUT-1009 and MUT-1010.
- **Downgrade.** Consent stays recorded; the gate says `plan`; clients hide the toggle. Upgrading back resumes without asking again.
- **Backfill on opt-in** (Basel, 2026-12-02): the first opt-in enqueues once (recorded as `User.receiptAiBackfilledAt`, so off-and-on doesn't repeat it) the person's To-review receipts from the last 30 days that miss date, total or vendor (through the reader's existing dispatcher), capped by the remaining AI reads.
- Tests: gate truth table; PUT on Starter/paid/accountant-on-behalf; cap race (two reads at cap-1); `/v1/plans` shows the new field; migration up on a copy.

### MUT-1014 Vertex AI infra (new)
- Terraform: enable `aiplatform.googleapis.com`; grant the API's service account `roles/aiplatform.user`; Cloud Run env `RECEIPT_AI` (from `receipt_ai_enabled`, default false), `VERTEX_PROJECT` (= project_id), `VERTEX_LOCATION=eu`, `RECEIPT_AI_MODEL`, `RECEIPT_AI_ESCALATION_MODEL` (model ids as Vertex names them, set in tfvars). The receipt-ocr egress lock and its tftest stay unchanged.
- `server/src/config.ts`: schema for the five vars; refuse `RECEIPT_AI` without `SERVER_OCR` and without `VERTEX_PROJECT`; local/QA default off.
- Operator step in `docs/operations/before-release.md`: enable Claude Haiku 5.5 and Sonnet 5.5 in Vertex Model Garden for the MTB3A project (accepting Anthropic's terms there is Basel's act), check `eu` quota.
- `terraform plan` only; no apply (never deploy).

### MUT-1009 AI fallback reader and totals re-check
- **Where.** New `server/src/receipts/ai/`: `ai-reader.ts` (orchestration), `vertex-claude.ts` (adapter behind a `ReceiptAiModel` port: `read(input) → AiRead | null`), `prompt.ts`, `schema.ts` (zod for the tool output), `recheck.ts` (pure merge). Tests use a fake port; no network in tests.
- **Client.** `@anthropic-ai/vertex-sdk` (MIT; auth through the `google-auth-library` already in `server/package.json`), region `eu`, thinking off, `max_tokens` 600, timeout 20 s, one retry on 429/5xx. Structured output by a single forced tool `record_receipt` whose input schema is `{date?, total?, currency?, vat?, vatRateBasisPoints?, vendorName?, categoryId?, confidence per field}`; the tool output is parsed with zod; anything invalid is dropped field by field.
- **Image.** The receipt-ocr service already decodes under its caps (ADR-220 R3), so the API asks it for a downscaled copy in the same read: `POST /read` gains `aiImage: true` → the response adds `aiImage: {mime: 'image/jpeg', base64}` (long edge 1,400 px, ≤ 1.5 MB). No image decoding in the API, no new native dependency, the OCR service still has no egress. Text-layer PDFs send their text, never an image. Changes in `server/ocr` (Python) + `ocr-client.ts`.
- **Flow.** Phase 1 is today's OCR read, saved as now. If the gate passes and `needsAi(suggestion, threshold)` (any of date/totalMinor/vendorName absent, or totalMinor.confidence < threshold with source `ocr`), the receipt gets `aiReadStatus = PENDING` and a second task `{receiptId, phase: 'ai'}` on the same job route (OIDC as today). The wire's `reading` stays `pending` while `aiReadStatus` is PENDING, so clients keep polling. Phase 2 claims the same lease, re-checks the gate (consent may have been withdrawn), counts the AI read through the meter's conditional upsert (refused → `SKIPPED cap`), calls Haiku with the image (or PDF text) and the profile's category names/ids, then Sonnet only if Haiku left one of the three fields empty. The sweep re-asks stuck AI phases like OCR ones; one AI read per receipt ever (`aiReadAttempts` ≤ 2, then FAILED).
- **Schema.** `ExpenseReceipt.aiReadStatus ReceiptReadStatus @default(NONE)`, `aiReadAttempts Int @default(0)`, `aiReadFailReason String? @db.VarChar(40)`, `aiRecheck Json?` (never on the wire: `{ocrTotalMinor, ocrConfidence, aiTotalMinor, outcome: 'replaced'|'agreed'|'ai_empty'}`). Migration `…_mut1009_receipt_ai_read`.
- **Merge.** Fill: `fillAbsent(current, aiRead)` unchanged (money group rule holds). Re-check (`recheck.ts`, pure): only when the stored total's source is `ocr`, below threshold, receipt still TO_REVIEW and not approved, and the stored suggestion is the one phase 1 wrote (version check); a different AI total replaces the whole money group (currency, totalMinor, vatMinor, vatRateBasisPoints) with source `ai`; an equal one keeps OCR and raises its confidence to max(ocr, ai). A client's PATCH/approve already won by then (fill-absent both ways), so "a total the person set is never replaced" holds on the server; clients apply a late replacement only to an untouched field (MUT-1011/1012).
- **Wire.** `suggestionSource` gains `'ai'` (Flutter's prefill takes every source, so it is backward compatible; the portal's zod client schema must accept it in the same release). `readerVersion` for AI fields: `ai-<model-short>-<prompt generation>`, e.g. `ai-haiku55-1`. API minor version bump; OpenAPI diff: enum value added, nothing removed.
- **Failure.** Timeout, refusal, invalid output, quota: OCR result stands, `aiReadFailReason` code (`timeout`, `invalid`, `quota`, `model`), no user-facing error. Every error rethrown as `AiReadError(code)` with a fixed message and no `cause`, like `OcrReadError` (no receipt text in logs, Sentry or PostHog).
- **Edit rate.** `edit-rates.ts`: rates by source (ocr, ai) and the re-check outcomes (replaced and later edited vs kept).
- **Telemetry.** Server PostHog `receipt_ai_read {outcome, model, filled_count, recheck}` through the telemetry gate.
- **Tests (TDD).** needsAi truth table; gate refusals send nothing (fake port records zero calls); fill only absent; the prod case (OCR "Net Total" at 0.7, AI grand total wins); agreeing total keeps OCR; approved/filed/edited never changed; cap at limit → SKIPPED; Sonnet only for still-empty fields; invalid tool output dropped; log scrub test (no text in logger/Sentry spies); job route phase validation; migration.
- **QA.** release-qa `portal/receipts.yaml` gains `ai-fills-missing` (runs against a fake Vertex adapter in QA: `RECEIPT_AI_FAKE=true`, refused in production by config).

### MUT-1010 suggested category
- `ReceiptSuggestion.categoryId: suggestedField(uuid)` with source `vendor` or `ai`.
- Known vendor (after `withVendor`): `Vendor.lastCategoryId` if the category still exists and isn't archived; no AI call, no opt-in needed (the profile's own data).
- Unknown vendor, gate passes: if phase 2 runs, the category comes back in the same call (the prompt carries the profile's category ids and names, at most 60). Otherwise, still inside the phase 1 job while the OCR lines are in memory (ADR-220 §7 keeps no text), a text-only call (vendor name + item lines, no image), metered `AI_CATEGORY`, not capped.
- Validation: the id must be one of that profile's live categories and not the automatic Other; anything else is dropped. Confidence below 0.6: dropped.
- Move: a To-review receipt moved (ADR-228) or its expense moved (ADR-255) maps the suggested category by name in the target profile, else drops it (same `move-plan.ts` mapping).
- Fill-absent: a category already in the suggestion, or chosen by the person, is never replaced.
- Tests: known vendor no call; unknown vendor ai pick; invented id / other profile id / archived dropped; move remap; fill-absent.

### MUT-1011 portal and MUT-1012 phone
- Basel's pick (2026-12-02): the switch under You plus the one-line review offer (`ux.md`, `wireframes.html`). Behaviour:
  - Offer: shown in the review when `/v1/me` says `receiptAi.offer` and the receipt misses date, total or vendor; Read = `PUT /v1/me/receipt-ai {on:true, readFirst}`; Not now = `POST /v1/me/receipt-ai/offer-dismissed`. AI fields use the same "from the receipt — check it" hint as an unsure OCR field.
  - Toggle reads/writes `PUT /v1/me/receipt-ai`; hidden when `receiptAi.available` is false; consent line beside it (copy from `ux.md`).
  - Review: AI-filled fields and the suggested category prefill like OCR ones; a late AI fill or a re-check replacement applies only to a field the person hasn't touched (portal `useLateSuggestion`, phone `lateFill`).
  - Cap line from `receiptAi.cap` with the reset date (Levantine months in Arabic).
  - Portal accepts the `ai` source in its client schema; phone needs no parser change.
- QA: portal `qa/features/portal/receipts.yaml` `ai-opt-in-fills` (opt in → upload a receipt the fake OCR leaves without a vendor and date → filled + category → approve) and `ai-at-cap`; phone release-qa flow on QA iPhone and QA iPad (portrait and landscape) with the same steps.
