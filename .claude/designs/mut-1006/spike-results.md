# MUT-1007 spike results: AI accuracy, re-check threshold, caps

Written 2026-12-08 after the build, from the 2026-12-02 production baseline and the decisions the epic already took. No receipt image or text is in this file.

## OCR-only completeness on production (graded 2026-12-02)

Basel's own receipts, last 30 days: 35 uploads, 33 read, graded by eye against the images.

| Field | Right | Missing | Wrong | Right % |
|---|---|---|---|---|
| Amount | 14 | 16 | 3 | 42% |
| Currency | 22 | 11 | 0 | 67% |
| Date | 20 | 13 | 0 | 61% |
| Vendor (of 32) | 7 | 23 | 2 | 22% |
| Amount and date both right | 9 of 33 | | | 27% |

The reader mostly leaves fields empty rather than guess. All 5 wrong values had confidence 0.85 or lower; the 3 wrong amounts took a pre-VAT or pre-tip line. A missing date led to wrong saved dates.

The split by language (ar, he, en) and by photo, screenshot or PDF was not made: 33 receipts is too few to split.

## Model and provider

Decided by Basel, not measured here: Claude Haiku 5.5 first, Sonnet 5.5 only when Haiku leaves a field empty (ADR-371). Provider changed 2026-12-06 to Anthropic's own API, Vertex as the other adapter (ADR-464). Cost for Haiku: about $0.54 per 1,000 receipts (MUT-1007's pricing note).

**Not run:** the planned comparison of about 50 receipts through Haiku and Sonnet (completeness, wrong-and-confident fields, category accuracy), and Gemini Flash. It needs the provider key and sends real receipt images to the provider. The first real numbers come from production: `receipt_ai_read` (MUT-1018) and `/admin/v1/receipts/edit-rates` by source (ocr, ai).

## Re-check threshold

`RECEIPT_AI_RECHECK_THRESHOLD = 0.85` (`server/src/receipts/ai/recheck.ts`): an OCR total under it goes to the AI as its own re-check. Set from the baseline, where every wrong value sat at 0.85 or lower. Retune from the edit rate by source once there are opted-in reads.

## AI-read caps per plan (plan-limit data, MUT-949)

| Plan | AI reads a month |
|---|---|
| Starter | 0 (not offered) |
| Solo | 100 |
| Business | 500 |
| Firm | 2,000 |

At about $0.54 per 1,000 receipts, a full Firm month costs about $1.08. Revisit when the first month of real use is in.
