# MUT-789 · Claude Design brief: phone signup illustrations and motion

Status: draft for Basel's review (2026-11-29). Design only: no app code changes.
Wireframes: [mut-789-phone-signup-wireframes.html](mut-789-phone-signup-wireframes.html) (open in a browser; Arabic first, English toggle).
Parity: the portal's version is MUT-788, which uses the same art through `Scene` (`assets/illustrations/source/`).

## 1. What the art is for

Phone signup asks one question after sign-in: **"Who is this for?"** — a business or a private person tracking their own expenses. The answer sets the business flag (MUT-787). Everyone starts on Starter (MUT-737).

- **Business path:** name → base currency → country → Home with a "Get started" card.
- **Private path:** scan intro → check the details → saved, ending in **Scan a receipt**.

Copy is not in the art. Every word comes from i18n keys (`app_ar.arb`, `app_en.arb`). Illustrations carry no text.

## 2. Style: match the existing phone illustrations

Read these before drawing:
- `mutaba3a-flutter/mutaba3a/lib/presentation/theme/illustrations/generated/onboarding_scene.dart` (generated from `assets/illustrations/source/onboarding.svg`)
- `lib/presentation/theme/illustrations/illustration_shape.dart` (how the shapes are rendered)
- `lib/presentation/theme/illustrations/m_illustration.dart` (the scene list and the `-rtl` rule)
- `lib/presentation/screens/client_books/client_books_art.dart` (how a scene is placed)
- In the web repo: `assets/illustrations/source/*.svg`, including `milestone-first-scan.svg`, `getstarted-done.svg`, `activating.svg`, and their `-rtl` pairs.

Rules that the existing set follows:

| Rule | Value |
|---|---|
| Canvas | `viewBox="0 0 160 160"` (square), or 120 × 96 (5:4) for inline spots |
| Drawing | line art: 3-unit strokes, round caps and joins, shapes filled with the field colour |
| Colours | **exactly three**, the ones the generator maps: `fieldBg`, `primary`, `peachStrong` (see §5). Any other colour fails the generator. |
| Text | none. No letters, numbers or currency signs inside the art. |
| Gradients, shadows, photos | none |
| Direction | a scene that reads left to right ships a second drawing, `<name>-rtl.svg`, for Arabic. **Never mirror with a transform.** Mirror-free subjects (a phone, a check mark, a lock, a sun) use the plain drawing in both. |
| Dark | the same drawing. The generator maps the three colours to the dark palette at runtime, so no second file. Check it reads on `surface` and `canvas` in dark. |
| Motion | a separate motion spec per scene (§4). The SVG parts are named so each part can move: give every moving part its own `id` (for example `receipt`, `check`, `line-1`). |

Peach (`peachStrong`) is the accent: one small mark per scene at most (the nuqta, a check or a tick), as on the existing scenes.

## 3. Asset inventory

Sizes are the width used on the phone. Each asset ships **plain** and, where marked, **`-rtl`**, and each is checked in light and dark.

| ID | Screen | Size | Subject | `-rtl`? | Reuse? | Motion (§4) |
|---|---|---|---|---|---|---|
| `private-intro` | Private 1 (scan intro) | 200 × 200 | A receipt slip lifting into a camera frame, the frame's corners drawn | yes (the slip's text-side) | new; the onboarding scene is the other option | M1: loops quietly |
| `private-review` | Private 2 (check details) | 120 × 96 | A receipt with three lines (vendor, amount, date) | yes (the lines start on the right) | new | M2: lines draw in |
| `private-saved` | Private 3 (saved) | 160 × 160 | A check mark on a receipt, a peach dot beside it | no (one file, mirror-free) | new. `milestone-first-scan` is not reused: it is a "your first" badge with directional text bars. | M3: check draws once |
| `getstarted-card` | Business 5 (Home card) | 120 × 96 | A card with three open boxes | yes (the card's text side) | new. The done state is the existing `getstarted-done.svg`, reused as is. | M4: card rise; step fill (existing spec) |
| `choice-business` | Choice (business option) | 26 px glyph in a 48 px tile | A storefront with an awning, a door and a window | no | **icon**, not a scene: MUT-788's `choice-business.svg` on main (line icon, `currentColor`, 24 px grid, 2 stroke like the rest of the icon set). The 1.8 stroke this brief first asked for was wrong. | none |
| `choice-person` | Choice (private option) | 26 px glyph in a 48 px tile | A person bust | no | **exists:** `assets/icons/source/person.svg`. Use it, unchanged. | none |

Not needed (lists and forms carry no art): business name, currency, country, the Home skeleton lines.

Settled: `private-intro` is a new drawing, not the onboarding scene (`onboarding.svg`), because it shows a receipt meeting the camera rather than the welcome's arch.

## 4. Motion specs

All durations and curves come from the app's tokens (`mutaba3a_theme.dart`, `MMotion`) and the existing motion folders (`docs/design/motion/2026-11-27/`, `…-guides/`). Use these, don't invent new ones.

| Token | Value | Use here |
|---|---|---|
| `spring` | `cubic-bezier(0.32, 0.72, 0, 1)` | every normal movement, screen push, rises |
| `overshoot` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | **only** the saved check (a celebration) |
| `press` | 120 ms, scale 0.96 | button and choice taps (the app already does this) |
| `nav` | 420 ms | the screen push (forward and back) |
| `stagger` | 50 ms between items | lines in `private-review`, rows in the Get started card |
| fade | 150 ms, `easeOut` | the reduced-motion form of any movement |

| ID | Motion | Duration and curve | Loop? | Reduced motion |
|---|---|---|---|---|
| **M1** `private-intro` | The slip slides into the frame, then the camera corners pulse once. Then rest. | slip: 420 ms `spring`; corners: 300 ms `easeInOut` | Loops quietly after the first play: 4 s hold, 300 ms pulse | Final frame, no loop, no pulse |
| **M2** `private-review` | The three lines draw in, top to bottom, 14 px rise and opacity from 0.35 | 420 ms `spring` per line, 50 ms stagger | no | Final frame |
| **M3** `private-saved` | The check draws its stroke once, then the peach tick settles | stroke 600 ms `overshoot`; tick 200 ms `spring` after | no | Final frame (check drawn) |
| **M4** `getstarted-card` | Card rises 14 px with opacity from 0.35; each box fills when its step is done (existing `step-done` spec); the card hides when dismissed (existing `card-hide`: opacity 200 ms linear, scale and height 300 ms spring) | rise 420 ms `spring`; fill and hide per the existing specs | no | Final frame; hide is a 150 ms fade |
| **Screen push** (all) | Forward brings the next screen in from the inline end (left in Arabic, right in English); the old screen moves 30% toward the inline start. Back is the reverse. | 420 ms `spring` | — | 150 ms cross-fade |

Keep it quiet. The celebration is M3 only; nothing else overshoots. No motion on the choice cards beyond the 120 ms press.

## 5. Colour: light and dark

Hex values from `mutaba3a_theme.dart`. Light first, then dark.

| Role | Light | Dark |
|---|---|---|
| `fieldBg` (fills, the receipt paper, the card) | `#F4F2FB` | `#3B334C` |
| `primary` (strokes, the line work) | `#795DBA` | `#BCA9F7` |
| `peachStrong` (the one accent per scene) | `#E89960` | `#EEA471` |
| Page `canvas` (the art sits on this) | `#FCF6ED` | `#221B2D` |
| Card `surface` | `#FFFCF7` | `#2E273C` |

Test each art on canvas and surface in both themes. The line work must stay visible on both grounds.

## 6. Deliverables

- One SVG per asset above, in the web repo's `assets/illustrations/source/` naming: `private-intro.svg`, `private-intro-rtl.svg`, and so on. Icons (`choice-business`) go to `assets/icons/source/`.
- `viewBox="0 0 160 160"` (or 120 × 96 for `private-review` and `getstarted-card`). Named parts for every moving piece. No text, no transforms that mirror.
- A motion note per asset in `docs/design/motion/2026-11-29-signup/` (one folder per moment, matching the existing layout: spec, key frames, still). Each still is the reduced-motion frame.
- Light and dark previews checked against canvas and surface.
- Keep `-rtl` variants only where §3 says so.

## 7. Open questions for Basel

1. Does the choice come before the one-time welcome (MUT-407), or replace it? Where does the Starter step (MUT-731) appear after the choice? This decides whether `private-intro` repeats the welcome's art. (`private-intro` is kept as a new drawing: it shows a receipt meeting the camera, not the welcome's arch.)
2. **Answered (Basel, 2026-11-29): option 1.** Order is terms → choice → paths. Business goes setup → Home; private goes scan intro → check → saved. The one-time welcome (MUT-407) leaves the signup path. The Starter notice (MUT-731) needs a new home; open, being brainstormed.
3. **Answered (Basel, 2026-11-29):** the business answer is not changed later. A private person can add a business to become a business. A business person already has a personal account, so nothing changes for them; they stay a business. Wireframe frame 12 draws the entry point: You (private) → **Add a business** → the same name, currency and country steps → Home. No new art.
4. **Answered:** the Arabic copy in the wireframes is confirmed.

## 8. Starter notice: decided 2026-11-29

Basel chose **plan chip + sheet**. Home shows a small "خطة البداية" / "Starter" chip under the title. Tapping it opens a bottom sheet with the existing Starter copy (`billingHeadlineStarter`, `billingStarterIncludes`, `billingStarterMonthly`, `billingStarterTaxAuthority`) and a close button. Wireframe frame 9 shows it. No new art and no new motion beyond the sheet (a standard bottom sheet, `spring`).

Confirmed by Basel (2026-11-29, "yes to both"):
- The chip is on Home for every profile. Frame 10 draws the private Home with the chip (no Get started card: that is business-only).
- The same sheet opens from You › Plan. Frame 11 draws You with the Plan row. The sheet's close returns to whichever screen opened it (Home or You).
- No new art. Frames 10 and 11 use the existing tab bar and rows.

## 9. Delivered 2026-11-29 and checked

Files are in the worktree at their repo paths, uncommitted:
- `assets/illustrations/source/`: `private-intro` (+`-rtl`), `private-review` (+`-rtl`), `private-saved`, `getstarted-card` (+`-rtl`).
- `assets/icons/source/choice-business.svg`. `choice-person` is the existing `person.svg`, unchanged.
- `docs/design/motion/2026-11-29-signup/`: M1 `private-intro`, M2 `private-review`, M3 `private-saved`, M4 `getstarted-card`, and `screen-push` (with `-rtl` frames). Each has key frames, a reduced-motion still, the spec, and a GIF and MP4.
- `.claude/designs/mut-789/previews/`: light and dark, on canvas and surface, LTR and RTL.
- Corrections (Basel: apply): 51 of the 95 `corrections-baked/` files replace their originals at the same paths. They keep every named part, have no transforms, and use only the three colours. **44 are held** (list: `.claude/designs/mut-789/held-corrections.txt`). Each of them drops named parts that the motion specs animate (`confetti` 19 references, `dots` 20, `bow` 6, plus `lock`, `pin-tag`, `stars`, `mark`), so applying them would break motion. Those 44 need a re-export that keeps the ids, or a decision to drop the motion, before they can replace the originals. In every one, the lost ids were `<g id>` groups that the re-export flattened; nothing was added in their place. The re-export request is ready: [claude-design-prompt-reexport-ids.md](claude-design-prompt-reexport-ids.md) with `claude-design-reexport-44-inputs.zip` (the 44 originals with ids, the baked set for reference, and the five motion folders that animate those groups). **Resolved 2026-11-29:** Claude Design's re-export arrived (`claude-design-reexport-44`). All 44 files now replace their originals. I checked each one against its original: the same id set (69 named groups kept), no `transform`, no text or effects, only the three colours, and the same `viewBox`. Claude Design's own check reports a render match at 4× (0–8 sub-pixels off, at stroke starts). It also fixes the dashed rings in seven `-rtl` files, which the first baked set had moved.

Follow-ups, not changed here:
- **Fixed 2026-11-29:** four of the 51 files applied earlier drew a mirrored dashed `<rect>`: `guide-claude-1-rtl`, `guide-invoice-1-rtl`, `guide-tax-1-rtl`, `help-not-found-rtl`. Baked as a plain rect, the dashes started at the wrong corner and ran the wrong way, about 1% of pixels off at 4×. Each is now a path that starts top-right and runs counter-clockwise, as the mirrored original did. A 4× render matches the pre-correction originals pixel for pixel, and ids, colours and the no-transform rule are unchanged.
- **Fixed 2026-11-29:** `more-needed-rtl` and `receipts-sent-rtl` no longer mirror with `matrix(-1 …)`. The mirror is written into the coordinates: x becomes 160 − x, arc sweeps flip, and each part's `rotate(a cx cy)` becomes `rotate(−a, 160 − cx, cy)`. The dashed slot is a path drawn in the mirrored direction, so its dashes stay put. Ids and colours are unchanged, and a 4× render matches the originals pixel for pixel. Their part rotations stay, as in the LTR files, because the generator supports `rotate` as a part's base pose. The scenes that still rotate are `destructive-confirmation`, `milestone-personal`, `more-needed`, `receipts-sent` and these two.

Checked by reading the files: three colours only (`#F4F2FB`, `#795DBA`, `#E89960`), no `<text>`, no `transform` attributes, named parts for every moving piece, one peach mark per scene.

Decisions made from the hand-over:
- **M4 dismiss:** reuses the existing `card-hide` unchanged (opacity 200 ms linear; scale and height 300 ms spring). The brief's earlier "200 ms" was wrong. The copied spec now says so.
- **Screen push direction:** forward comes from the inline end. In Arabic that is from the left, not the right. The earlier wording in §4 was wrong and is corrected above.
