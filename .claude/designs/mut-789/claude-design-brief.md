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
| `private-saved` | Private 3 (saved) | 160 × 160 | A check mark on a receipt | no (a check is symmetrical) | **reuse candidate:** `milestone-first-scan.svg` already does "first scan". Use it if it fits; then no new art. | M3: check draws once |
| `getstarted-card` | Business 5 (Home card) | 120 × 96 | A checklist with three open boxes | yes (the checklist text side) | new, in progress. The done state is the existing `getstarted-done.svg`, reused as is. | M4: card rise; step fill (existing spec) |
| `choice-business` | Choice (business option) | 26 px glyph in a 48 px tile | A storefront (roof, door, window) | no | new **icon**, not a scene. Line icon, `currentColor`, 24 px grid, 1.8 stroke. | none |
| `choice-person` | Choice (private option) | 26 px glyph in a 48 px tile | A person bust | no | **exists:** `assets/icons/source/person.svg`. Use it, unchanged. | none |

Not needed (lists and forms carry no art): business name, currency, country, the Home skeleton lines.

Open for Claude Design: `private-intro` and the onboarding scene (`onboarding.svg`) are close. If the welcome already uses the onboarding scene, a new drawing of the same idea is worth it only if it reads as "scan a receipt".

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
| **M4** `getstarted-card` | Card rises 14 px with opacity from 0.35; each box fills when its step is done (existing `step-done` spec); the card hides when dismissed (existing `card-hide`, 200 ms) | rise 420 ms `spring`; fill and hide per the existing specs | no | Final frame; hide is a 150 ms fade |
| **Screen push** (all) | Forward and back slide along the start side (right in Arabic) | 420 ms `spring` | — | 150 ms fade |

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

1. Does the choice come before the one-time welcome (MUT-407), or replace it? Where does the Starter step (MUT-731) appear after the choice? This decides whether `private-intro` repeats the welcome's art.
2. Can the answer be changed later? The wireframes don't draw that path. If yes, it needs its own frame and maybe a scene.
3. Does the Get started card hide itself when all three steps are done? The brief assumes the existing `card-hide` spec.
4. Reuse `milestone-first-scan` for "saved" (no new art), or draw `private-saved`?
5. Copy: the Arabic in the wireframes is a first draft and needs a Levantine-register review before the i18n keys land.
