# Claude Design brief: MTB3A client statement (MUT-665, 2026-11-29)

Paste everything below the line into Claude Design, in the **Mutaba3a Brand v2** project, and attach the zip `mtb3a-client-statement-2026-11-29.zip` (in this folder).

---

You are designing the **small art and motion** for one MTB3A (متابعة) feature: printing, saving or sending a client's statement. The approved layouts are in the zip (`wireframes/index.html`, open it in a browser; the flows are "Print / send", the two PDFs and "Live page"). Do not redesign the layouts or the PDFs. This is a working tool, not a celebration: most of what's needed already exists, so the list below is short on purpose.

**Who sees this:** freelancers and small businesses in Palestine and Israel, and their accountants. Arabic first, right to left; English second. The statement itself can also be in Hebrew.

**The feeling we want:** calm and exact. A statement is a serious paper the person hands to a client or an accountant. Motion says "working" and "done", nothing more.

## Ground rules

- **Brand v2 only.** Same illustration language as the existing scenes in `reference/illustrations/` (link-ready, link-closed, ledger-empty, share-ended): rounded 3 px strokes, simple geometric objects, the nuqta (the peach dot) only where it means something, no faces, no mascots.
- **Three colours, hard rule.** Art may use only the three Brand v2 roles: field background, primary ink, peach-strong (`reference/mutaba3a-theme.css`). Our generator turns them into `--m-field-bg`, `--m-primary` and `--m-peach-strong`. Any other colour fails the build.
- **No words or real numbers inside the art.** Grey bars for text. The app writes the copy, and the copy is minimal (a status, a number, an action).
- **Right to left.** Anything with direction needs an RTL version (`-rtl`), or must be direction-neutral. Say which.
- **Motion.** We have no Lottie runtime. For each motion deliver: start, key poses and end frames as SVG; a spec table like `reference/motion/undo-toast/motion-undo-toast-spec.md` (part, property, from, to, start, duration, easing for CSS and Flutter); an MP4 or GIF reference loop; and a **reduced-motion still** (the final pose). Use the existing tokens: `MMotion.press` 120 ms, `toggle` 350 ms, `nav` 420 ms, `loaderDelay` 400 ms, `loaderSlowAfter` 3 s; easing `--m-ease-spring`, no overshoot here.
- **Do not look like the brand loader** (`reference/brand/loader/`). A wait in this feature is its own small thing.
- **Nothing goes inside the PDFs.** The statement PDF carries no art; its only marks are the business's own logo and the small MTB3A footer mark, which already exist.

## The moments

### 1. Layout glyphs: "For the client" and "For the accountant"

- *Where:* the two layout choices at the top of the portal's Print / Save PDF dialog and the phone's Send statement sheet (wireframe flow "Print / send", steps 2 and 3). Today they are grey placeholder thumbnails.
- *What they must say at a glance:* the client one is an A4 portrait letter (a letterhead block, a short table, a framed total box at the bottom); the accountant one is an A4 landscape ledger (a wide table of many columns, a small square in the corner for the QR, a signature line).
- *Deliver:* two glyphs, portrait 56 × 76 and landscape 76 × 56, plus a selected state (the picked card turns lavender in the UI; the glyph may gain the primary ink where it is grey). LTR and RTL versions (the letterhead block and the QR square sit on the start side). Static, no motion.

### 2. Making the statement (the wait)

- *Where:* after "Make PDF" (phone) or "Open PDF" (portal). Wireframe flow "Print / send", step 4. On the phone the sheet shows a faded page preview above the status line; on the portal the status line sits in the dialog.
- *Timing we already promise:* nothing changes for the first 400 ms; then the wait appears; after 3 s a "still making it" line is added under it. A long statement can take several seconds.
- *Deliver:* (a) a **page-filling loop** for the phone's faded preview (110 × 150): table rows draw in top to bottom and the page settles, ≤ 2 s loop, direction-aware (rows draw from the start side). (b) A spec for the portal's thin progress bar (indeterminate fill, the same family as `reference/motion/usage-meter/`). (c) The end pose when the file is ready (the page complete), held for one frame before the system share sheet (phone) or the new tab (portal) takes over. Reduced motion: a static page and a static bar.

### 3. The live link: on, copied, turned off

- *Where:* the "Live statement link" section in the same dialog and sheet (wireframe steps 7 to 10).
- *Deliver specs only, no art:* the "On" chip fading in when a link is created (200 ms), and the "Link copied" toast (2 s). For "Turn off the link" → the 6 s toast with Undo, **reuse** `reference/motion/undo-toast/` as is; tell us only if anything needs to change for this use.

### 4. The live page when a link is off (reuse)

- *Where:* the public statement page when the link was turned off or never existed (wireframe flow "Live page", step 3). A calm page with the business name only.
- *Deliver:* nothing new if `reference/illustrations/link-closed.svg` reads right here at 160 × 160. If it doesn't (for example it reads as "account closed" rather than "link no longer active"), propose a variant in the same family.

## What to send back

- `illustrations/statement-layout-client.svg`, `-rtl.svg`, `-selected.svg`, `-selected-rtl.svg`, and the same four for `statement-layout-accountant`.
- `motion/statement-making/`: key frames (`-01-start`, `-02-…`, `-end`, each with `-rtl`), `motion-statement-making-spec.md`, a reference MP4 or GIF, and `-still.svg` (+ `-still-rtl.svg`).
- `motion/statement-link/motion-statement-link-spec.md` (chip and copied toast).
- A one-line note on moment 4: reuse `link-closed`, or the variant.

File names in lower-case kebab-case, as in `reference/illustrations/`.
