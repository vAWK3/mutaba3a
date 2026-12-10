# Claude Design brief: intake icons (scan, statement, cheque)

Route: paste everything below the line into Claude Design, in the shared **Mutaba3a Icons** project (MUT-335). Attach as references:
- `assets/icons/source/receipt.svg`, `upload.svg`, `file.svg`, `email-in.svg`, `attach.svg`, `books-check.svg`, `tax-invoice.svg` (the neighbours these icons sit beside);
- `mutaba3a-flutter/mutaba3a/.claude/designs/mut-335-icon-inventory.md` (the style sheet).

Asked by: MUT-1650 (Basel, 2026-12-10). The Scan way to attach (Income › To attach, MUT-1652 / MUT-1653) has no icon, so its slot is empty. MUT-1630 (To review intake icons) also needs statement and cheque icons and has the same rule: never a stand-in. All three are briefed together so the set matches.

Once picked: DesignSync pulls the result into mutaba3a-flutter `assets/icons/source/`, it is mirrored byte-identical into mini-crm `assets/icons/source/`, and both codegens are rerun (`assets/icons/README.md`). Add the rows to the MUT-335 inventory.

---

You are adding three icons to the **Mutaba3a Icons** set you already have. MTB3A (متابعة) is a money tracker for freelancers and small firms. These icons mark **how a document came in**: by camera scan, from a bank statement, or as a cheque. They appear at 18-20 px beside a word, in rows and on buttons such as "Scan · Photo · File or PDF · Forward by email", next to the existing `upload`, `file` and `email-in` icons. They must look like one family with those.

## Rules (the set's style sheet)

- **Grid and stroke:** 24 × 24 viewBox, `stroke="currentColor"`, `stroke-width="2"`, round caps and joins, `fill="none"`. Soft corners (rx about 2-2.5, as in `email-in`'s envelope).
- **The nuqta:** every multi-part icon in the set carries one filled dot (`<circle id="nuqta" … fill="currentColor" stroke="none"/>`, r 1.4-1.6). Put it where it means something (the shutter, a highlighted line, the signature).
- **Named parts:** group each natural sub-part with an `id` (`body`, `lens`, `lines`, `nuqta` …). The animation runtime targets them; there is no motion in this brief.
- **Colour:** currentColor only. No fills except the nuqta, no hex.
- **RTL:** say for each icon whether it is directional. Directional icons are drawn once in LTR and mirrored in code; never deliver a second drawing.
- **No letters, digits or currency signs** inside the icons: the portal is Arabic, Hebrew and English.
- Must read at 16 px. Check at 16 / 20 / 24 on light and dark grounds.

## The three icons

1. **`scan`**: taking a photo of a paper document with the phone. It sits first in "Scan · Photo · File or PDF · Forward by email". It must not look like `upload` (tray and arrow) or like a generic camera app icon. Ideas: a document page inside four corner brackets (a viewfinder) with the nuqta as the focus point; or a phone outline whose screen shows a page with lines; or a camera body with a page edge behind it.
2. **`statement`**: a bank or card statement, a page of many rows. It must differ from `receipt` (torn zig-zag bottom) and `tax-invoice` (page with a % slash). Ideas: a tall page with 4 even rows and a nuqta on one row (the row being matched); or two stacked pages with rows.
3. **`cheque`**: a paper cheque, wide and short. Ideas: a wide rounded rectangle with a line for the amount and a signature squiggle ending in the nuqta; or the same with a perforated edge on one side. It is likely directional if the squiggle reads like writing; say so.

## Deliver

- **For each icon, 3 alternatives (A, B, C)** on one board, each shown at 16 / 20 / 24 px in light and dark, in a row beside `upload`, `file`, `email-in` and `receipt` so the family fit is visible.
- After Basel picks one per icon: `scan.svg`, `statement.svg`, `cheque.svg` in the set's source format (the same markup shape as `email-in.svg`), plus a one-line note per icon on its parts and whether it mirrors in RTL.
