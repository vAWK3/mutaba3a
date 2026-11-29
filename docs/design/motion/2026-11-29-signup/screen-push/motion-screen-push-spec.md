# motion-screen-push — Screen push

Moment: All signup screens · forward and back

The nav push, 420 ms spring. Forward brings the next screen in from the inline-end; Back is the reverse.

Direction: has direction — use the `-rtl` frames in Arabic.

Reduced motion: `motion-screen-push-still.svg` (the final pose); any movement becomes a 150 ms easeOut fade.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| new screen | translateX from the inline-end | +100% | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | Arabic: enters from the left; English: from the right |
| old screen | translateX toward the inline-start (parallax 30%) | 0 | −30% | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | back: the reverse; reduced motion: a 150 ms cross-fade |

Tokens (MMotion): spring cubic-bezier(0.32, 0.72, 0, 1); overshoot cubic-bezier(0.34, 1.56, 0.64, 1), the saved check only; nav 420 ms; stagger 50 ms; fade 150 ms easeOut.
