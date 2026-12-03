# MUT-1110 Consent asks: Claude Design brief (CD-1, CD-2, CD-3)

**Status: pending Basel's picks** (phone A/B/C, portal A/B/C in `wireframes.html`). The art is the same for every alternative; only the crops change. Sizes for each alternative are listed below; deliver the crops for the picked ones (or all, if run before the picks).
- Basel runs this himself from his inbox: paste the prompts below into the Design project, attach `refs.zip` (same folder).
- Design system: **Mutaba3a Brand v2**, Claude Design project 160fbfa7 (`Mutaba3a Brand v2.dc.html` + `support.js`), https://claude.ai/design/p/160fbfa7-b0c8-4e1a-b348-44dca983aa81. Those two files live only in the project, so they are not in the zip.
- Tokens: MColors / MColorsDark (`mutaba3a_theme.dart`) = `mutaba3a.tokens.json`. Canvas #FCF6ED light / #221B2D dark; ask surface #FFFCF7 / #2E273C; ✗ block fieldBg #F4F2FB / #3B334C.
- Agents never draw these: the wireframes hold labelled placeholders only.

**Rules for every asset**
- Light and dark from the same tokens; pass `scripts/validate_illustrations.mjs` (MUT-345 palette allowlist).
- No text, letters, digits or logos in the art. No money, no faces looking at the viewer "watching" (this is about privacy: nothing that reads as surveillance).
- Calm, warm, a little playful (MUT-345). It must feel **neutral between yes and no**: no "thumbs up", no reward, no sad face. The art never nudges an answer (rule B2).
- RTL designed, not mirrored after the fact: anything with a direction comes as LTR and `-rtl` variants, like the existing set.
- Decorative: hidden from screen readers and hidden at the largest text sizes, so nothing in it may carry meaning the lists don't.
- **Motion: none.** These are stills (Apple: no loops in UI; a consent screen stays calm). If Claude Design proposes motion, it is out of scope here; no Lottie runtime exists anyway.
- Formats: SVG source with named parts (`<g id="…">`) for `assets/illustrations/source/` in both repos (Flutter `mutaba3a-flutter/mutaba3a`, portal `mini-crm`), through the MUT-345 pipeline (generated scenes); plus PNG @2x and @3x of the phone crops.

## Assets

| # | Asset | Where | Sizes per alternative |
|---|---|---|---|
| **CD-1** | Usage illustration (`consent-usage`) | Top of the usage ask (catalog `usage_analytics`), phone and portal | Phone A sheet **342×120 pt** (SE: 327×96) · Phone B full screen **346×220 pt** (SE: 331×150) · Phone C card **72×72 pt** (square crop) · Portal A card **422×140 px** (375 view: 311×110) · Portal B drawer **342×170 px** (375 view: 311×110) · Portal C page **624×200 px** (375 view: 319×130) |
| **CD-2** | Notifications illustration (`consent-notifications`) | Top of the notifications ask (catalog `notifications_desk`), phone only; future alert asks (daily check-in MUT-1003, reminders MUT-606) reuse it unless they get their own later | Phone A **342×120 pt** (SE 327×96) · Phone B **346×220 pt** (SE 331×150) · Phone C **72×72 pt** |
| **CD-3** | "What we never take" motif (`consent-never`) | Beside the ✗ list in **every** ask, phone and portal: the one recurring mark people learn to recognise | **52×52 pt** in phone A/B and portal A/B/C · **36×36 pt** in phone C's collapsed row · SVG + PNG @2x/@3x |

## Prompts to paste (one per asset)

**CD-1**
> Mutaba3a Brand v2, illustration system (MUT-345). Make **CD-1, the illustration for the "Share usage counts?" ask**.
>
> The ask shows two short lists: what's included (when you save something, its currency, the app's version and language, the device type) and what's never included (anything you type, amounts, names, contacts, location, who you are). The picture sits above the title and sets the feeling: **small tallies, nothing personal**. Idea: a few plain tally marks or simple counters being added to a calm, shared total, while the person's own things (a notebook, a receipt) stay closed and with them. Abstract and friendly, never techy, never a graph dashboard, never an eye or a magnifier.
>
> It must feel neutral between yes and no: it illustrates the question, not a reward for answering yes.
>
> Brand v2 colour tokens only (attached `mutaba3a.tokens.json`), light and dark. No text, no digits, no logos, no money.
>
> Deliver one scene with these crops: phone sheet 342×120 pt (and 327×96 for iPhone SE), phone full screen 346×220 pt (331×150 SE), a 72×72 pt square, portal card 422×140 px, portal drawer 342×170 px, portal page 624×200 px, and the narrow portal 311×110 px. SVG with named parts + PNG @2x/@3x for the phone crops. If the scene has a direction (things moving toward the total), also deliver RTL versions where they move right → left, designed for Arabic reading.
>
> Match the stroke weight, corner radii and palette of the attached illustrations (`onboarding.svg`, `empty-state.svg`, `link-ready.svg`, `save-expense.svg`, `getstarted-card(-rtl).svg`) and the MUT-626 export. It sits on the ask surface (#FFFCF7 light / #2E273C dark); see `wireframes.html`, state "First ask", Ask "Usage". A still image: no motion.

**CD-2**
> Mutaba3a Brand v2, illustration system (MUT-345). Make **CD-2, the illustration for the notifications ask** ("Alerts about unclaimed accounts?"). An accountant has just added their first client; the app asks whether to send at most one alert a day with how many clients still haven't claimed their accounts. Never names, amounts or ads.
>
> Feeling: **a quiet, considerate nudge**: one soft bell or a single small card arriving on a phone, a calendar day with one gentle mark. Calm, not urgent: no red dots, no badge counts, no shaking bell, no stacks of notifications.
>
> Neutral between yes and no. Brand v2 tokens only, light and dark. No text, no digits, no logos.
>
> Crops: phone sheet 342×120 pt (327×96 SE), phone full screen 346×220 pt (331×150 SE), a 72×72 pt square. SVG with named parts + PNG @2x/@3x. If something arrives from a side, deliver LTR and RTL (arrives from the right in RTL).
>
> Same style references as CD-1. Must sit well beside CD-1 as a family, with CD-3 below it. See `wireframes.html`, Ask "Notifications".

**CD-3**
> Mutaba3a Brand v2. Make **CD-3, the "what we never take" motif**: a small mark shown beside the list of things we never take, in every consent ask we will ever show (usage counts, alerts, and future ones). People should recognise it on the second ask before reading anything, the way WhatsApp's lock reads as "private".
>
> Idea: something of the person's that stays theirs: a closed, softly rounded pouch or folder held by a small clasp, or a hand-sized keepsake box with the lid on. Protective and warm, **not** a padlock, shield or security cliché, and not a "forbidden" sign. Simple enough to read at 36 pt.
>
> Brand v2 tokens only; it sits on the ✗ block background (fieldBg #F4F2FB light / #3B334C dark), so it must hold contrast on both. No text.
>
> Deliver 52×52 pt and 36×36 pt (a simplified version if detail is lost), SVG with named parts + PNG @2x/@3x, light and dark. It has no direction (no RTL variant needed); if the design ends up directional, add the `-rtl` version.

## Reference files (in `refs.zip`)

| File | What it shows |
|---|---|
| `prompt.md` | This brief |
| `wireframes.html` | 3 phone + 3 portal alternatives; switch Ask, language (ar/en/he), light/dark, states; placeholders "CD-1 usage", "CD-2 notifications", "CD-3 never-taken motif" mark where each asset goes |
| `copy-deck.md` | Every string beside the art, ar/en/he |
| `ux.md` | Flows, timing, decisions (art is decorative and hidden at large text: §4, D8) |
| `mutaba3a_theme.dart` | MColors / MColorsDark, MMotion, type scale |
| `mutaba3a.tokens.json` | Portal tokens (same values) |
| `illustrations/*.svg`, `ANIMATION-SPEC.md`, `index.html` | The MUT-345 / MUT-626 illustration set (style, stroke, palette) from `.claude/designs/mut-626-export/illustrations/` |
| `source/*.svg` | Card-shaped and RTL examples from `assets/illustrations/source/`: `getstarted-card(-rtl).svg`, `link-ready.svg`, `code-locked.svg`, `handover-welcome(-rtl).svg` |
| `mut-345-illustration-brief.md`, `README.md` | Illustration system rules |

Rebuild the zip: see the command at the end of the planner's report, or rerun from this folder:
```bash
cd /Users/basel/Work/tools/epic-ops/state/plans/MUT-1110/claude-design && rm -f refs.zip && \
zip -j refs.zip prompt.md ../wireframes.html ../copy-deck.md ../ux.md \
  /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/lib/presentation/theme/mutaba3a_theme.dart \
  mutaba3a.tokens.json \
  /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-345-illustration-brief.md \
  /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations/README.md && \
(cd /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/.claude/designs/mut-626-export && zip -r /Users/basel/Work/tools/epic-ops/state/plans/MUT-1110/claude-design/refs.zip illustrations) && \
(cd /Users/basel/Work/Barmajiyat/Mutaba3a/mutaba3a-flutter/mutaba3a/assets/illustrations && zip -r /Users/basel/Work/tools/epic-ops/state/plans/MUT-1110/claude-design/refs.zip source/getstarted-card.svg source/getstarted-card-rtl.svg source/link-ready.svg source/code-locked.svg source/handover-welcome.svg source/handover-welcome-rtl.svg)
```
(`mutaba3a.tokens.json` is extracted first with `git -C /Users/basel/Work/Barmajiyat/Mutaba3a/mini-crm show origin/mac-main:src/styles/brand/mutaba3a.tokens.json > mutaba3a.tokens.json`.)
