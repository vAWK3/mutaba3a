# Claude Design prompt: re-export 44 scenes and keep their named groups

Paste everything below the line into Claude Design, and attach `claude-design-reexport-44-inputs.zip` from this folder.

---

The `corrections-baked/` set from the MUT-789 hand-over (2026-11-29) removed every `transform` attribute, which was right. For 44 of the 95 files it also removed named groups, and our motion animates those groups. Please re-export these 44 files and keep each named group.

## What went wrong

The originals wrap moving pieces in a named group, for example `<g id="bow">…</g>` and `<g id="confetti">…</g>` in `gift-month.svg`. The re-export flattened those groups, so the ids are gone. In `gift-month.svg`, 2 `<g>` elements became 0. Nothing was added in their place.

## What to do

For each file in the table:
1. Start from the **original** in `originals/` (it has the ids).
2. Bake every transform into the coordinates of the shapes inside it, as `corrections-baked/` did.
3. **Keep every `<g id="…">` named in the table, with the same id and the same children**, and with no `transform` on the group. A group that had a transform gets it baked into its children, and the group itself stays.
4. Keep every other id that the original has. The id set of each output must equal the original's.
5. Keep `-rtl` files as their own drawings, as in `corrections-baked/`. Never mirror with a transform.

Rules that still apply: only the three colours (`#F4F2FB`, `#795DBA`, `#E89960`), no `<text>`, no gradients, same `viewBox` as the original. The drawing must look the same as the original, rendered side by side.

## The 44 files and the groups to keep

| File | Groups that were dropped (keep them) |
|---|---|
| `code-locked.svg` | `lock`, `pin-tag`, `stars` |
| `getstarted-done-rtl.svg` | `dots` |
| `getstarted-done.svg` | `dots` |
| `gift-month.svg` | `bow`, `confetti` |
| `gift-used-rtl.svg` | `bow`, `door`, `sparkles` |
| `gift-used.svg` | `bow`, `door`, `sparkles` |
| `guide-accountant-3-rtl.svg` | `lock` |
| `guide-accountant-3.svg` | `lock` |
| `guide-banktext-2-rtl.svg` | `mark` |
| `guide-banktext-2.svg` | `mark` |
| `guide-banktext-hero-rtl.svg` | `mark` |
| `guide-banktext-hero.svg` | `mark` |
| `guide-claude-2-rtl.svg` | `mark`, `plug` |
| `guide-claude-2.svg` | `mark`, `plug` |
| `guide-claude-3-rtl.svg` | `mark` |
| `guide-claude-3.svg` | `mark` |
| `guide-claude-hero-rtl.svg` | `mark`, `plug` |
| `guide-claude-hero.svg` | `mark`, `plug` |
| `guide-invoice-4-rtl.svg` | `lock` |
| `guide-invoice-4.svg` | `lock` |
| `guide-tax-2-rtl.svg` | `authority` |
| `guide-tax-2.svg` | `authority` |
| `guide-tax-4-rtl.svg` | `authority` |
| `guide-tax-4.svg` | `authority` |
| `guide-tax-hero-rtl.svg` | `authority` |
| `guide-tax-hero.svg` | `authority` |
| `handover-claimed-rtl.svg` | `key`, `sparkles` |
| `handover-claimed.svg` | `key`, `sparkles` |
| `handover-welcome-rtl.svg` | `key` |
| `handover-welcome.svg` | `key` |
| `help-cluster-allocation-rtl.svg` | `authority` |
| `help-cluster-allocation.svg` | `authority` |
| `help-explainer-allocation-rtl.svg` | `authority` |
| `help-explainer-allocation.svg` | `authority` |
| `ledger-empty.svg` | `book`, `sparkles` |
| `link-expired.svg` | `clock` |
| `milestone-first-invoice-rtl.svg` | `badge`, `confetti` |
| `milestone-first-invoice.svg` | `badge`, `confetti` |
| `milestone-first-scan-rtl.svg` | `badge`, `confetti` |
| `milestone-first-scan.svg` | `badge`, `confetti` |
| `pilot-ended.svg` | `box`, `calendar`, `receipt`, `sheet`, `sparkles` |
| `pilot-welcome-1-rtl.svg` | `sparkles` |
| `pilot-welcome-1.svg` | `sparkles` |
| `plan-upgraded.svg` | `sparkles`, `tier1`, `tier2`, `tier3` |

These motion specs animate the groups, so check that each part they name exists in your output:
`docs/design/motion/2026-11-27/gift-month`, `…/handover-claimed`, `…/milestone`, `…/plan-upgraded`, and `docs/design/motion/2026-11-27-guides/getstarted-done`. Their specs are in the zip under `motion/`.

## In the zip

- `originals/`: the 44 files as they are in the repo now, with their ids. Start from these.
- `corrections-baked/`: your earlier re-export of the same 44, without the ids, for reference only.
- `motion/`: the five motion folders above (spec, key frames, still).

## What to send back

A zip with the 44 files at `assets/illustrations/source/<name>.svg`, plus a short check for each file. The check should confirm four things: no `transform` attribute, three colours only, the id set equal to the original's, and a side-by-side render matching the original.
