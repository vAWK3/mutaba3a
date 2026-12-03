# MUT-790 Claude Design brief

Design system: Mutaba3a Brand v2 (Claude Design project 160fbfa7). One asset; nothing else in this epic is drawn.

## S1 Statements empty state (portal tab and phone list)

- Where: Spent › Statements on the portal (above the drop zone) and the phone's Statements list when empty.
- Size: portal 160×120, phone 120×90; light and dark variants; no text inside the art.
- Subject: a folded paper statement with a few ruled rows, one row lifting off toward a receipt. Calm, still.
- Motion: none (the brand loader from MUT-206 covers reading progress).
- Direction: works under RTL and LTR (no arrows that read one way).
- Optional in the same pass: a "statement" glyph for the Add statement link and the phone `+` menu, matching the
  generated icon set; until it exists the build uses the existing document icon.

Build tickets waiting on it: MUT-793 (portal empty state), MUT-795 (phone). Both ship with a blank slot if the asset
isn't ready; it doesn't block a merge.
