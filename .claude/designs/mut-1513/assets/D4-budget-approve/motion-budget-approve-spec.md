# motion-budget-approve — Budget draft approved · Undo

Moment: MUT-1513 · D4 (wired by MUT-1519). Fires about once a year per profile, only for an owner.

The commit that makes a budget live. Starts when the save has **succeeded** (the Approve button shows the existing busy spinner while saving; nothing else moves before success, and nothing moves if the save fails: the error banner appears and the header stays). The Draft chip turns into the existing `success` icon in place (parts `circle` and `check` draw), holds, then fades; the Approve button leaves and Export settles into its place; the existing Undo toast enters (its own spec, `motion/2026-11-27/undo-toast/`: reused, not redesigned). Header done at **550 ms**, toast at **580 ms**: inside the 600 ms budget. Once approved the header shows nothing but the title, the year and Export, which is why the change has to be seen as it happens.

Tone: restrained (a business act, not a milestone). No overshoot, no sparks, no confetti, nothing loops. **The month table, the tabs and every other part of the page do not move**: the header keeps its block-size for the whole sequence.

Direction: has direction (chip and button sit on the inline end side of the title; the slot collapses toward the inline end). Everything is laid out with logical properties, so one CSS block serves both; the `-rtl` frames show the Arabic result. Frames are drawn, never mirrored with `scaleX`.

Reduced motion: a **150 ms cross-fade** from the Draft header to `motion-budget-approve-still.svg` (the final pose); no drawing, no collapse. The toast keeps its own reduced form.

## Approve (t = 0 when the save succeeds)

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| Draft chip label «مسودة» | opacity | 1 | 0 | 0 ms | 120 ms | `linear` / `Curves.linear` | |
| Draft chip fill (butter) | opacity | 1 | 0 | 0 ms | 120 ms | `linear` / `Curves.linear` | the chip's box stays, so nothing around it shifts |
| `success` icon, part `circle` | stroke-dashoffset (path length 56.55) | 56.55 | 0 | 40 ms | 200 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | drawn in the chip's centre, 28 px, `--m-mint-ink` |
| `success` icon, part `check` | stroke-dashoffset (path length 12.05) | 12.05 | 0 | 140 ms | 160 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | |
| `success` icon (hold) | none | | | 300 ms | 100 ms | | at rest, fully drawn |
| `success` icon group | opacity | 1 | 0 | 400 ms | 150 ms | `linear` / `Curves.linear` | gone at 550 ms; the chip slot stays empty |
| Approve button | opacity | 1 | 0 | 120 ms | 180 ms | `linear` / `Curves.linear` | busy spinner is already gone |
| Approve slot (button + 16 px gap) | inline-size | measured (128 px) | 0 | 160 ms | 300 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `overflow: hidden`; **Export follows by layout** and ends in the button's place at 460 ms |
| Undo toast | translateY / opacity | 14 px / 0 | 0 / 1 | 160 ms | 420 / 240 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | its own spec; +160 ms offset, ends 580 ms |
| Month table, tabs, KPI | none | | | | | | **stay still** |

Frames: `01-start` (0 ms) · `02-chip-becomes-check` (70) · `03-check-holds-button-leaves` (240) · `04-export-settles` (420) · `05-end` (600). Each has a `-rtl` file. Still: `motion-budget-approve-still.svg` (+ `-rtl`).

## Undo (t = 0 when Undo is pressed; reverse, ≤ 300 ms)

Undo restores the Draft header where it was. The check is **not** replayed backwards: the chip simply returns.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| Undo toast | opacity | 1 | 0 | 0 ms | 150 ms | `linear` / `Curves.linear` | its own spec's dismiss |
| Draft chip (fill + label) | opacity | 0 | 1 | 0 ms | 150 ms | `linear` / `Curves.linear` | back at its place, as in `01-start` |
| Approve slot | inline-size | 0 | 128 px | 0 ms | 240 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | Export is pushed back by layout |
| Approve button | opacity | 0 | 1 | 60 ms | 180 ms | `linear` / `Curves.linear` | done at 240 ms |

Frames: `motion-budget-approve-undo-02-chip-returns` (120 ms) and `-undo-03-restored` (300 ms; `-rtl` each). Reduced motion: 150 ms cross-fade back to the Draft header.

## CSS (reference; logical properties only)

```css
.ba-hdr { block-size: 72px; }                     /* never changes */
.ba-ring  { stroke-dasharray: 56.55; stroke-dashoffset: 56.55; }
.ba-check { stroke-dasharray: 12.05; stroke-dashoffset: 12.05; }
[data-state="approving"] .ba-chip-fill, [data-state="approving"] .ba-chip-label { animation: ba-out 120ms linear both; }
[data-state="approving"] .ba-ok    { animation: ba-ok 550ms linear both; }                 /* 0 -> 1 at 40 ms, hold, out 400-550 */
[data-state="approving"] .ba-ring  { animation: ba-draw 200ms var(--m-ease-spring) 40ms both; }
[data-state="approving"] .ba-check { animation: ba-draw 160ms var(--m-ease-spring) 140ms both; }
[data-state="approving"] .ba-slot  { animation: ba-collapse 300ms var(--m-ease-spring) 160ms both; }
[data-state="approving"] .ba-approve { animation: ba-out 180ms linear 120ms both; }
[data-state="approved"]  .ba-chip, [data-state="approved"] .ba-slot { display: none; }
[data-state="undoing"] .ba-chip-fill, [data-state="undoing"] .ba-chip-label { animation: ba-in 150ms linear both; }
[data-state="undoing"] .ba-slot    { animation: ba-expand 240ms var(--m-ease-spring) both; }
[data-state="undoing"] .ba-approve { animation: ba-in 180ms linear 60ms both; }
@keyframes ba-out { to { opacity: 0; } }
@keyframes ba-in { from { opacity: 0; } }
@keyframes ba-ok { 0% { opacity: 0 } 7.3% { opacity: 1 } 72.7% { opacity: 1 } 100% { opacity: 0 } }
@keyframes ba-draw { to { stroke-dashoffset: 0; } }
@keyframes ba-collapse { to { inline-size: 0; margin-inline-start: 0; } }
@keyframes ba-expand { from { inline-size: 0; margin-inline-start: 0; } }
@media (prefers-reduced-motion: reduce) { .ba-hdr * { animation: none !important; } .ba-hdr { animation: ba-in 150ms linear; } }
```

## Flutter (phone later, MUT-2296)

One `AnimationController` of 600 ms (Undo: 300 ms); every row below is an `Interval(start/total, end/total, curve: Cubic(0.32, 0.72, 0, 1))` (or `Curves.linear` where the table says linear).

| Part | Flutter |
|---|---|
| chip label / fill | `FadeTransition`, `Interval(0.0, 0.2, curve: Curves.linear)` reversed |
| `success` circle / check | `CustomPainter` over the icon's two parts, `PathMetric.extractPath(0, length * t)`; circle `Interval(0.067, 0.4)`, check `Interval(0.233, 0.5)` |
| icon group fade | `FadeTransition`, `Interval(0.667, 0.917, curve: Curves.linear)` reversed |
| Approve button | `FadeTransition`, `Interval(0.2, 0.5, curve: Curves.linear)` reversed |
| Approve slot | `SizeTransition(axis: Axis.horizontal, axisAlignment: 1)` (toward the end edge, honours `Directionality`), `Interval(0.267, 0.767)`, `sizeFactor` 1 -> 0 |
| haptics / sound | none (decided by the phone epic) |

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1) only. `--m-ease-overshoot` is not used: an approval is not a celebration.
