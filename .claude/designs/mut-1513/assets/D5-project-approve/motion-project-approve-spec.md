# motion-project-approve — Study approved · project budget

Moment: MUT-1513 · D5 (wired by MUT-2294). Rare: once per won project. Same vocabulary and timing feel as `motion-budget-approve` (spring only, no overshoot, linear fades), so the two approvals read as one family.

A project budget starts as a **Study** («دراسة»): a bid being tested before the customer agrees; the switch «مع هذا المشروع» shows the profile's cash curve with (dashed) and without (grey) the project. Approving happens in a drawer (accepted quote, signed agreement, upload a signed file, approve manually). **The sequence starts when the drawer has closed** and the page has to show that the preview has become the plan. Done at **780 ms** (≤ 800).

Page: Budget › Projects › one project budget: KPI row (contract value, costs, profit, most cash needed), the cash chart with floor line and today line, phases as dated bars, the hours × rate table. The banner slot keeps its height in both states (it holds the Study chip before, the Approved banner after), so **nothing below it moves**. The KPI row, floor line, today line, phases and the Planned figures do not move or change: the preview was already the plan.

Direction: has direction. The chart's time axis runs in the reading direction, so the RTL chart is **drawn mirrored** (`-rtl` frames: today on the right, the future to its left) and the plan curve travels from today **right to left in Arabic**. The plan curve path is authored in time order starting at today, so one reveal serves both drawings; never flip it with CSS.

Reduced motion: a **150 ms cross-fade** to `motion-project-approve-still.svg`; no drawing.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| «دراسة» chip | opacity | 1 | 0 | 0 ms | 140 ms | `linear` / `Curves.linear` | gives way in the banner slot |
| Approved banner (icon of the approval way: `quote`, `signature`, `upload` or `check`, then «عرض سعر 0142 مقبول · 2 نيسان») | opacity | 0 | 1 | 60 ms | 200 ms | `linear` / `Curves.linear` | mint banner, existing banner style |
| Approved banner | translateY | 8 px | 0 | 60 ms | 400 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | |
| «Without» curve (grey) | opacity | 1 | 0 | 80 ms | 240 ms | `linear` / `Curves.linear` | gone by 320 ms |
| «With this project» curve (dashed, preview) | opacity | 1 | 0 | 200 ms | 480 ms | `linear` / `Curves.linear` | sits under the solid curve while it is covered |
| Plan curve (solid, `pathLength="1"`) | stroke-dashoffset | 1 | 0 | 200 ms | 480 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | starts at the today dot and runs forward: right -> left in Arabic, left -> right in English; ends 680 ms |
| History curve, today dot, today line, floor line | none | | | | | | stay still |
| «الفعلي» (Actual) column: header + cells on the money rows | opacity | 0 | 1 | 480 ms | 300 ms | `linear` / `Curves.linear` | ends 780 ms; the column's space is reserved, nothing reflows |
| KPI row, phases, Planned column | none | | | | | | stay still |

Frames: `01-start` (0 ms) · `02-banner-in` (140) · `03-curve-travels` (340) · `04-actual-in` (600) · `05-end` (800), each with a `-rtl` file. Still: `motion-project-approve-still.svg` (+ `-rtl`).

Open for the MUT-2294 builder (not decided here): whether the «مع هذا المشروع» switch stays after approval. This spec leaves it untouched.

## CSS (reference)

```css
.pa-chip, .pa-without { animation-fill-mode: both; }
[data-state="approving"] .pa-chip     { animation: pa-out 140ms linear both; }
[data-state="approving"] .pa-banner   { animation: pa-in 200ms linear 60ms both, pa-rise 400ms var(--m-ease-spring) 60ms both; }
[data-state="approving"] .pa-without  { animation: pa-out 240ms linear 80ms both; }
[data-state="approving"] .pa-preview  { animation: pa-out 480ms linear 200ms both; }
[data-state="approving"] .pa-plan     { animation: pa-draw 480ms var(--m-ease-spring) 200ms both; }   /* stroke-dasharray: 1; pathLength=1 */
[data-state="approving"] .pa-actual   { animation: pa-in 300ms linear 480ms both; }
@keyframes pa-out  { to { opacity: 0; } }
@keyframes pa-in   { from { opacity: 0; } }
@keyframes pa-rise { from { transform: translateY(8px); } }
@keyframes pa-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: reduce) { .pa-page * { animation: none !important; } .pa-page { animation: pa-in 150ms linear; } }
```

## Flutter

One `AnimationController` of 800 ms; each row is `Interval(start/800, end/800, curve: Cubic(0.32, 0.72, 0, 1))` (`Curves.linear` for fades).

| Part | Flutter |
|---|---|
| chip / banner / without / preview / Actual | `FadeTransition` with the intervals above (`Interval(0.075, 0.25)` banner, `Interval(0.1, 0.4)` without, `Interval(0.25, 0.85)` preview, `Interval(0.6, 0.975)` Actual) |
| banner rise | `SlideTransition`, `Offset(0, 8 / bannerHeight)` -> zero, `Interval(0.075, 0.575, curve: Cubic(0.32, 0.72, 0, 1))` |
| plan curve | `CustomPainter`: `PathMetric.extractPath(0, length * t)` on the path built from today forward, `Interval(0.25, 0.85, curve: Cubic(0.32, 0.72, 0, 1))`; in an RTL `Directionality` the chart's x mapping is reversed, the path is not |
| haptics / sound | none (decided by the phone epic) |

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1) only. `--m-ease-overshoot` is not used: an approval is not a celebration.
