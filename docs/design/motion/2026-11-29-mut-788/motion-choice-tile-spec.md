# MUT-788 · Choice tile press and selected

Easing `--ease-spring` for all rows.

| Moment | Property | From | To | Duration | Reduced motion |
|---|---|---|---|---|---|
| press | scale | 1 | 0.98 | 120 | none (press colour stays) |
| release | scale | 0.98 | 1 | 200 | none |
| selected | border-color | `--m-border` | `--m-primary` | 160 | colour change only |
| selected | background | surface | lavender tint | 160 | colour change only, no delay |
| selected → next | screen change starts | | | after 160 | at once |

Origin: tile centre. Icons `choice-business` / `choice-private` take `currentColor` from the tile and do not animate.
