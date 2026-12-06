# MUT-1074 · Shop order emails with no attachment: Amazon and eBay first

Status: **approved by Basel 2026-12-06; built on `feature/mut-1074-email-body-rules`** (open questions 1 and 2 taken at the recommended answers: order-time total as stated; the email's date as the order date; 3 and 5 still open). Epic MUT-1067. Extends `.claude/designs/mut-1067/plan.md` §MUT-1074 with what the first real samples showed. No code written.

Samples: `.claude/shop-mail-samples/` (gitignored, real mail). 1 Amazon, 3 eBay, 6 other. No SHEIN, AliExpress, Arabic or Hebrew shop mail yet.

## 0. Correction (2026-12-06, found at build start)

Branch `feature/mut-1074-email-body-rules` (worktree `.claude/worktrees/mut-1074`, commit cc317658c, 2026-12-03, API 1.283.0-mut1074) already has most of §3.1 and §3.3: `classify.ts` (shop by sender domain, kind in en/ar/he, `isNotAPurchase`), `schema-order.ts` (schema.org Order), the pipeline and intake wiring, and a test file. Its message says "shop rules wait for real fixtures". So this brief's build is **only**: the per-shop total / order-number / currency readers (`receipts/extract/shops/{amazon,ebay}.ts`), checks of the existing classifier against the real samples (the eBay "ORDER UPDATE" subject must classify as shipping; the Amazon "Order Confirmation" body must not trip the `refund`/`cancellation` words), fixtures, and the order-number dedupe if the branch lacks it. Work continues on that branch, rebased on main (it is 401 commits behind). Nothing in §3 is rebuilt.

## 1. Problem

A forwarded shop order email has no attachment, so it files as one receipt whose file is the rendered body and whose fields are empty (`documentsOf`, `email/inbound/pipeline.ts`). The person types everything.

Replaying the samples through the current extractor (`extractReceipt` on the body text):

| Email | Currency | Total | Date | Vendor |
|---|---|---|---|---|
| Amazon order confirmation | USD ok | missed ($69.36 on the page) | missed | "Order Confirmation" (wrong) |
| eBay order confirmed | USD ok | missed ($44.41) | missed | none |
| eBay order update, shipped ×2 | ok | missed, and there is no order total in them | missed | the ETA line (wrong) |

Two failures matter more than the empty fields:
1. **Shipped, delivered, refund and cancelled mail files as a receipt** (it looks like one). Today it lands in To review.
2. **Vendor is read from the first line of the body**, so a wrong name gets filled in with confidence.

## 2. Acceptance criteria

1. Mail from a verified Amazon or eBay sender domain is classified: ORDER, SHIPPING, DELIVERY, REFUND, CANCEL, OTHER.
2. SHIPPING, DELIVERY and CANCEL file nothing: outcome `NOT_A_PURCHASE`, listed in arrivals with "File anyway" (plan §1074 step 1).
3. REFUND files a receipt marked refund, amount left empty (never a guessed negative).
4. ORDER fills, each only when read with confidence, otherwise left empty:
   - total and currency from the **charged total** (eBay: item + shipping, `$44.41`, not the item price `$27.75`);
   - vendor = "Amazon" or "eBay" (the shop, from the verified From domain, never from the body);
   - date = the email's original `Date` header in the profile's timezone (the body has none);
   - order number, kept for dedupe and as the receipt's document number.
5. The same order forwarded twice, or its confirmation and a later copy, files once: dedupe on (shop, order number hash) within the profile, 90 days.
6. A mail with several orders, or a total that can't be told apart from an item price, fills no total.
7. Nothing is read from a mail whose From fails DMARC (ADR-390 unchanged). Shop rules run only after the sender is verified.
8. No shop text is logged: counts and codes only.
9. Anything not Amazon or eBay is untouched: it keeps today's behaviour (rendered body, empty fields).

Not in this ticket: SHEIN, AliExpress, ASOS, Next (waiting for samples), the AI fallback for other shops (plan §1074 step 5, separate ticket), the WeasyPrint renderer (step 4).

## 3. Design

### 3.1 Where each piece runs

```
unwrap (original From, Date, Subject)
  → verify sender (auth.ts, unchanged)
  → classify.ts   (shop + kind)            NEW, pipeline-level, before intake
        SHIPPING/DELIVERY/CANCEL → NOT_A_PURCHASE, stop
        ORDER/REFUND/OTHER       → render body PDF (today's renderBody) → intake
  → read job: extractReceipt(pdfText) + shop layer (receipts/extract/shops/{amazon,ebay}.ts)   NEW
```

- **Classify before intake**, because it decides whether anything is filed. Inputs: shop from the original From domain, then per-shop rules on subject and body keywords. Pure function, no I/O.
- **Read after intake**, as the shop layer on top of `extractReceipt`, because the read job already runs on the stored receipt and its PDF text layer. The shop is known from the fingerprint the intake stores (`setFingerprint`, `senderDomain`), the date from `receivedOn` (set by intake from the original Date). No new storage and no new job.
- The shop layer only overrides fields the generic reader got wrong or left empty, and only for a known shop domain. A generic reader result with higher confidence stands.

Alternative considered: run shop rules in the pipeline and write the suggestion at intake. Rejected: intake deliberately files "an uploader and no suggestion" (`reader.decide`), and a second place that writes suggestions would bypass the read job's confidence and AI-cap rules.

### 3.2 Rules from the samples

| Shop | ORDER signals | Not a purchase | Total | Order no. |
|---|---|---|---|---|
| Amazon (`auto-confirm@amazon.com`) | subject `Your Amazon.com order of "…"`, body "Order Confirmation" | `shipment-tracking@`, `order-update@`, "Shipped", "Delivered", "Refund", "Cancel" | `Order Total: $X` | `Order #NNN-NNNNNNN-NNNNNNN` |
| eBay (`ebay@ebay.com`) | subject `✅ ORDER CONFIRMED:`, body "your order is confirmed" | subject `🚚 ORDER UPDATE:` ("being shipped") | `Total charged to x -NNNN $X` (the `Order total` block) | `Order number : NN-NNNNN-NNNNN` |

- eBay's seller name (`Seller : techsaver`) goes in the note only if it is read reliably; it is not the vendor.
- Amazon's `Order Total` is the order-time total. Import fees come on a later email, so the receipt can differ from the card charge. The review screen already lets the person correct it; say so in the brief's open questions, not in UI copy.
- Subject emoji prefixes are part of the signal and must survive subject decoding.

### 3.3 Files

- `server/src/email/inbound/classify.ts`: `classifyShopMail({ fromDomain, subject, text }) → { shop, kind } | null`. A null is "not a known shop": the pipeline does what it does today.
- `server/src/email/inbound/shops/{amazon,ebay}.ts`: the keyword tables per shop and language (en now; ar, he added with samples). One table per shop, one shared matcher, so a new shop is a new table, not new code.
- `server/src/receipts/extract/shops/{amazon,ebay}.ts` and `shops/index.ts`: `readShopOrder(shop, text) → { totalMinor, currency, orderNumber }`, using the existing `amounts.ts` and `currency.ts` helpers.
- `receipts/extract/extract.ts`: one call to the shop layer when the shop is known.
- Outcome `NOT_A_PURCHASE` is reserved by MUT-1073 (`outcomes.ts`); use it, add nothing to the schema.
- Order number dedupe: reuse the (domain, id) dedupe path in `withoutKnown`; add the shop order hash as a second key, 90 days.

### 3.4 API, errors, schema

- No new endpoint. The arrivals API already carries `outcome`; `NOT_A_PURCHASE` rows get the "File anyway" action (plan §1074, MUT-1076 portal / phone).
- No Prisma migration expected (document number and fingerprint columns exist). If the order-hash dedupe needs a column, it goes in as a nullable column with a partial unique index; confirm before building.
- Error states: classifier returns null → today's path; a rule that throws → treated as null and counted (`shop_rule_error`), never a failed email.

### 3.5 Reuse (COMPONENT_REGISTRY / PATTERNS)

Reuses `splitReceipts`, `unwrap`, the sender verification, `renderBody`, `extractReceipt`'s amount, currency and date helpers, the fingerprint and the dedupe path. New code is the two tables, the classifier and the shop layer. No new component, no new pattern beyond "per-shop rule table", which gets a PATTERNS.md entry on landing.

### 3.6 i18n, cost, infra

- i18n: classifier keywords are data, not UI text. The only user text is the existing arrival outcome copy (MUT-1076's); `NOT_A_PURCHASE` already has keys in the copy deck. Minimal UI copy rule: the arrival row says what it is and offers "File anyway", nothing else.
- Cost: pure CPU on text already in memory. No AI call, no sidecar change, no new Cloud Task.
- Infra: none.

### 3.7 Impact

- Shipped and delivered mail from Amazon and eBay stops filing receipts. That changes what people see in To review. It follows ADR-390 and the plan, but it is a behaviour change: tell Basel it ships with the release notes.
- Telemetry: counts only, via the existing arrival outcome events; no shop names or order numbers in logs.

## 4. QA scenarios (release-qa, portal; spec goes in `qa/features/portal/email-receipts.yaml`)

1. Forward an Amazon order confirmation → the receipt in To review shows Amazon, USD 69.36, the original email date, order number; nothing else is filled.
2. Forward an eBay order confirmation → eBay, USD 44.41 (not 27.75), order date, order number.
3. Forward an eBay "order update: shipped" mail → no receipt; the arrival reads "not a purchase" with "File anyway"; tapping it files the rendered mail.
4. Forward the same Amazon order twice → one receipt.
5. Forward a mail from an unknown shop → today's behaviour: one receipt, rendered body, fields empty.

## 5. Test plan (the `-tests.md` file follows approval)

- Unit: classifier per shop and kind (table-driven from the fixtures); shop reader per field (total, currency, order number); eBay total is the charged total; Amazon with and without the `Order Total` line; a mail with two orders; a rule that throws.
- Fixtures: the samples, anonymised by script (names, addresses, card digits, order numbers, item ids replaced; headers and structure kept), stored in `server/src/__tests__/fixtures/shop-mail/`. A fixture with a failing DMARC verdict proves rules never run for it.
- Integration: dev-inbound (`/admin/v1/dev-inbound`) with each fixture end to end: outcome, receipt fields, dedupe on the second send.
- Regression: the existing inbound pipeline and extractor suites unchanged and green; the root suite too, since `src/hosted/local` imports server code.
- Coverage: 100% on `classify.ts` and the shop readers (critical logic).

## 6. Open questions for Basel

1. **eBay and Amazon totals:** file the order-time total as read, leaving import fees to the person? (Recommended; it is what the mail says.)
2. **Date:** use the email's date as the receipt date for order mail. Right for "owed/paid on order", but a shop that charges at shipment would differ. OK for v1?
3. **Refund mail with a PDF** (the Kiwi "proof of refund" sample has an attachment, so it takes the attachment path, not this one): in scope here or its own ticket?
4. **More samples** needed before the second batch: Amazon shipped, delivered and refund; eBay refund or return; SHEIN and AliExpress; ar and he versions.
5. Does MUT-1074's current Jira state still match the plan (status "Planned")? I have not checked Jira.

## 7. As built (2026-12-06)

The shop layer is not in the read job (§3.1): the branch already read a body's suggestion in the pipeline (`readBody`, source `rules`, stored by intake), so `readShopOrder` plugs in there, after schema.org markup, and the email's date arrives as `dateOn` (profile day). ADR-449. The classifier needed one word ("is being shipped") for eBay's "ORDER UPDATE" mail. Tests: `shop-orders.test.ts` and three dev-inbound cases.
