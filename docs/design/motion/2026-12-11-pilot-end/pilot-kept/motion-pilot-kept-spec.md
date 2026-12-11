# motion-pilot-kept — Pilot kept (paid)

Moment: the confirmed return from Stripe after a pilot conversion (MUT-1101 D1, wired by MUT-1699). Portal Billing drawer, 160 px slot of `ChangePlan`.

One-shot, once per account. Calm: the objects stay out on the desk, the next month's dots arrive, the nuqta lands last. Total 1.2 s. Full table: `ANIMATION-SPEC.md` §13.

Direction: has direction (the dot stagger starts at inline-start). Use `pilot-kept-rtl.svg` in Arabic and Hebrew; the table is unchanged.

Reduced motion: show `motion-pilot-kept-still.svg` (playful) or `motion-pilot-kept-still-restrained.svg` (restrained), `-rtl` in RTL, with no movement; a 150 ms fade-in is allowed.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| sheet | opacity | 0 | 1 | 0 ms | 160 ms | `linear` / `Curves.linear` |  |
| sheet | translateY | −8 | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | settles onto the desk |
| receipt | opacity | 0 | 1 | 80 ms | 160 ms | `linear` / `Curves.linear` |  |
| receipt | translateY | −8 | 0 | 80 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| calendar-next dots ×3 | scale | 0 | 1 | 420 ms | 300 ms | spring · playful `var(--m-ease-overshoot)` / `Cubic(0.34, 1.56, 0.64, 1)` | stagger 60 ms, inline-start first |
| nuqta | opacity | 0 | 1 | 680 ms | 80 ms | `linear` / `Curves.linear` |  |
| nuqta | translateY | −18 | 0 | 680 ms | 360 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | lands on the sheet |
| nuqta | scale | 0.4 | 1 | 680 ms | 360 ms | spring · playful overshoot | the playful hop |
| sparkles ×2 | scale + opacity | 0 | 1 | 880 ms | 280 ms | `var(--m-ease-overshoot)` / `Cubic(0.34, 1.56, 0.64, 1)` | playful only; child 2 +40 ms |

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1); `--m-ease-overshoot` = cubic-bezier(.34,1.56,.64,1) (playful only).
