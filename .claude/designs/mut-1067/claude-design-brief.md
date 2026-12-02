# MUT-1067 Receipts by email: Claude Design brief (final, alternative B)

**Status: final for B** (picked by Basel 2026-12-02, refined).
- Lane route (RULES §8): the planner queues this file as `kind: "design-brief"` and the autopilot starts the Design artifact in Brand v2. Agents never draw these assets.
- Design system: **Mutaba3a Brand v2**, Claude Design project 160fbfa7 (`Mutaba3a Brand v2.dc.html` + `support.js`), https://claude.ai/design/p/160fbfa7-b0c8-4e1a-b348-44dca983aa81. These two files live only in that project; they are not on disk, so they are not in the zip.
- Tokens: MColors / MColorsDark (`mutaba3a_theme.dart`) = `mutaba3a.tokens.json`. Canvas #FCF6ED light / #221B2D dark.
- Fonts: Thmanyah Sans/Serif Display (ar/en), IBM Plex Sans Hebrew + Frank Ruhl Libre (he), IBM Plex Mono for numbers.
- Motion: MMotion spring `Cubic(0.32,0.72,0,1)`, overshoot `Cubic(0.34,1.56,0.64,1)`, `nav` 420 ms, `toggle` 350 ms, `reduceMotionFade` 200 ms.

**Rules for every asset**
- Light and dark from the same tokens; pass `scripts/validate_illustrations.mjs` (palette allowlist, MUT-345).
- RTL designed, not mirrored after the fact: the forward/arrive direction flows right → left in Arabic and Hebrew. Anything with a direction comes as an RTL and an LTR variant (`-rtl` suffix, as the existing set).
- No text in the art, no real brand logos (shops, Gmail, Outlook as generic shapes), no money amounts, no "tax document" imagery.
- Calm, warm, a little playful (MUT-345 system). Not fintech blue; not a mailbox cliché.
- **No Lottie runtime.** Motion is a spec the Flutter/CSS code implements: SVG layers named by part, keyframes with times and curves, plus a reduced-motion still. No endless loops: at most 3 loops, then rest on the still.

## Assets (B)

| # | Asset | Where it appears | Sizes / format | Tickets that wait on it |
|---|---|---|---|---|
| **D1** | First-run card art "forward → it waits in To review" | The card on Receipts until the first email: phone, iPad, portal | **Phone 358×120 pt** (scales to 343×115 on the small phone); **iPad 200×120 pt** (card is a row: art beside text); **portal 160×140 px**. SVG source in `assets/illustrations/source/` (both repos) through the MUT-345 pipeline (generated scenes) + PNG @2x/@3x for the phone. Light/dark; RTL/LTR. A **still**: no motion on the card. | MUT-1077 (the card); 1075/1076 build the card frame with a placeholder |
| **D3** | Email header band | Header of the emails in copy deck §9: verify, address-in-use, cap notice (hold), not-on-plan, plus the upgrade-confirmed slot | 600×150 (deliver @2x 1200×300 PNG), light, plus a dark-safe variant on a transparent background. No text. | MUT-1072, MUT-1073 (templates) |
| **D4** | Landing art for the email feature block (under "Paid. Filed. Done.") | mtb3a.com feature section "Just forward." | SVG + WebP 1600×1000 and 800×800; light/dark; RTL/LTR | MUT-1080 (landing) |
| **D5** | Motion for D4 (landing only) | Same block as D4 | Motion spec for CSS: 3 beats ≈ 2.4 s, at most 3 loops, then the D4 still; reduced motion = the still | MUT-1080 |
| **D6** | Store screenshot frame for the email feature | App Store / Play deck, beside the existing slides | iPhone **1206×2622** and iPad **2064×2752** (sizes of the current deck in `ios/fastlane/screenshots/`); Play per the existing deck. Frame + background art behind a real screenshot of the B strip/sheet; ar/en/he caption slots left empty. | MUT-1080 |
| **D7** | Icon "email-in" (one icon, outline + filled) | Receipts strip (leading), sheet/drawer header (the matched element), Capture add menu «من البريد», Settings › Account row | **24 pt**, outline + filled, SVG in `assets/icons/source/email-in.svg` (+ `-filled`) in **both repos**, through the MUT-336 codegen (`tool/icon_set.dart` → `MEmailInIcon`; web `scripts/icon-set.ts`). Same stroke and grid as the existing 76 icons. If the arrow has a direction, add it to the RTL-mirrored list (as `forward`, `back`). | MUT-1077 swaps it in; 1075/1076 ship with the existing `inbox` icon as placeholder |

**Dropped (C-only or not needed in B)**
- **D2** (email variant of the receipts empty state): C only. B shows D1 above the existing empty state.
- D5 on the card or on any app screen: B's card is a still (calm; Apple: no loops in UI).
- Verification landing page art: reuses the existing `link-ready.svg`, `link-expired.svg`, `link-closed.svg`.
- Icons for statuses or for "From email": these are text, not icons.

## Prompts to paste (one per asset)

**D1**
> Mutaba3a Brand v2, illustration system (MUT-345). Make **D1, the first-run card art for "Receipts by email"**.
>
> The idea: a person forwards a shop or invoice email to one shared address, and it quietly waits in their "To review" pile, ready to approve. Show an envelope arriving from the reading-start side, turning into a receipt that settles onto a small, tidy stack. Feeling: calm relief, "it's handled", warm and a little playful, never techy.
>
> Use only Brand v2 colour tokens (attached `mutaba3a.tokens.json`), in light and dark. No text, no logos, no money.
>
> Deliver three crops of one scene:
> - phone 358×120 pt (wide, low);
> - iPad 200×120 pt;
> - portal 160×140 px.
>
> Deliver each as an SVG with named parts plus PNG @2x/@3x for the phone, in LTR and RTL. In RTL the envelope comes from the right and the stack sits on the left, designed for Arabic reading, not flipped.
>
> Match the stroke weight, corner radii and palette of the attached illustrations (`onboarding.svg`, `empty-state.svg`, `milestone-first-scan(-rtl).svg`, `save-expense.svg`, `getstarted-card(-rtl).svg`) and the MUT-626 export. It is a still image: no motion. It sits on a surface card (#FFFCF7 light / #2E273C dark) beside a short title and an address field; see `wireframes.html` (state "First run: card") and the screenshots.

**D3**
> Mutaba3a Brand v2. Make **D3, a header band for transactional emails** about "Receipts by email" (verify an address, an address in use, the monthly limit, not on your plan).
>
> One calm band, 600×150, delivered at 1200×300 PNG: a light version, and a dark-safe version on a transparent background that reads on dark email clients. Motif: the D1 envelope-to-receipt idea, simplified to a band.
>
> No text, no logos, no money, Brand v2 tokens only. It must read at 320 px wide (phone mail apps) and have no detail under 2 px.

**D4**
> Mutaba3a Brand v2. Make **D4, landing art for the "Just forward." feature block** on mtb3a.com (under the hero "Paid. Filed. Done.").
>
> Scene: emails from different kinds of shops and suppliers (generic, no logos) flow into one address and land as receipts in a calm "To review" stack, ready to approve. Warm, confident, established business owners; not "freelancer" or start-up imagery.
>
> Deliver:
> - SVG + WebP at 1600×1000 and 800×800;
> - light and dark;
> - LTR and RTL designed for Arabic (flow right → left).
>
> No text, no money, Brand v2 tokens only. It must work beside a short headline at 50% width on desktop and full width on mobile.

**D5**
> Mutaba3a Brand v2. Make **D5, a motion spec for the D4 landing art**. Not Lottie: the site animates SVG layers with CSS.
>
> Three beats, about 2.4 s:
> 1. An envelope arrives from the reading-start edge (0–0.8 s, spring cubic-bezier(.32,.72,0,1)).
> 2. It unfolds into a receipt whose fields fill with the peach underline used for read fields (0.8–1.6 s).
> 3. The receipt settles onto the "To review" stack with a small overshoot (1.6–2.4 s, cubic-bezier(.34,1.56,.64,1)).
>
> Loop at most 3 times, then rest on the D4 still. With prefers-reduced-motion, show the still only.
>
> Deliver the SVG layers with named parts, a keyframe table (time, property, value, curve), and the RTL variant (envelope from the right).

**D6**
> Mutaba3a Brand v2. Make **D6, a store screenshot frame for the "Receipts by email" slide**, matching the attached current deck (`ios/fastlane/screenshots/ar-SA` and `en-GB`, e.g. `01-log-it-fast-iphone-ar-1206x2622.png`).
>
> Sizes: iPhone 1206×2622 and iPad 2064×2752, and the Play sizes of the existing deck.
>
> Leave the device area for a real screenshot of the Receipts strip and the "Receipts by email" sheet. Background art from the D1/D4 motif. Leave caption slots empty for ar/en/he (copy is written later); Arabic is the primary layout (RTL).
>
> Light only, like the current deck. No logos, no money.

**D7**
> Mutaba3a icon set (MUT-336). Make **one icon, "email-in"**: mail that has arrived into the app (an envelope with an inward arrow or tray cue). It is used:
> - beside the "Receipts by email" strip;
> - in that sheet's header;
> - in the Capture add menu «من البريد»;
> - in a Settings row.
>
> Deliver 24 pt, in two variants: outline and filled. Same 24-unit grid, stroke width, caps, joins and corner radii as the attached `email.svg`, `inbox.svg`, `forward.svg`, `receipt.svg`, `copy.svg`. Use only the path commands the codegen supports (M/L/H/V/C/S/A/Z, see `mut-336-icon-codegen.md`). The parts must be separable and named for future animation.
>
> If the arrow has a direction, also deliver the RTL version (arrow from the right). It must stay distinct from the existing `email.svg` (which means "send by email").

## Reference files for the zip

Every path below was checked on disk on 2026-12-02 (read-only).

| Abbreviation | Path |
|---|---|
| F | `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a` |
| M | `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm` |
| P | `/Users/basel/Work/tools/epic-ops/state/plans/MUT-1067` |

**This epic**
- `/Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/claude-design-brief.md`
- `/Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/wireframes.html` (B; states "First run: card", "Loaded", "Capture add menu", "Settings › Account (paid)")
- `/Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/ux.md` (§6 motion spec)
- `/Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/copy-deck.md`

**Brand tokens and theme**
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/mutaba3a_theme.dart`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/src/styles/brand/mutaba3a.tokens.json`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-claude-design-kit/reference/brand/DESIGN-phone.md`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/.claude/designs/mut-102-brand-v2-foundation.md`

**Illustration style (MUT-345, MUT-626)**
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-export/` (whole folder: `illustrations/`, `save-confirmation/`)
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-claude-design-kit/` (whole folder: `00-PROMPT.md`, `01-BRIEF.md`, `README.md`, `reference/`)
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-345-illustration-brief.md`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-345-animation-spec.md`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/README.md`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/ANIMATION-SPEC.md`
- In `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/source/`:
  - `onboarding.svg`
  - `empty-state.svg` (the receipts empty state uses the shared Empty)
  - `milestone-first-scan.svg`, `milestone-first-scan-rtl.svg`
  - `save-expense.svg`
  - `getstarted-card.svg`, `getstarted-card-rtl.svg` (card-shaped art, closest to D1's format)
  - `link-ready.svg`, `link-expired.svg`, `link-closed.svg` (reused on the verification page)
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/assets/illustrations/source/empty-state.svg`
- Generated scenes (how the SVGs become code):
  - `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/illustrations/generated_scenes.dart`
  - `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/illustrations/generated/`

**Icons (MUT-336)**
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/icons/README.md`
- In `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/icons/source/`: `email.svg`, `inbox.svg`, `forward.svg`, `receipt.svg`, `copy.svg`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/assets/icons/source/email.svg`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-336-icon-codegen.md`

**Screens and store deck**
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-claude-design-kit/reference/screens/capture-ar.png`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-claude-design-kit/reference/screens/capture-en.png`
- `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/ios/fastlane/screenshots/ar-SA/` and `/Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/ios/fastlane/screenshots/en-GB/` (current store deck, for D6)

**Not on disk yet**: screenshots of today's Receipts screen (phone, iPad, portal). Capture them from a QA run before the zip, or send the wireframe states above instead. The Brand v2 `.dc.html` and `support.js` are already inside the Design project.

**Prebuilt zip**: `/Users/basel/Work/tools/epic-ops/state/publish-queue/MUT-1067-claude-design-refs.zip` (149 files, 6.6 MB; store deck limited to the iPhone 1206×2622 slides). **Zip command** to rebuild it (for the autopilot or the main account; writes only into the plan folder):
```bash
cd / && zip -r /Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/MUT-1067-claude-design.zip \
  Users/basel/Work/tools/epic-ops/state/plans/MUT-1067/{claude-design-brief.md,wireframes.html,ux.md,copy-deck.md} \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/mutaba3a_theme.dart \
  Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/src/styles/brand/mutaba3a.tokens.json \
  Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/.claude/designs/mut-102-brand-v2-foundation.md \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/{mut-626-export,mut-626-claude-design-kit,mut-345-illustration-brief.md,mut-345-animation-spec.md,mut-336-icon-codegen.md} \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/{README.md,ANIMATION-SPEC.md} \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/source/{onboarding,empty-state,milestone-first-scan,milestone-first-scan-rtl,save-expense,getstarted-card,getstarted-card-rtl,link-ready,link-expired,link-closed}.svg \
  Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/assets/illustrations/source/empty-state.svg \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/illustrations/{generated_scenes.dart,generated} \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/icons/README.md \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/icons/source/{email,inbox,forward,receipt,copy}.svg \
  Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm/assets/icons/source/email.svg \
  Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/ios/fastlane/screenshots
```
