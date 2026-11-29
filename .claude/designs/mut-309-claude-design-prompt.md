# MUT-309 — Claude Design prompt (paste into claude.ai/design)

Attach `mut-309-portal-bills-claude-design.zip` (the wireframe, the brief, DESIGN.md), then paste everything below the line.

---

Design vendor bills for MTB3A (متابعة), a money tracker for small firms. The web portal is the main surface; the phone screens are a reference for the parallel phone build. Open `mut-309-portal-bills-wireframe.html` from the zip: it is the clickable wireframe with every screen and state (toolbar at the top switches screen, Arabic/English, light/dark, 1180/375 px). Keep its layout, flows and copy exactly; your job is visual finish and the art, not new features.

Brand and rules (from DESIGN.md in the zip):
- Arabic first, right to left; English mirrors. Fonts: Thmanyah Sans for words, Thmanyah Serif Display 700 for page titles, IBM Plex Mono with tabular numerals for every amount. Western digits in Arabic; Levantine month names (كانون الأول).
- Colours by role: cream canvas, warm white surfaces, ink text, one purple accent. Status pills: rose = overdue ("12 days late"), butter = due within 7 days ("Due in 3 days"), mint = paid, neutral grey = partly paid; an unpaid bill due later has no pill. No peach in the UI. Words carry the meaning, colour only helps. Light and dark both.
- Operate mode: tables, rows and drawers, no decoration that carries no meaning. Drawers come in from the inline end (left in Arabic), 480 px, full width on a phone. Panes swap inside one drawer (details → record payment → edit); never a drawer on a drawer.
- Minimal copy: only labels, statuses, dates, amounts and actions. No explanatory sentences.
- Money keeps its currency: ILS and USD are never added together; every total is per currency.
- Home never shows money totals: the "Bills due" group lists vendor names and days only.

Screens to finish (desktop 1180 and phone 375 each, Arabic and English, light and dark):
1. Spent › Bills tab: We owe and Overdue strip, the aging row (Not due · 1–30 · 31–60 · Over 60 days), currency switch, Open · Overdue · Paid filter, the table (Vendor + title, Due, Status pill, Amount, Left).
2. New bill drawer (vendor, amount + currency, collapsed VAT row, bill date, due date with 30/60-day chips, title, vendor's invoice no., category, notes).
3. Bill drawer, details: status pill, Total · Paid · Left, dates, VAT, payments list with a Reverse text button per payment, the receipt row, footer Edit + Record payment (Delete only while unpaid).
4. Record payment pane: amount (defaults to what is left; the over-amount field error), date, Bank transfer / Cash, reference, "Left after this".
5. Reverse in place: one sentence with the payment number and amount, a required reason, Cancel and a danger Reverse payment.
6. Review receipt page with the Expense · Bill switch (receipt image large on one side, the bill form with "From the QR code" captions on the other).
7. Owed page with "Owed to us" and "We owe" side by side for one currency.
8. Home, Waiting lane: the "Bills due" group (overdue first, then due this week).
9. A read-only expense posted by a bill payment: lock line, "From bill · {vendor} ›".
10. Phone reference: Bills list (Overdue · Due this week · Later), the bill, the Record payment sheet, a payment waiting to send.

Art to draw (SVG, three colours only: field ground, primary purple, peach-strong, so dark mode needs no second drawing):
- `bills-empty`, 160×160: the empty Bills list ("No bills yet"). A single vendor bill with a due-date tab, calm, in the style of the existing empty-state scenes (a nuqta dot may drop in). It has a reading direction (a paper with lines), so also draw `bills-empty-rtl` mirrored for Arabic; never mirror with CSS.
- Optional `bill-paid`, 120×96: a small inline spot for a bill just settled (shown once in the drawer after the last payment), with a still frame for reduced motion.

Motion (spec only, short): the Record payment pane's "Left after this" figure counting to its new value (spring, under 400 ms), and the status pill changing from "Partly paid" to "Paid" after the last payment. Reduced motion: a 150 ms fade.

Deliver: the finished screens as a single HTML or Figma-style board, the SVGs (`bills-empty.svg`, `bills-empty-rtl.svg`, optionally `bill-paid.svg`), and the motion notes. Do not change any copy, flow or field order from the wireframe; flag anything you think is wrong instead of changing it.
