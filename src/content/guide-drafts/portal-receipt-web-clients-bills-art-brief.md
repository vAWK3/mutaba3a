# Art brief: four guides (MUT-1523, MUT-1524, MUT-1455)

Paste everything below the line into Claude Design, in the **Mutaba3a Brand v2** project. Attach the delivered guide scenes
(`guide-scan-*`, `guide-emailin-*`, `guide-record-*`, `guide-owed-*`, `guide-signup-*`) as the reference: same line weight,
three colours (field background, primary ink, peach-strong), no words and no real numbers in the art (grey bars for text,
abstract marks for amounts), the nuqta as the one accent.

---

Draw the scenes for four MTB3A (متابعة) guides in the same set and hand as the scenes already delivered. Sizes: **hero 120 x 96**,
each **step 160 x 160 with the subject inside the central 120 x 96**. Right to left: anything that points or progresses in a
direction ships `<name>-rtl.svg`; say which scenes are truly direction-neutral and we will list them as neutral. Never mirror in CSS.
Send back one SVG per scene (`assets/illustrations/source/<name>.svg` and `<name>-rtl.svg`) plus the overview page, light and
dark, LTR and RTL side by side.

## 1. Add a receipt to an expense on the portal (MUT-1523), `guide-receipt-*`

A desktop browser window, not the phone: this is the portal's own way, so do not reuse the phone scan scenes.

- `guide-receipt-hero`: a browser window with an expense row, a paper receipt clipped to it.
- `guide-receipt-1`: a list of expense rows, one with a small peach marker (needs a receipt) being pressed (needs `-rtl`).
- `guide-receipt-2`: a drawer open from the reading end, a "Receipts" block inside it with a plus button and a file icon sliding in (needs `-rtl`).
- `guide-receipt-3`: the same drawer with the receipt now listed as a small thumbnail row and a download arrow (needs `-rtl`).

## 2. Use MTB3A on the web (MUT-1524), `guide-web-*`

The phone and the computer showing the same account.

- `guide-web-hero`: a phone beside a laptop, both showing the same small profile card.
- `guide-web-1`: a laptop with a browser address bar (grey bars, no text) lit (likely direction-neutral).
- `guide-web-2`: a sign-in card, two field bars and a button; the nuqta on the button (needs `-rtl`).
- `guide-web-3`: the opened portal: a profile list on the reading side, report and document tiles beside it (needs `-rtl`).

## 3. Add a client and read their statement (MUT-1455), `guide-clients-*`

- `guide-clients-hero`: three client rows and a statement sheet fanned behind them.
- `guide-clients-1`: a short client list with a plus button pressed and a new row appearing (needs `-rtl`).
- `guide-clients-2`: one row lifted from the list opening into a client page (needs `-rtl`).
- `guide-clients-3`: a statement control: a format choice of three small sheets with one chosen, and a period bar (needs `-rtl`).
- `guide-clients-4`: a finished statement sheet (billed and received columns as grey bars) with a download arrow into a tray (needs `-rtl`).

## 4. Record and pay a bill (MUT-1455), `guide-bill-*`

Money going out, so use the outgoing direction the set already uses for expenses.

- `guide-bill-hero`: a vendor bill sheet with a small clock mark and a half-filled bar for what is left.
- `guide-bill-1`: a bills list, empty but for a plus button being pressed (needs `-rtl`).
- `guide-bill-2`: a form sheet with three field bars (vendor, amount, due date) and a save button (needs `-rtl`).
- `guide-bill-3`: a payment form: amount, date and method bars, a receipt upload slot, a record button (needs `-rtl`).
- `guide-bill-4`: the bill with its bar now full or part full and a state chip, calm and final (needs `-rtl`).

## Motion

None new. The guide drawer uses the existing entrance motion; give each step a still.

## Correction after the first delivery (2026-12-11)

The first delivery (35 files) was refused by `npm run illustrations:generate` and does not match the set. Redraw in the existing
guide-scan / guide-record / guide-owed style and file format:

- Plain SVG attributes only: no `<style>`, classes, `<title>`, `role`, or `prefers-color-scheme` block. Dark mode comes from theme tokens.
- Three colours only: `#F4F2FB` (field), `#795DBA` (ink), `#E89960` (nuqta). Rounded 3 px strokes.
- Same scene list, sizes (hero 120 x 96, steps 160 x 160) and `-rtl` twins as above; `guide-web-1` stays direction-neutral.
