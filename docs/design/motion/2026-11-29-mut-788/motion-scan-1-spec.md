# MUT-788 · S1 viewfinder and receipt (`signup-scan-1`)

Easing for every row: `--ease-spring`, `cubic-bezier(.32, .72, 0, 1)` (Flutter: `MMotion.spring`). Plays once on mount and holds the final pose. No `--ease-overshoot`.
Reduced motion (`prefers-reduced-motion`, Flutter `MediaQuery.disableAnimations`): render `motion-scan-1-still.svg`; a 150 ms opacity fade of the whole scene is allowed.
Times in ms from the moment's start. Coordinates in the 160 × 160 viewBox. Parts are the `id`s in the source SVG; animate only those.

Total 600 ms. Neutral: one drawing for both directions.

| Part | Property | From | To | Start | Duration | Origin |
|---|---|---|---|---|---|---|
| `brackets` | stroke-dashoffset (dasharray 112 = total bracket length, four 28-unit arms; was pathLength 1) | 112 | 0 | 0 | 300 | — |
| `receipt` | translate (y) | −12 | 0 | 120 | 480 | — |
| `receipt` | opacity | 0 | 1 | 120 | 480 | — |

`receipt` moves on one curve only, so `translate` and `opacity` share one keyframe set.

Frames: `motion-scan-1-01-start.svg` (0), `motion-scan-1-02-240ms.svg`, `motion-scan-1-still.svg` (600+).
