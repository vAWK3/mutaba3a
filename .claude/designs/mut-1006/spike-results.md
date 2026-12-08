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

## Model comparison (run 2026-12-08)

94 receipts from Basel's own two profiles (62 PDFs, 32 JPEGs), read by the repo's own reader (`AnthropicClaudeModel`, prompt generation 1): Haiku 5.5 as the first read, Sonnet 5.5 as the escalation, each on every receipt. Scored on the 28 that were approved, against the approved values. Run from a scratchpad script; no image or text is in the repo.

Right / wrong / missing, out of 28:

| Reader | Date | Total | Vendor |
|---|---|---|---|
| OCR only | 19 / 0 / 9 | 23 / 0 / 5 | 14 / 4 / 10 |
| Haiku 5.5 | 21 / 6 / 1 | 27 / 1 / 0 | 15 / 11 / 2 |
| Sonnet 5.5 | 22 / 4 / 2 | 27 / 0 / 1 | 17 / 8 / 3 |

Filled on all 94 receipts: OCR date 28, total 32, vendor 27. Haiku 87, 85, 89. Sonnet 83, 82, 86. No call failed.

How to read the "wrong" cells:
- **Vendor:** most are the right company under another spelling (`כביש 6 חברה לניהול דרך` against `כביש 6`, `Partner` against `פרטנר`), because the match is a loose text match. Real misses are few (`yellow` for `Paz`, `PEACE TOURISTS LTD.` for the Arabic name).
- **Date:** in 5 of the 6 Haiku misses (3 of Sonnet's 4) OCR had no date, and the approved date is close to the upload day, so the "truth" may be the upload-day default (the known empty-date problem), not the receipt. One is a real error: Haiku read 12 January for 1 December (day and month swapped) where OCR was right.
- **Total:** one Haiku error (2,810.00 for 41.00, confidence 0.6). Sonnet none.

Findings:
- The AI fills about 90% of each field where OCR fills about 30%. It lifts completeness a lot.
- It is wrong more often than OCR where OCR answers: OCR was never wrong on date or total here, only silent. This supports ADR-220 §5: the AI fills only empty fields and the re-check applies to totals only.
- Sonnet is slightly better than Haiku on all three fields and a little less complete. Haiku first with Sonnet only for what is still empty stays right.
- Sample is small (28 graded). Language and photo/PDF splits and category accuracy were not measured (the run passed no category list).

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
