# motion-statement-making — Making the statement (the wait)

Moment: 2 · After "Make PDF" (phone) or "Open PDF" (portal). Wireframe flow "Print / send", step 4. MUT-665.

The page fills itself: table rows draw in from the inline-start side, top to bottom, the framed total box settles in, and the rows fade back for the next pass. One pass is 1800 ms (≤ 2 s). No bloom, no petals, no rotation: it must never read as the brand loader. When the file is ready the page snaps to its end pose (the nuqta lands in the total box), held one frame, then the system share sheet (phone) or the new tab (portal) takes over.

Direction: has direction — use the `-rtl` frames in Arabic and Hebrew UI. Each row line is drawn as a path from its start-side point, so a dash reveal (or a width grow anchored at inline-start) runs the right way in both.

Reduced motion: show `motion-statement-making-still.svg` (the end pose) with no movement; a 150 ms fade-in is allowed. The portal bar is static (see below).

Art: 110 × 150, the three Brand v2 roles only (`--m-field-bg`, `--m-primary`, `--m-peach-strong`), 3 px round strokes. Each part has an `id` matching the table.

## When it shows (timing we already promise)

| Time after the tap | Phone sheet | Portal dialog |
|---|---|---|
| 0–400 ms (`MMotion.loaderDelay`) | nothing changes; the button is busy | nothing changes; the button is busy |
| 400 ms | the faded preview starts the page-filling loop; status line fades in (150 ms, linear) | status line + thin bar fade in (150 ms, linear); bar starts |
| 3 s (`MMotion.loaderSlowAfter`) | "still making it" line added under the status: opacity 0 → 1 and height 0 → auto, 350 ms `--m-ease-spring` | same |
| file ready | snap to end pose, hold 1 frame, hand over | stop the bar at full width, hold 1 frame, open the tab |

If the file is ready before 400 ms, nothing animates at all: no loop, no end pose.

## (a) Page-filling loop — phone faded preview, 110 × 150, loops every 1800 ms

Static throughout: `page`, `letterhead-logo`, `letterhead-name`, `letterhead-line` (the letterhead is there from the start; only the statement's body fills).

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| row-1-text | stroke draw from inline-start (dashoffset len → 0) | 0 % | 100 % | 100 ms | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `MMotion.toggle` |
| row-1-amount | stroke draw from inline-start | 0 % | 100 % | 160 ms | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | +60 ms after its row's text |
| row-2 … row-5 (text, amount) | same as row 1 | 0 % | 100 % | 220 / 340 / 460 / 580 ms (amount +60) | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | 120 ms stagger, top to bottom |
| total-box + total-figure | opacity | 0 | 1 | 760 ms | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| total-box + total-figure | translateY (settle) | 4 px | 0 | 760 ms | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | the page "settles"; no overshoot |
| (hold) | — | — | — | 1110 ms | 340 ms | — | the full page rests |
| all rows + total | opacity (clear for next pass) | 1 | 0 | 1450 ms | 250 ms | `linear` / `Curves.linear` | then 100 ms empty, loop restarts at 1800 ms |

## (c) End pose — file ready

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| all rows + total-box | jump to complete | current | `-end` frame | on ready | 0 ms | — | no tween: the file is ready, don't make the person wait for art |
| nuqta | appears in the total box (total-figure shortens to make room) | hidden | shown | on ready | 0 ms | — | the one peach mark: "done" |
| whole frame | hold | — | — | on ready | 1 frame | — | then the share sheet / new tab takes over |

## (b) Portal thin progress bar — indeterminate (usage-meter family)

Track 160 × 5, radius 3, `--border` (`--m-line`); segment 40 % of the track, `--accent` (`--m-primary`), radius 3. Same track/fill pairing as `motion-usage-meter`; only the fill moves.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| bar (track + segment) | opacity | 0 | 1 | 400 ms | 150 ms | `linear` / `Curves.linear` | with the status line |
| segment | inset-inline-start | −40 % | 100 % | 400 ms | 1400 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | travels from inline-start (mirrors in RTL), then 200 ms empty track; loops every 1600 ms |
| segment | width (on ready) | 40 % | 100 % (from inline-start) | on ready | 120 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `MMotion.press`; hold 1 frame, open the tab |

Reduced motion: the segment rests at inline-start, 40 % wide, no travel; on ready it jumps to 100 %.

Accessibility: the status line is `role="status"` (it carries the words; the art and the bar are `aria-hidden`). The bar is not a `progressbar` with a value: we don't know one.

Files: `-01-start`, `-02-rows`, `-03-total`, `-end` (+ `-rtl` each); `-still` (+ `-still-rtl`) = the end pose; `motion-statement-making-reference.mp4` / `.gif` (two passes, LTR and RTL side by side, with the portal bar under each, drawn at 2×).

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1). No `--m-ease-overshoot` here.
