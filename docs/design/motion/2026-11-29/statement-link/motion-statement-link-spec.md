# motion-statement-link — Live statement link: On chip, Link copied

Moment: 3 · "Live statement link" section in the portal dialog and the phone sheet. Wireframe flow "Print / send", steps 7–10. MUT-665. Specs only, no art.

Direction: the chip and toasts are direction-neutral (they fade and rise vertically); the chip sits at the inline-end of the section head, so it mirrors with layout, not with motion.

Reduced motion: no movement; a 150 ms opacity fade is allowed for each part (the motion tokens zero themselves).

## "On" chip — a link is created (or restored by Undo)

Chip: `Badge` success pair (`--success-subtle` ground, `--success` ink), as in the wireframe. The chip's space is not reserved, so the section head re-flows once, instantly; only the chip animates.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| "On" chip | opacity | 0 | 1 | when the create call returns | 200 ms | `linear` / `Curves.linear` | the brief's 200 ms; no scale, no slide |
| URL row + Copy / Turn off | opacity + height 0 → auto | 0 | 1 | same | 350 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `MMotion.toggle`; the fold the dialog already uses |

## "Link copied" toast — 2 s

Same toast as the Undo toast (ink ground, `--bg` text), no action, no drain bar. One toast at a time: a new copy restarts the 2 s; it replaces any toast on screen.

| Part | Property | From | To | Start | Duration | Easing (CSS / Flutter) | Note |
|---|---|---|---|---|---|---|---|
| Copy button | press scale (`--m-press-scale`) | 1 | 0.96 | 0 ms | 120 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `MMotion.press`; phone: `HapticFeedback.lightImpact` at 0 ms |
| Copy button | release | 0.96 | 1 | 120 ms | 120 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` |  |
| toast | translateY | 14 px | 0 | 0 ms | 420 ms | `var(--m-ease-spring)` / `Cubic(0.32, 0.72, 0, 1)` | `MMotion.nav`; starts when the clipboard write resolves |
| toast | opacity | 0 | 1 | 0 ms | 240 ms | `linear` / `Curves.linear` | `role="status"`, polite |
| toast | hold | — | — | 240 ms | until 2000 ms | — | pauses while hovered or focused (portal), as `ToastProvider` does |
| toast | opacity (dismiss) | 1 | 0 | 2000 ms | 150 ms | `linear` / `Curves.linear` | reduced motion: only this fade and the fade-in |

## "Turn off the link" → 6 s toast with Undo

Reuse `reference/motion/undo-toast/` as is for the toast's rise, hold, Undo press and dismiss. Two things differ for this use:

1. **Drain bar (add a part).** The wireframe's toast carries a 60 × 3 drain bar (`--lav` on 25 % `--bg`). The undo-toast spec has no row for it. Add: `drain fill | width (from inline-start, shrinking toward it) | 100 % | 0 | 0 ms | 6000 ms | linear / Curves.linear | stops while hovered or focused; reduced motion: hidden`.
2. **What Undo restores.** Instead of the "Scheduled · Undo" line collapsing, Undo brings the section back to On: the "On" chip and the URL row return with the chip spec above (200 ms fade, 350 ms fold), starting when the restore call returns (not on press). If restore fails (409, a newer link exists) the toast is replaced by the error toast; nothing folds open.

Everything else (14 px rise, 420 ms, 6 s, 150 ms dismiss) stays as in `motion-undo-toast-spec.md`.

Easings: `--m-ease-spring` = cubic-bezier(.32,.72,0,1). No overshoot.
