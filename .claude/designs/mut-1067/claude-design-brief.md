# MUT-1067 Receipts by email: Claude Design brief (DRAFT)

**Status: DRAFT. Finalised after Basel's pick of A/B/C.** Which assets survive depends on the pick (column "Needed in"). The planner queues/starts the Design artifact; agents never draw these.

Design system: **Mutaba3a Brand v2** (Claude Design project 160fbfa7; `Brand v2.dc.html` + `support.js`). Tokens: MColors / MColorsDark (`lib/presentation/theme/mutaba3a_theme.dart`). Fonts: Thmanyah Sans/Serif Display (ar/en), IBM Plex Sans Hebrew + Frank Ruhl Libre (he), IBM Plex Mono for numbers.
Rules for every asset:
- Light and dark versions, from the same tokens (canvas #FCF6ED / #221B2D).
- RTL is designed, not mirrored after: the "forward" direction in Arabic/Hebrew flows right → left. Where an arrow or a movement has a direction, deliver an RTL and an LTR variant.
- No text baked into art (strings come from the copy deck), no real brand logos (AliExpress, Amazon, Gmail, Bezeq, AWS are shown as generic shapes/receipts), no money amounts.
- Calm, warm, a little playful (Brand v2 illustration system, MUT-345). Not "fintech blue", not a mailbox cliché.
- Mutaba3a has **no Lottie runtime**: motion is delivered as a motion spec the Flutter/CSS code can implement (layers as SVG, keyframes, durations, curves from the brand: spring `Cubic(0.32,0.72,0,1)`, overshoot `Cubic(0.34,1.56,0.64,1)`), plus a still for reduced motion.
- Reference assets to attach as a zip (memory rule): Brand v2 deck, current illustration set (MUT-345 export), the receipts empty-state art, the save-confirmation moment (MUT-626 export in `.claude/designs/mut-626-export`), the `wireframes.html` of this epic and screenshots of the picked alternative.

| # | Asset | Where it appears | Sizes / format | Needed in |
|---|---|---|---|---|
| D1 | Onboarding illustration "forward → it's in your books" | B: first-run card on Receipts (phone 358×120 pt, portal 150×130 px). C: proactive sheet/modal (phone 358×170 pt, portal 420×180 px). | SVG (single colour-token layers) + PNG @2x/@3x; light/dark; RTL/LTR | B, C (A: not needed) |
| D2 | Receipts empty state, email variant | Receipts › To review empty, under «لا شيء للمراجعة.» (C uses it with "Set up"; A/B may reuse the existing empty art) | SVG; phone 358×150 pt, portal 240×160 px; light/dark | C (A/B optional) |
| D3 | Verification / cap / notice email header | Header band of the emails in copy-deck §8 (verify, address-in-use, cap, not-on-plan) | PNG 1200×300 (@2x of 600×150), light only (email clients), plus a dark-safe variant with transparent bg; no text | A, B, C |
| D4 | Landing hero art for "Paid. Filed. Done." / email feature block | Landing page (mtb3a.com) feature section | SVG + WebP 1600×1000 and 800×800; light/dark; RTL/LTR | A, B, C (landing slot) |
| D5 | Motion loop: forward → read → To review | C: proactive sheet (behind D1 or replacing it). Landing feature block. Optionally B's first-run card. | Motion spec: 3 beats ≈ 2.4 s loop (an envelope arrives from the reading-start edge; it unfolds into a receipt; fields fill with the existing MUT-775 peach underline; the receipt settles into a "To review" stack). SVG layers + keyframe table. **Reduced-motion still** = the final settled frame. Loop at most 3 times, then rest on the still (no endless loop; Apple §14). | C, landing (B optional) |
| D6 | Store screenshot frame for the email feature | App Store / Play screenshot deck (iOS 1179×2556 and 1206×2622 portrait, per the existing deck; Play per the existing deck) | Frame + background art behind a real app screenshot of the picked design; ar/en/he caption slots left empty (copy authored later) | A, B, C |

## Prompt to paste (per asset; finalise after the pick)

> Mutaba3a Brand v2. Make **[asset name]** for the "Receipts by email" feature: a person forwards a shop or invoice email to one shared address and it waits in "To review" in their books. Feeling: calm relief, "it's handled", warm and a little playful, never techy. Use only Brand v2 colour tokens (light and dark), no text in the art, no real logos, no money. Deliver [format/sizes above], with RTL and LTR variants where anything has a direction (Arabic is the primary language). [For D5: deliver a motion spec, not Lottie: SVG layers, keyframes with times and curves from Brand v2 (spring 0.32,0.72,0,1), max 3 loops, and a reduced-motion still.] References attached in the zip.

## Not needed (by decision)
- No new icon set: the envelope glyph in the wireframes is a placeholder for the existing icon family (MUT-336 codegen). If the pick keeps B's strip/envelope button, add **one** icon "email-in" to the MUT-336 set through the icon pipeline (Claude Design, 24 pt, outline + filled), listed here as **D7 (B only)**.
- The "From email" label is text, not an icon.
