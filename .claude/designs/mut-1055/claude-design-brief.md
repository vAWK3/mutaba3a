# MUT-1055 Books check — Claude Design brief

For the autopilot to start a Design artifact in the **Mutaba3a Brand v2** design system (Claude Design project 160fbfa7, `Brand v2.dc.html` + `support.js`); icon D4 goes to the shared **"Mutaba3a Icons"** project (MUT-335). Queued from lane app-2 (RULES §8), `kind: "design-brief"`.
Uses: MUT-1058 (illustrations and motion) delivers; MUT-1062 (portal), MUT-1063 (phone) and MUT-1064 (launch) wire them.
Every asset below is alternative-neutral except where marked; the wireframe placeholders carry the same IDs (D1–D5).

Reference zip to attach (the autopilot builds it): this brief; `wireframes.html` (this folder); Flutter `assets/illustrations/source/*.svg` (style: `empty-state.svg`, `ledger-empty.svg`, `milestone-first-scan*.svg`, `client-books-empty.svg`); `assets/illustrations/ANIMATION-SPEC.md` (MUT-350 tiers, part naming); `assets/icons/source/*.svg` + `tool/icon_set.dart` (allowed SVG tags/attrs); `lib/presentation/theme/mutaba3a_theme.dart` (MColors, MColorsDark, MMotion); the MUT-626 export (`.claude/designs/mut-626-export`) as the motion reference.

---

## Prompt to paste

You are designing the visual assets for **Books check** (Arabic «فحص الدفاتر», Hebrew «בדיקת הספרים»; name pending Basel, so never put the name inside the art) in MTB3A (Mutaba3a), using the **Brand v2** design system. MTB3A lets owners of established businesses log expenses the moment they happen and drop receipts in later. Books check looks over a profile's receipts and expenses after a batch of uploads and finds copies, receipts that belong to expenses already typed, expenses still missing a receipt, and small differences (153.00 vs 153.03). The person fixes them from one list, most in one tap.

Feeling: **calm confidence, things settling into place**. Not alarm, not a detective, not an audit, no magnifying glass over money, no red warning marks, no checkmark-in-shield compliance symbol. Think of paper slips finding their matching slot, a stack squaring itself, two identical sheets becoming one.

Hard rules for every asset:
- Brand v2 palette only, via MColors tokens (lavender/primary for the subject, mint for "settled", butter for "possible", never rose except D5 nothing). Both themes: light on `canvas #FCF6ED`, dark on `#221B2D`; deliver a dark variant or prove the light one holds on dark.
- **RTL**: Arabic is the default locale. Any left-to-right movement or reading order (a slip moving toward a slot, a stack direction) needs an `-rtl` mirrored file, following the existing `*-rtl.svg` pairs. No text, numbers or currency symbols inside the art (they would be in one language).
- No money amounts, no totals, no charts.
- Named parts (`id="…"`) for anything that moves, following ANIMATION-SPEC.md conventions (160×160 viewBox for illustrations, the `nuqta` dot motif allowed).
- SVG only, the tag/attribute set the repo's pipelines accept (`svg, path, circle, rect, g`; fill/stroke attributes, no filters, no gradients unless Brand v2 already uses them, no embedded raster, no fonts).

### D1 · Hero illustration (landing section + store screenshot slide)
- For: the landing page feature section (gated public/soon/hidden) and one App Store / Play slide (MUT-1064).
- Where/size: landing 560×420 CSS px (scales to 343 wide on phone browsers); store slide art area 1000×900 inside the 1290×2796 frame. Deliver as one SVG at 560×420 viewBox plus a 1000×900 crop variant.
- Scene: a loose fan of receipt slips (some visibly identical, one pair of an invoice and its receipt clipped together) on one side, and on the other side neat expense rows each with its slip attached; one slip mid-air on its way to its row. Mint accents on the settled side.
- Both themes; `-rtl` version (slips travel right→left in Arabic/Hebrew).
- Feeling: "the month, put straight". Grand tier is not needed (static).

### D2 · Empty state "Nothing to fix"
- Where: portal Books check page (220×165 CSS px, centred above «لا شيء للتصحيح»), phone screen (200×150 pt), iPad detail pane.
- Scene: a small squared stack of slips, each with its tab aligned, the `nuqta` resting on top. Quiet.
- viewBox 160×120 (or 160×160 if the set requires; keep the 4:3 crop safe). Both themes. No RTL variant needed unless the stack has a direction.
- Motion: **minimal tier** "drop in" exactly as ANIMATION-SPEC §1 (≤900 ms one-shot), parts `stack`, `nuqta`.

### D3 · First run
- Where: the page before any check has run (portal 220×165, phone 200×150), above «افحص الدفاتر» and the «افحص الآن» button.
- Scene: an unsorted, slightly fanned pile of slips beside an empty row of slots, waiting. Inviting, not messy.
- viewBox 160×120. Both themes; `-rtl` (slots on the leading side for Arabic).
- Static; plays D5's first beat if the check is started from here (see D5).

### D4 · Entry-point icon (M-icon set)
- For: the portal nav item, the phone strip on Receipts, the batch banner, and Home's Needs-you part.
- Concept: two slips overlapping with a small check tick where they meet ("matched"). Must not read as "copy" (the existing `copy.svg`) or "approve" (`check.svg`); compare against both in the set.
- Format: one multi-part SVG in `assets/icons/source/books-check.svg`, 24×24 viewBox, same stroke width, caps and joins as the existing 61 icons; parts `slip-back`, `slip-front`, `tick` (so MUT-337's runtime can animate the tick later). Mark whether it mirrors in RTL (recommended: mirrors, since the overlap has a direction). It will be run through `dart run tool/generate_icons.dart` and mini-crm's `npm run icons:generate`; stay inside `tool/icon_set.dart`'s allowed tags and attributes.
- Sizes it must survive: 16, 20, 24, 28 px; light and dark.

### D5 · Motion: "check running, then findings settle into groups"
- For: the running state of the Books check page/screen (portal 220×165, phone 200×150) and the moment results arrive (≤3 s server run, often under 1 s).
- Tier (MUT-350): **minimal+**. It can fire after every batch, so: an idle loop while running (no faster than one cycle per 1.2 s, no slow 0.2 Hz oscillation), and one **settle** beat ≤ 700 ms when results arrive, one-shot. No confetti, no sparkles, no sound.
- Beats: (1) running: 3–4 slips gently shuffle/scan past a slot line, the `nuqta` stepping along; (2) settle: slips drop into up to five short stacks of different heights (the groups: copies, matches, unfiled, no receipt, details) and the mint stack (exact) squares last. If the result is empty, the settle beat ends in D2's pose instead.
- Reduced motion: a single still (the settled pose, and D2 for empty) with a 200 ms cross-fade, matching `MMotion.reduceMotionFade`. Deliver the still as its own SVG.
- RTL: slips travel toward the leading edge; deliver mirrored timings or an `-rtl` source.
- **No Lottie runtime exists.** Deliver: the SVG source with named parts (`slip-1…4`, `slot-line`, `stack-copy`, `stack-match`, `stack-unfiled`, `stack-noreceipt`, `stack-detail`, `nuqta`), plus a written motion spec in the ANIMATION-SPEC.md table format (per part: property, from → to, start ms, duration ms, easing token `spring`/`overshoot`/`linear`, pivot). Flutter implements it with `AnimationController`s and the web with CSS keyframes from the same table. Add a section "9. books-check-run (tier: minimal+, MUT-1055)" to ANIMATION-SPEC.md and a row in its tier table.

### Delivery
- Illustrations D1–D3, D5 (and stills): `assets/illustrations/source/books-check-hero.svg`, `books-check-empty.svg`, `books-check-first.svg`, `books-check-run.svg`, `books-check-run-still.svg`, each with `-rtl` and dark variants where the asset needs them; mirrored byte-identical into mini-crm's illustration folder.
- Icon D4: `assets/icons/source/books-check.svg` (Flutter canonical), mirrored to mini-crm.
- Motion: the ANIMATION-SPEC.md section above.
- A one-page board showing each asset on canvas light/dark, LTR/RTL, and D5 frame by frame, for Basel's sign-off.
