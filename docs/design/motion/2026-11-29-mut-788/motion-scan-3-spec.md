# MUT-788 · S3 bars rise (`signup-scan-3`, `signup-scan-3-rtl`)

Easing for every row: `--ease-spring`, `cubic-bezier(.32, .72, 0, 1)` (Flutter: `MMotion.spring`). Plays once on mount and holds the final pose. No `--ease-overshoot`.
Reduced motion (`prefers-reduced-motion`, Flutter `MediaQuery.disableAnimations`): render `motion-scan-3-still.svg` (or `-rtl`); a 150 ms opacity fade is allowed.
Times in ms from the moment's start. Coordinates in the 160 × 160 viewBox. Parts are the `id`s in the source SVG; animate only those.

Total 800 ms. `bar-1` is the shortest, `bar-3` the tallest, in reading order. In `-rtl` the order is reversed on the page (`bar-1` on the right); the ids and timings are the same. `baseline` is static.

| Part | Property | From | To | Start | Duration | Origin |
|---|---|---|---|---|---|---|
| `bar-1` | scale (y) | 0 | 1 | 0 | 520 | own bottom-centre (`transform-box: fill-box`) |
| `bar-2` | scale (y) | 0 | 1 | 90 | 520 | own bottom-centre |
| `bar-3` | scale (y) | 0 | 1 | 180 | 520 | own bottom-centre |
| `nuqta` | opacity | 0 | 1 | 700 | 100 | — |

Frames: `-01-start`, `-02-400ms`, `-still`, each with an `-rtl` twin.
