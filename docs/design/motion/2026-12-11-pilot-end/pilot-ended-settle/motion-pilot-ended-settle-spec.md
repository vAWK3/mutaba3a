# motion-pilot-ended-settle — Now on Starter

Moment: first open after the pilot's grace ends (MUT-1101 D2, wired by MUT-1697 portal, MUT-1698 phone). Existing `pilot-ended.svg`, unchanged, at 120 px / 120 pt.

One-shot, once. The records drop into the box, the box line settles, the nuqta settles last. No overshoot and no sparkles in either tone. Total 0.86 s, starting at the 420 ms mark of `motion/pilot-sheet/` on the phone (ends at sheet + 1280 ms), and when the drawer's open transition ends on the portal. Full table: `ANIMATION-SPEC.md` §14.

Direction: direction-neutral (vertical only; stagger is back to front). No `-rtl`.

Reduced motion: show `motion-pilot-ended-settle-still.svg` (the authored drawing without `sparkles`) with no movement; a 150 ms fade-in is allowed.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| calendar | translateY | −12 | 0 | 0 ms | 360 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | behind the box front |
| receipt | translateY | −12 | 0 | 60 ms | 360 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | stagger 60 ms |
| sheet | translateY | −12 | 0 | 120 ms | 360 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | stagger 60 ms |
| box | scaleX / scaleY | 1 / 1 | 1.01 / 0.964 | 360 ms | 120 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | own bottom-centre; 2 px at most |
| box | scaleX / scaleY | 1.01 / 0.964 | 1 / 1 | 480 ms | 200 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| nuqta | opacity | 0 | 1 | 600 ms | 80 ms | `linear` / `Curves.linear` |  |
| nuqta | translateY + scale | −8, 0.6 | 0, 1 | 600 ms | 260 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | onto the box front |
| sparkles | opacity | 0 | 0 | — | — | — | hidden in both tones |

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1). No overshoot.
