# motion-private-review — M2 · Check the details

Moment: Private 2 · check details (private-review, 120 × 96)

The three lines (vendor, amount, date) rise into place top to bottom. Plays once.

Direction: has direction — use the `-rtl` frames in Arabic.

Reduced motion: `motion-private-review-still.svg` (the final pose); any movement becomes a 150 ms easeOut fade.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| line-1 | translateY (stagger-rise) | 14 px | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | top to bottom, 50 ms stagger |
| line-1 | opacity | 0.35 | 1 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| line-2 | translateY (stagger-rise) | 14 px | 0 | 50 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | the nuqta moves with line-2 |
| line-2 | opacity | 0.35 | 1 | 50 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| line-3 | translateY (stagger-rise) | 14 px | 0 | 100 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | ends 0.52 s |
| line-3 | opacity | 0.35 | 1 | 100 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |

Tokens (MMotion): spring cubic-bezier(0.32, 0.72, 0, 1); overshoot cubic-bezier(0.34, 1.56, 0.64, 1), the saved check only; nav 420 ms; stagger 50 ms; fade 150 ms easeOut.
