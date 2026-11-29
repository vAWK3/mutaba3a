# MUT-309 motion notes

## 1. "Left after this" counts to its new value (Record payment pane)
- Trigger: the amount field holds a valid number and typing has paused for 120 ms.
- Tween old → new on `--ease-spring` (stiffness 380, damping 34, mass 1). Settles in ≈340 ms, never over 400 ms. Format each frame through Intl with 2 decimals; Plex tabular numerals keep the width steady.
- Over what's left: no count. The figure cross-fades to "—" in 150 ms as the field error appears under Amount.
- Reduced motion: 150 ms cross-fade from old to new.
- Nothing is announced during the count.

## 2. Status pill → "Paid" after the last payment
- Trigger: Record payment succeeds and Left hits 0. The pane swaps back to details showing the old pill (Due in 2 days / Partly paid / n days late).
- Pill ground cross-fades to mint. The old word slides 4 px up and out while "Paid" slides in from 4 px below (`--ease-spring`, 260 ms). Pill width springs between the two words in the same 260 ms.
- Left in Total · Paid · Left counts to 0.00 in step (same curve as motion 1).
- Then the `bill-paid` spot shows once above the pill: the paper rises 8 px and fades in (200 ms). The stamp scales 0.6 → 1 on `--ease-overshoot` (300 ms, starting at 120 ms). The check draws via stroke-dashoffset (180 ms, starting at 300 ms). Everything is done by 600 ms, and the spot doesn't come back when the drawer is reopened.
- A polite live region says "Payment recorded · ₪0.00 left", and focus goes back to the drawer title.
- Reduced motion: the pill, the figure and the spot each fade in over 150 ms. The spot is the still (`bill-paid.svg`).

## 3. bills-empty drop-in (`Scene motion="drop-in"`)
- The peach nuqta (`id="nuqta"`, the full stop after the third line) drops 18 px from above on `--ease-spring`, 600 ms, once. Everything else stays still.
- Reduced motion: final frame.

## Art colours
The SVGs use only three fills: `#F4F2FB` field ground, `#795DBA` primary, `#D8953D` peach-strong (from `oklch(0.72 0.13 70)`). The generator maps these to `--m-field-bg`, `--m-primary` and `--m-peach-strong`. Please confirm `#D8953D` is the hex the generator expects for peach-strong.
`-rtl` files are mirrored drawings with their own coordinates, not CSS flips. The check mark in `bill-paid-rtl` is moved across but not mirrored, because it's a symbol.
