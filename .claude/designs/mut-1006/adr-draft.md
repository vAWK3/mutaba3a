# ADR draft (MUT-1008 gives it the next free number in `.claude/DECISIONS.md`)

## ADR-NNN: An Opted-In Person's Receipts May Be Read by Claude on Vertex AI (EU) When OCR Leaves Date, Total or Vendor Empty, or Reads the Total Unsure (Amends ADR-199, ADR-220; Epic MUT-1006)

**Status:** Proposed (2026-12-02, Basel's decisions in MUT-1006 and its children; plan `.claude/designs/mut-1006/plan.md`). Accepted when MUT-1008's DPA check is noted below.

**Override log:**
- **What changes:** ADR-199 §2 and ADR-220 ("self-hosted, no LLM, no third party"; the alternative "an LLM or a third-party OCR API. Rejected") become: for a person who turned AI reading on, on a paid plan and under its monthly cap, the API may send a receipt's stored original (a downscaled copy) or its PDF text, and the profile's category names, to Claude Haiku 5.5 on Google Cloud Vertex AI in the `eu` multi-region, and Claude Sonnet 5.5 on the same endpoint for fields Haiku left empty. ADR-220 §5 (fill-absent) is amended **for totals only**: an OCR total read below the re-check threshold may be replaced by the AI's total while the receipt is To-review, unapproved, and the suggestion still holds the OCR value.
- **Why:** prod reads on 2026-12-02 left date, total or vendor empty on most receipts (amount 42%, date 61%, vendor 22%) and took pre-VAT lines as totals at 0.66–0.85 confidence; every empty field is typing, and an empty date was saved as the upload day.
- **What replaces it:** this ADR. ADR-220 §1–§4 and §6–§9 stand; receipt-ocr keeps no egress; the API makes the call.
- **Date / who:** 2026-12-02, Basel.

**Decision:**
1. **Trigger.** After the OCR read and vendor memory: date, totalMinor or vendorName absent, or totalMinor from OCR below the threshold set by MUT-1007. One AI read per receipt.
2. **Gates, all required.** `RECEIPT_AI` deploy flag; the uploader's opt-in (consent time and version recorded, default off); the organization on Solo, Business or Firm; the plan's monthly `aiReadsPerMonth` cap, always hard, never lifted by the over-cap gift.
3. **What is sent.** A downscaled image produced by receipt-ocr under its decode caps, or the PDF text layer; the profile's category ids and names. Never other records, names of people, or anything from another profile.
4. **What comes back is a suggestion.** Fields carry `source: ai` and an `ai-…` reader version; fill-absent everywhere except the totals re-check; a person's value, an approved or filed receipt never changes.
5. **Category.** Vendor memory first; else one of the profile's live categories or none; never a new category.
6. **No text kept or logged.** `AiReadError(code)` with a fixed message and no cause, as `OcrReadError`; only suggested fields and codes are stored.
7. **Failure is silent.** Cap, timeout, refusal or invalid output: the OCR result stands with a reason code.

**DPA check (filled by MUT-1008):** Google Cloud service terms for Vertex AI partner models: training on customer data; abuse-monitoring retention; Anthropic's role under Google's terms; `eu` processing. Links and findings here.

**Consequences:** the privacy policy lists Google Cloud (Vertex AI), EU, as an optional sub-processor used only for people who turn AI reading on (ar, en, he). Cost about $0.54 per 1,000 Haiku reads, Sonnet ~$10.78 per 1,000 for escalations. The edit rate is reported per source.

**Alternatives considered:** Gemini Flash on Vertex (7–15× the Haiku cost after 2026-12-31); Anthropic API direct (no EU residency guarantee, a new vendor contract); reading every receipt with the AI (cost, and sends receipts that OCR already read fully); no AI, tune OCR only (MUT-541 continues regardless, but does not reach the bar on thermal photos).
