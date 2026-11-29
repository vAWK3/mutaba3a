# motion-private-intro — M1 · Scan intro

Moment: Private 1 · scan intro (private-intro, 200 wide)

The slip slides up into the frame, the corners pulse once, then it rests. After that it loops quietly: a 4 s rest and the 300 ms pulse. Nothing else moves.

Direction: has direction — use the `-rtl` frames in Arabic.

Reduced motion: `motion-private-intro-still.svg` (the final pose); any movement becomes a 150 ms easeOut fade.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| receipt (slip) | translateY: slides up into the frame | +46 px | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | first play only |
| corner-1…4 | pulse outward (each corner moves 3 px on its diagonal) | 0 | 3 px | 420 ms | 150 ms | `ease-in-out` / `Curves.easeInOut` |  |
| corner-1…4 | pulse back | 3 px | 0 | 570 ms | 150 ms | `ease-in-out` / `Curves.easeInOut` | pulse 300 ms in all |
| loop | rest 4 s, then the corner pulse again (300 ms); the slip stays put | — | — | 720 ms | 4000 ms | `linear` / `Curves.linear` | loops while the screen is open |
| corner-1…4 (loop) | pulse out and back | 0 | 3 px → 0 | 4720 ms | 300 ms | `ease-in-out` / `Curves.easeInOut` | reduced motion: final frame, no loop, no pulse |

Tokens (MMotion): spring cubic-bezier(0.32, 0.72, 0, 1); overshoot cubic-bezier(0.34, 1.56, 0.64, 1), the saved check only; nav 420 ms; stagger 50 ms; fade 150 ms easeOut.
