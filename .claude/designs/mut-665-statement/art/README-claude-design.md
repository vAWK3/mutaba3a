# MTB3A client statement (MUT-665) — Claude Design deliverables, 2026-11-29

- `illustrations/statement-layout-{client,accountant}[-selected][-rtl].svg` — the two layout glyphs (56 × 76 portrait, 76 × 56 landscape). Static. Have direction: letterhead and QR square sit on the start side, so each ships an `-rtl` drawing.
  Unselected = quiet (outline at 55 %, text bars at 32 % of primary ink); selected = outline, letterhead, table head, total box / QR and signature line gain full primary ink, and the nuqta marks the pick (in the total for the client, at the signature for the accountant). No new colours: only opacity on `--m-primary`. If the generator rejects `fill-opacity` / `stroke-opacity`, tell us and we'll redraw the quiet state without it.
  Stroke 2 px (page) / 1.5 px (inner) at this size: the scenes' 3 px at 160 px would fill a 56 px glyph.
- `motion/statement-making/` — key frames (`-01-start`, `-02-rows`, `-03-total`, `-end`, each with `-rtl`), `-still` (+ `-rtl`), spec, reference MP4 + GIF.
- `motion/statement-link/motion-statement-link-spec.md` — On chip, Link copied, and two changes to the reused Undo toast.
- Moment 4: reuse `link-closed` — the locked book reads "this statement isn't open to you", which fits both the 410 (turned off) and the 404 page; there are no account cues in it, and the copy carries "link no longer active".
