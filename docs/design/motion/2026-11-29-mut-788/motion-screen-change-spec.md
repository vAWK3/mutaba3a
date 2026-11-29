# MUT-788 · Screen change (every step of `/setup`)

Easing `--ease-spring`. Reduced motion: 150 ms opacity fade, or none.

| Part | Property | From | To | Start | Duration |
|---|---|---|---|---|---|
| new card | opacity | 0 | 1 | 0 | 240 |
| new card | translate (x) | LTR −14 · RTL +14 (comes in from the inline-start side) | 0 | 0 | 240 |
| old card | — | removed at once | | 0 | 0 |

CSS: use `translate` with a logical sign from `:dir()`, or two keyframe sets (`enter-ltr`, `enter-rtl`). Flutter: `SlideTransition` with `Offset` from `Directionality.of(context)`.
