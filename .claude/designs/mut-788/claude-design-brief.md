# MUT-788 · Claude Design brief: signup choice and its two paths

Scope: the art and motion for the `/setup` choice ("For a business" / "For my own expenses"), the business path's Home, and the private path's three receipt-scanning screens. Wireframes: [wireframes-desktop.html](wireframes-desktop.html) and [wireframes-phone.html](wireframes-phone.html). This brief adds no copy; every string is the wireframe's and goes through i18n keys (ar + en only).

Ticket: MUT-788, portal `/setup` (Jira MUT). Phone parity is MUT-789, which reuses the same files.

## 1. What is needed

| # | Asset | Where it shows | Kind | New or reused |
|---|---|---|---|---|
| A1 | `choice-business` | the "For a business" tile, 44 × 44 tile, icon 24 | icon (mono, `currentColor`) | new |
| A2 | `choice-private` | the "For my own expenses" tile, same size | icon (mono, `currentColor`) | new |
| S1 | `signup-scan-1` | Scan 1 "Photograph a receipt", scene 160 × 160 | scene, neutral | new, or reuse `guide-scan-1` if it already reads as "photograph a receipt" (check it on the phone first) |
| S2 | `signup-scan-2` | Scan 2 "The amount and date are read for you", scene 160 × 160 | scene, **has direction**: `signup-scan-2-rtl.svg` | new |
| S3 | `signup-scan-3` | Scan 3 "Every receipt lands in your month", scene 160 × 160 | scene, **has direction**: `signup-scan-3-rtl.svg` | new |

Not needed (say so in the review, do not draw):
- Password, passkey, business details: no art. The passkey step uses the existing `PasskeyIcon`.
- Home with the Get started card: no art on the card. Its motion is the existing guide specs (`docs/design/motion/2026-11-27-guides/`: progress fill, step done, card hide). The completion pane is the existing `getstarted-done`.
- Scan capture (the camera screen after "Scan a receipt"): not designed here, it is the existing capture flow.
- Dark variants: none drawn. See §3.

## 2. Style constraints

Match the guide art in `assets/illustrations/source/` (`guide-scan-*`, `guide-claude-*`, `getstarted-done`) and the guide README (`docs/design/motion/2026-11-27-guides/README.md`).

- **Three colours only**, as the generator enforces (any other colour fails the build):
  - field: `#F4F2FB` → `--m-field-bg`
  - primary: `#795DBA` → `--m-primary`
  - peach (nuqta): `#E89960` → `--m-peach-strong`
- **Canvas:** `viewBox="0 0 160 160"`, subject in the central 120 × 96 (the guide rule), so the portal's list and the phone's view use one file.
- **Line:** 3 px strokes, round caps and joins, as in `guide-scan-1`. Fills are the field colour on the strokes, no gradients, shadows, blur or opacity tricks.
- **No text, no numerals, no ₪ inside art.** The copy beside the art carries the meaning; the scene is `aria-hidden`.
- **Subjects:**
  - S1 "Photograph a receipt": a phone camera viewfinder (four corner brackets) over a short receipt with zigzag edge and three lines. The receipt sits centred. Neutral, no direction.
  - S2 "The amount and date are read": a receipt on the inline-start side, a dotted arrow leading to three field rows on the inline-end side (merchant, date, amount, each a short bar and a dot). The arrow is the direction; the `-rtl` drawing puts the receipt on the right and the arrow and rows on the left. Checks and the nuqta are not mirrored.
  - S3 "Every receipt lands in your month": three bars on a baseline rising in order, with one peach nuqta above the tallest bar. The `-rtl` drawing reverses the bar order (tallest reads first from the right). Baseline is not mirrored.
  - A1 "For a business": a storefront or a ledger book with a mark, 24 px, 2 px stroke.
  - A2 "For my own expenses": a wallet with a receipt tucked in, 24 px, 2 px stroke.
- **Direction:** only S2 and S3 have a reading direction, so only they ship a `-rtl` drawing. Never mirror with CSS (`scaleX(-1)`). The `-rtl` drawings are separate files.
- **Naming:** `assets/illustrations/source/signup-scan-1.svg`, `signup-scan-2.svg`, `signup-scan-2-rtl.svg`, `signup-scan-3.svg`, `signup-scan-3-rtl.svg`. Icons go in `assets/icons/source/` (see `assets/icons/README.md`). Run `npm run illustrations:generate` and `npm run icons:generate` after drawing; never hand-edit the generated files.

## 3. Light and dark

- Draw **once**. The generator maps the three colours to `--m-field-bg`, `--m-primary` and `--m-peach-strong`, so dark mode gets its own colours from the tokens. No second drawing for dark.
- Check both themes on the phone and the desktop before handing back: the field colour must stay a quiet ground in dark, and the primary line must keep contrast on the dark surface.
- Icons are `currentColor` only; they take the tile colour from the theme.

## 4. Motion

All motion uses the portal's tokens: `--ease-spring` (`cubic-bezier(.32,.72,0,1)`) for everything here. None of these is a celebration, so **no** `--ease-overshoot`. Each moment plays once and holds its final pose. Reduced motion: show the final frame with no movement (a 150 ms fade is allowed, as in the guides).

| Moment | What moves | Duration | Easing | Reduced motion |
|---|---|---|---|---|
| Screen change (every step in the flow) | The new card comes in from the inline-start edge: opacity 0 → 1, 14 px toward the reading start. The old one is removed at once. | 240 ms | `--ease-spring` | 150 ms fade, or nothing |
| Choice tile press | Scale 1 → 0.98 on press, back to 1 on release | 120 ms in, 200 ms out | `--ease-spring` | none (the press colour stays) |
| Choice tile selected | Border → `--m-primary`, background → lavender tint, then the next screen starts | 160 ms | `--ease-spring` | colour change only, no delay |
| S1 viewfinder and receipt | Four corner brackets draw in (stroke-dashoffset); the receipt drops 12 px and settles | brackets 300 ms, receipt 480 ms, starting at 120 ms; total 0.6 s, once | `--ease-spring` | still frame |
| S2 fields fill | The three field rows fade in and rise 8 px, 140 ms apart; the arrow draws last | each row 320 ms; total 0.9 s, once | `--ease-spring` | still frame |
| S3 bars rise | Three bars grow from the baseline in order, 90 ms apart; the nuqta fades in last | each bar 520 ms; total 0.8 s, once | `--ease-spring` | still frame |
| Step dots | The active dot takes the primary colour | 200 ms | `--ease-spring` | colour change only |

Split any part that moves on two curves over `translate` and `transform` with its own keyframes (the repo's rule). Put each moment in `docs/design/motion/2026-11-29-mut-788/motion-<moment>-spec.md` with the key frames (`-01-…svg`, `-02-…svg`), the still (`-still.svg`) and the `-rtl` frames for S2 and S3. The spec gives every part, property, from, to, start, duration and easing for CSS and Flutter.

## 5. Per-screen summary

| Screen (wireframe) | Art | Motion | Note |
|---|---|---|---|
| 1 · "What will you track?" | A1, A2 (tiles) | screen change, tile press, selected | no default choice |
| 2 · "Finish creating your account" | none | screen change | |
| 3 · "Create a passkey" | none (`PasskeyIcon`) | screen change | placement open, see §6 |
| 4 · "Your business" | none | screen change | one screen, three fields |
| 5 · Home with "Get started" | none | existing guide specs (progress fill, step done, card hide) | |
| 6 · "Photograph a receipt" | S1 | viewfinder and receipt, once | |
| 7 · "The amount and date are read for you" | S2 (+ `-rtl`) | fields fill, once | |
| 8 · "Every receipt lands in your month" + "Scan a receipt" | S3 (+ `-rtl`) | bars rise, once | the CTA is the primary button |

## 6. Open questions for Basel (answer before drawing the final art)

1. **Passkey placement.** The wireframe puts the passkey offer after the password, before either path (as the current setup does before Home). Confirm, or move it to after the business details.
2. **Business details.** One screen with three fields (drawn), or three steps (name, currency, country)? One screen is drawn.
3. **Currency default and list.** Which currencies and which default (ILS is drawn), and does the default follow the country?
4. **Get started items.** "Add a client", "Record an expense", "Create an invoice" are placeholders. Confirm the three items and their order.
5. **Private path after the CTA.** "Scan a receipt" opens the capture flow (drawn as a stub). Does the private path then land on Home, or stay on the capture screen? Its Home is not drawn.
6. **Scan button label in Arabic.** The wireframe uses "صوّر إيصالًا", the pilot welcome's existing key (`hosted.pilotWelcome.steps.scan`). Confirm, or use "امسح إيصالًا".
7. **Copy removed.** The passkey step's lead sentence ("Your password is set…") is dropped in the wireframe to keep copy minimal. Confirm.
8. **Choice is required.** No default is pre-selected and Continue has no skip. Confirm; and say whether the choice can be changed later (You › Account), which the wireframe does not draw.
9. **Starter.** Everyone starts on Starter (MUT-737), so the Starter limits (12 scans a month) are not on these screens. Say if the private path should mention the scan allowance.
10. **Arabic copy.** Drafted for these wireframes; reused existing keys where they exist (password, Create account, Continue, Next, Get started, Home). Needs a native check before it goes in `src/hosted/i18n/ar.json`.
