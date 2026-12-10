# ADR draft: issued documents carry one accent colour; the letterhead preview is the PDF (MUT-1611)

The first build ticket that lands it (MUT-1633 letterhead data) gives it the next free ADR number in `.claude/DECISIONS.md` and adds the override rows.

**Status:** Proposed. Active once Basel picks the direction (MUT-1613).

**Context.**
- ADR-261 (MUT-640, Basel 2026-11-22) fixed three styles that "never differ in colour (black or blue ink on white)".
- ADR-263 item 6 made the letterhead an HTML mock that follows the forms.
- A first-time potential user called the demo documents basic, and the spike (MUT-1612) traces most of that to the missing colour and the weak table structure.
- Basel's epic MUT-1611 asks for colour, headers, titles and styled tables, and for a preview that matches the PDF.

**Decision.**
1. Each style has a default accent. A profile may pick one of a few preset accents (keys in `issuing/types.ts ACCENTS`). The accent and computed tints of it are the only colours besides the near-black text and white.
2. The accent is snapshotted on each document in its issuer JSON (`accent`), as is its signature (`signatureId`, `signerName`, `signLine`). A document without them prints with its style's default accent, mapped from its `ink` (BLACK → graphite, BLUE → blue).
3. Already-issued documents print with the current layouts on their next copy. Their content is unchanged; only the look moves.
4. The letterhead preview is a draft PDF of a sample document, rendered by `layoutDocument` and drawn with pdfjs, so preview and print cannot drift.
5. A visible "digitally signed" text mark prints wherever the PAdES signature is applied (ADR-265). The signature field stays invisible.

**Overrides.**

| Overridden | By | Date | Why |
|---|---|---|---|
| ADR-261: "black or blue ink only" | this ADR | 2026-12 | Basel, MUT-1611: documents need colour to look finished |
| ADR-263 item 6: "the letterhead is HTML" | this ADR | 2026-12 | The preview must match the PDF |
| MUT-640 AC3: "no other colour appears" | this ADR | 2026-12 | The gate now allows the text ink, white, the accent and its tints |

**Consequences.** `ink` stays in the API for older phone builds and leaves the portal UI. The gate test changes its colour assertion. Accents must reach 4.5:1 contrast on white and read in greyscale.
