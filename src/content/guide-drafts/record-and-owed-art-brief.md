# Claude Design brief: the "Record income and expenses" and "Owed and payments" guide art (draft, 2026-12-05)

Paste everything below the line into Claude Design, in the **Mutaba3a Brand v2** project. It adds two guides to the set already delivered (`guide-tax-*`, `guide-accountant-*`, `guide-claude-*`, `guide-scan-*`, `guide-banktext-*`, `guide-invoice-*`), so attach that delivery's `assets/illustrations/source/` as the reference.

---

You are drawing the illustrations for two more MTB3A (متابعة) guides, in the same set and the same hand as the ones already delivered. Arabic first, right to left.

## Ground rules (unchanged)

- Brand v2 only, rounded 3 px strokes, the nuqta as the one peach accent. **Three colours only**: field background, primary ink, peach-strong. No words and no real numbers in the art: grey bars for text, abstract marks for amounts.
- Sizes: the **hero 120 x 96**, each **step 160 x 160 with its subject inside the central 120 x 96**. Draw each guide as one story.
- **Right to left.** Anything that points or progresses in a direction ships `<name>-rtl.svg`. Say which scenes are direction-neutral. Never mirror in CSS.

## Guide 1: Record income and expenses (phone keypad first)

- **`guide-record-hero`** (120 x 96): a phone with the Capture keypad, a small coin leaving a pocket and another arriving, the nuqta between them.
- **`guide-record-1`: choose Expense or Income.** A two-way switch, one side lit; an arrow out, an arrow in.
- **`guide-record-2`: type the amount.** A keypad with three keys pressed and an amount bar above; a small swipe mark under it for the currency (needs `-rtl`).
- **`guide-record-3`: pick a category, or Received or Owed.** A row of chips, one chosen; for income, two tabs, the second with a small clock. Reading order, so `-rtl`.
- **`guide-record-4`: save.** The save button pressed, a short undo arrow curling back from a corner, the entry settling in a list.

## Guide 2: Owed and payments

- **`guide-owed-hero`** (120 x 96): a client folder with a sheet half filled (the balance), a peach coin about to drop in.
- **`guide-owed-1`: open the client's entry.** A list of three entries, one lifted, a small clock mark on the oldest (needs `-rtl`).
- **`guide-owed-2`: press Record payment.** A button highlighted, a coin above it. Likely direction-neutral; say so.
- **`guide-owed-3`: amount, date, method.** One sheet: an amount bar half filled, a date chip, two method chips (cash, bank) one chosen (needs `-rtl`).
- **`guide-owed-4`: settled or partly paid.** The entry's bar filling; a check on one version of the entry and a partly filled bar on another side by side. Calm, never a warning.

## Motion

None new. Each step is a still; the guide sheet's existing step-change motion applies.

## What to send back

One SVG per scene named exactly as above (`assets/illustrations/source/<name>.svg` and `<name>-rtl.svg`), three colours only, plus the overview page with light and dark, LTR and RTL side by side. State which scenes are direction-neutral.
