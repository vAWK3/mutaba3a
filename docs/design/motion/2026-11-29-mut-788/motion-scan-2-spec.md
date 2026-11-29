# MUT-788 · S2 fields fill (`signup-scan-2`, `signup-scan-2-rtl`)

Easing for every row: `--ease-spring`, `cubic-bezier(.32, .72, 0, 1)` (Flutter: `MMotion.spring`). Plays once on mount and holds the final pose. No `--ease-overshoot`.
Reduced motion (`prefers-reduced-motion`, Flutter `MediaQuery.disableAnimations`): render `motion-scan-2-still.svg` (or `-rtl`); a 150 ms opacity fade is allowed.
Times in ms from the moment's start. Coordinates in the 160 × 160 viewBox. Parts are the `id`s in the source SVG; animate only those.

Total 900 ms. The `-rtl` file is its own drawing: receipt on the right, arrow and rows on the left. Load it by locale, never by `scaleX(-1)`.

| Part | Property | From | To | Start | Duration | Origin |
|---|---|---|---|---|---|---|
| `row-merchant` | translate (y), opacity | 8, 0 | 0, 1 | 0 | 320 | — |
| `row-date` | translate (y), opacity | 8, 0 | 0, 1 | 140 | 320 | — |
| `row-amount` | translate (y), opacity | 8, 0 | 0, 1 | 280 | 320 | — |
| `arrow` | clip (wipe from the reading start) | LTR `inset(0 100% 0 0)` · RTL `inset(0 0 0 100%)` | `inset(0)` | 600 | 300 | — |

`receipt` is static. The arrow is dotted, so it is revealed with a clip rather than a dash offset (a dashoffset draw would fight the `1 7` dash pattern). Flutter: `ClipRect` with `widthFactor` 0 → 1 and `alignment` `AlignmentDirectional.centerStart`.

Frames: `-01-start`, `-02-420ms`, `-03-750ms`, `-still`, each with an `-rtl` twin.
