# motion-getstarted-card — M4 · Get started card

Moment: Business 5 · Home (getstarted-card inside the card)

The card rises 14 px from 0.35 opacity. A row's circle fills with the existing step-done motion; dismissing reuses the existing card-hide unchanged (docs/design/motion/2026-11-27-guides/card-hide: opacity 200 ms linear, scale and height 300 ms spring).

Direction: has direction — use the `-rtl` frames in Arabic.

Reduced motion: `motion-getstarted-card-still.svg` (the final pose); any movement becomes a 150 ms easeOut fade.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| Get started card | translateY | 14 px | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| Get started card | opacity | 0.35 | 1 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| row circle (step done) | fill → done tone (existing step-done) | empty | done | 1200 ms | 200 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | docs/design/motion/2026-11-27-guides/step-done |
| row check | draws in (existing step-done) | 0% | 100% | 1300 ms | 250 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| card (dismissed) | fade (existing card-hide: opacity 200 ms linear) | 1 | 0 | 2400 ms | 200 ms | `linear` / `Curves.linear` | reduced motion: a 150 ms fade |
| card (dismissed) | scale 1 → 0.98 and height → 0 (existing card-hide) | 1 | 0.98 / 0 | 2400 ms | 300 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | rows below follow the collapse |

Tokens (MMotion): spring cubic-bezier(0.32, 0.72, 0, 1); overshoot cubic-bezier(0.34, 1.56, 0.64, 1), the saved check only; nav 420 ms; stagger 50 ms; fade 150 ms easeOut.
