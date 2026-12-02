# Claude Design brief: MTB3A partner program (epic MUT-579)

Route: lane account (RULES §8), brief-file route. Paste everything below the line into Claude Design, in the **Mutaba3a Brand v2** project (160fbfa7; `Brand v2.dc.html` + `support.js`). Attach as references: `src/components/illustrations/generated/ClientBooksEmptyScene.tsx`, `AccountantEmptyScene.tsx`, `EmptyStateScene.tsx`, their sources in `assets/illustrations/source/`, and `mut-579-wireframes.html` (this folder; open the Empty state).

Basel picked alternative A (2026-12-02). One asset is needed: the Partner empty state. The /join hero was for alternative B and is dropped.

---

You are designing illustrations for the **partner area of MTB3A (متابعة)**, in the Brand v2 project you already have. Accountants who recommend MTB3A to their business clients get a personal link and a QR code. In their portal they see how many clients joined through it. They are professionals at work. The tone is **formal, calm and trustworthy**: no confetti, no mascots, no money, no coins, no gifts, no handshake clichés, no trophies. Nothing may suggest a reward, earnings or a sales target.

## Ground rules for every asset

- **Brand v2 only.** Same family as the existing empty-state scenes (`ClientBooksEmptyScene`: a shelf of books with one dashed slot and the peach *nuqta* dot; `AccountantEmptyScene`). The same 3 px rounded stroke on a 160 px grid, the same palette primitives, no new colours.
- **Paint with our tokens.** Every fill and stroke must be one of: `var(--m-primary)`, `var(--m-field-bg)`, `var(--m-surface)`, `var(--m-lavender)`, `var(--m-mint)`, `var(--m-peach-strong)`, `var(--m-line)`, `none`. That way a single SVG serves light and dark: our generator (`npm run illustrations:generate`) turns `assets/illustrations/source/<name>.svg` into a React scene, and the theme switches the colours. Still deliver a light and a dark preview PNG so we can check both.
- **Right to left.** Arabic opens first and Hebrew is RTL too. Anything with direction (an arrow, a path from one thing to another, a line of "text") needs an `-rtl` variant, or must be direction-neutral. Say which.
- **No words or real codes in the artwork.** No letters, no URLs, no scannable QR. A QR may appear only as an abstract 3-finder-square motif that no phone can scan.
- **Decorative.** The page labels it (`aria-hidden`), so contrast matters for shapes only.
- **No motion** in this brief. If a still suggests movement, keep it still.
- **Groups.** Name groups with `data-part` (as in the existing sources) so the code can fade parts on reduced motion if ever needed.

## The asset: Partner empty state

- **Where:** the Partner tab of Client books on the portal, right after the accountant accepts the partner terms, before anyone joins through his link. Under the illustration is one line: "No one has joined through your link yet" / «لم ينضم أحد عبر رابطك بعد». The link and QR buttons sit above it on the page.
- **Sizes:** a 160 × 160 viewBox, shown at 160 px on desktop and at 120 px on 375 px wide screens. It must still read at 120 px.
- **The idea:** a calm, waiting composition about *a path that is ready but not yet walked*. For example: a small open door or doorway (the link) with a dashed path leading toward a row of two or three abstract building or shop silhouettes (businesses), the nearest one still dashed (not yet joined). Or: the existing shelf-of-books language with a dashed book slot and a small link-chain or QR-finder motif on the shelf edge. Pick the one that sits best next to `ClientBooksEmptyScene`: the Partner tab sits beside the Clients tab, and the two scenes must look like one set.
- **Feeling:** ready, open, patient. Not empty-sad, not salesy.
- **Direction:** a path or door has direction, so deliver `partner-empty.svg` and `partner-empty-rtl.svg` (the path flows right to left in RTL).
- **Deliver:**
  - `assets/illustrations/source/partner-empty.svg` and `partner-empty-rtl.svg`, using the tokens above;
  - preview PNGs (light, dark) at @1x, @2x and @3x of 160 px.

## Not needed from you

- **QR codes:** generated in code from the real link.
- **Store badges:** the official Apple and Google badges.
- **Icons** for copy, share and download: the existing M-icon family. If any is missing, the builder lists it and we brief it separately.
