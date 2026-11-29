# motion-private-saved — M3 · Saved

Moment: Private 3 · saved (private-saved, 160)

The only celebration in the flow: the check draws its stroke, then the peach tick settles beside it. Mirror-free: the same file in both directions.

Direction: mirror-free: the same frames in both directions.

Reduced motion: `motion-private-saved-still.svg` (the final pose); any movement becomes a 150 ms easeOut fade.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| check | stroke draws in (dashoffset), clamped at 100% | 0% | 100% | 0 ms | 600 ms | `var(--m-ease-overshoot)` / `Cubic(0.34, 1.56, 0.64, 1)` | the one celebration; the overshoot reads as a quick, confident stroke |
| nuqta (peach tick) | scale | 0 | 1 | 600 ms | 200 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| nuqta (peach tick) | settle (translateY) | −8 px | 0 | 600 ms | 200 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | ends 0.80 s |

Tokens (MMotion): spring cubic-bezier(0.32, 0.72, 0, 1); overshoot cubic-bezier(0.34, 1.56, 0.64, 1), the saved check only; nav 420 ms; stagger 50 ms; fade 150 ms easeOut.
