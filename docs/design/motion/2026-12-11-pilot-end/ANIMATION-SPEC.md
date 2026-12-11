# MUT-345 — Illustration animation spec

_Section 7 (save-confirmation) added by MUT-626. Section 9 (Done settles into a tip) and the `settle` token added by MUT-1222. Sections 10 and 11 (books-check) added by MUT-1058, from MUT-1055. Section 12 (voice-onboarding) added 2026-12-04, renumbered from 9 on merge. Sections 13 (pilot-kept) and 14 (pilot-ended settle) added by MUT-1101 (pilot end, moments pass), 2026-12-11._

Reference implementation: `illustrations/index.html` (CSS keyframes). This document describes the same motion in a platform-neutral way for MUT-337 (Flutter + web).

## Conventions

- **Coordinates** are in the SVG's 160×160 viewBox. Translations are in viewBox units.
- **Parts** are addressed by their `id` in the SVG source. Animate only the named parts. Never split or redraw paths at runtime.
- **Pivot / origin**: "own bottom-centre" means the part's own bounding box (`transform-box: fill-box`). "Pivot (x, y)" means a fixed point in the viewBox.
- **Times** are in ms from the start of the cycle. The demo page loops every scene; in product, see *Playback in product*.
- **Easing tokens**

| Token | Cubic-bezier | Flutter equivalent |
|---|---|---|
| `overshoot` (playful) | `0.34, 1.56, 0.64, 1` | `MMotion.overshoot` |
| `spring` (restrained) | `0.22, 1, 0.36, 1` | `MMotion.spring` |
| `linear` | — | `Curves.linear` |
| `ease-in-out` | `0.42, 0, 0.58, 1` | `Curves.easeInOut` |
| `settle` (both tones, MUT-1222) | `0.2, 0.8, 0.2, 1` over 350 ms (CSS stand-in only) | `MMotion.settle`: a critically damped spring, damping ratio 1.0, response 0.35 s: `SpringDescription.withDampingRatio(mass: 1, stiffness: 322.3, ratio: 1.0)` (stiffness = (2π / 0.35)²). Drive it with a `SpringSimulation` so a hand-off velocity can be passed in (§9.3). SwiftUI equivalent: `.spring(response: 0.35, dampingFraction: 1.0)` |

Replace the bezier values with the real `MMotion` curves when they are wired up. The stand-ins only approximate the feel.

`settle` never overshoots: a critically damped spring has no bounce, and the CSS stand-in keeps both control points' y ≤ 1. It reaches about 98.6 % of its travel at 350 ms, so the tables below treat 350 ms as its duration. When a segment of a table uses `settle` over a shorter span (for example 120–350), play the same curve compressed into that span.

## Weight tiers (MUT-350)

Two tiers, keyed on **how often the moment fires**, not on how "important" it feels in isolation:

- **minimal** — daily-use moments a given user can trigger many times a session. Fast, subtle, one-shot. Earns no flourish because repetition would turn a flourish into noise.
- **grand** — rare/special moments a user sees a handful of times total (or ever). Slow, big, elaborate. The rarity is what makes the weight feel earned instead of showy.

| Scene | Tier | Revised? |
|---|---|---|
| empty-state | minimal | Yes — cut to a 900ms one-shot (drop + squash only; the "pop back" re-entrance flourish is dropped) |
| destructive-confirmation | minimal | Yes — cut to 750ms (lid kick-open + nuqta settle only; the ambient bin-shake and motion-flicker are dropped — wrong for a moment firing on every delete) |
| onboarding | grand | No — already ambient/slow |
| milestone-personal | grand (playful) | No — already elaborate (confetti burst, overshoot) |
| milestone-firm | grand (restrained) | No — already elaborate (slow rise, no overshoot) |
| voice-onboarding | minimal (idle pulse capped at 3) | New — section 9 (voice onboarding) |
| save-confirmation | minimal+ (MUT-626) | New. Entrance ≤ 500ms, done ≤ 1000ms, both one-shot; nothing moves during the 6s countdown but the Undo fill (section 7) |
| done-settle (tip inside the pause) | minimal+ (MUT-1222) | New. Adds one 350 ms settle after Done's unchanged beat, only when a tip is due; no overshoot in either tone (section 9) |
| books-check-empty | minimal | New (MUT-1055). Section 1's drop-in, 900 ms one-shot, but the nuqta stays where it lands |
| books-check-run | minimal+ (MUT-1055) | New. Idle loop 1600 ms while the check runs; one settle beat ≤ 700 ms when results arrive; no sparks, no confetti, no sound |
| pilot-kept | grand-restrained (MUT-1101) | New. Fires once per account, when a pilot tester's payment confirms, so it may be *grand*; but the feeling is "all of it carries on", not "you levelled up", so it is capped at 1200 ms, one-shot, with `spring` on every move in both tones. The playful tone adds only an `overshoot` pop on the new dots and the nuqta, and the `sparkles` (section 13) |
| pilot-ended-settle | minimal (MUT-1101) | New. Fires once, on the first open after the pilot's grace ends. 860 ms one-shot, no overshoot and no sparkles in either tone: this is not a success (section 14). The `pilot-ended` scene stays static everywhere else |

**Why save-confirmation is minimal+.** It fires on every save, which by the rule above makes it *minimal*. But it takes the full screen for up to 6 seconds, and an empty full screen would read as a stall, so it gets more than an icon-sized nudge: one short entrance and one short done beat. It stays far below *grand* because Basel chose to keep it always on, so the motion is capped instead of made optional: entrance ≤ 500 ms, done ≤ 1000 ms, no loops, no motion while the person checks the line, sparks only in the playful tone, and Confirm skips the wait at once for anyone in a hurry.

**Applying this to future icon-level animations** (MUT-338's save-feedback, MUT-339's streaks): classify by the same question — does this fire on every routine action (minimal) or only on a rare/special one (grand)? Don't re-derive the tier system from scratch; extend this table instead.

## Playback in product

| Scene | Tier | Trigger | Plays | Loop? |
|---|---|---|---|---|
| empty-state | minimal | Screen shows an empty list | Once on mount | No. Optionally replay on pull-to-refresh |
| destructive-confirmation | minimal | Confirm dialog opens | Once on open | No |
| onboarding | grand | Onboarding screen visible | Ambient | Yes (path, glow, sparkles only) |
| milestone-personal | grand (playful) | Personal milestone reached | Once | No |
| milestone-firm | grand (restrained) | Firm milestone reached | Once | No |
| accountant-empty | minimal | No accountant has access yet | Once on mount | No |
| link-ready | — | Link created | none (static) | — |
| shared-books | — | Read-only view shown | none (static) | — |
| link-closed | — | Link locked / unavailable / viewer limit reached | none (static) | — |
| client-books-empty | minimal | No client books shared with you yet | Once on mount | No |
| share-ended | — | Owner ended the share | none (static) | — |
| bills-empty | minimal | A firm profile has no open bills (Bills screen, MUT-310) | Once on mount | No. Optionally replay on pull-to-refresh |
| bill-paid | minimal | A payment left nothing on the bill (Record payment sheet, MUT-310) | Once, when the sheet shows Paid | No |
| save-expense / save-income / save-conversion | minimal+ | An entry is saved (keypad Save, quick action, receipt review Save, Convert) | Entrance once on show, then hold; done once on Confirm or at 6s; entrance reversed on Undo | No |
| done-settle | minimal+ | Done's last frame, and a tip is due (MUT-1222) | Settle once (350 ms), then hold until closed. No timer | No |
| tip-scan / tip-invite-accountant | — | A tip card or banner shows | none (static: a tip is read and decided on) | — |
| books-check-first | — | Books check before any check has run | none (static). Starting a check from here swaps to books-check-run (200 ms cross-fade) | — |
| books-check-run | minimal+ | A check is running (portal page, phone screen) | `run` loop while waiting, then `settle` once when results arrive (`settle-empty` when there are none) | `run` yes, `settle` no |
| books-check-empty | minimal | The report has nothing to fix | Once on mount (skip it when reached from `settle-empty`, which already ends in this pose) | No |
| books-check-hero | — | Landing feature section, store slide | none (static) | — |
| pilot-kept (`-rtl`) | grand-restrained | Portal Billing drawer, the confirmed return from Stripe after a pilot conversion (MUT-1699), in the 160 px slot `ChangePlan` gives `plan-upgraded` | Once per account, on mount. Any later visit, reload or second device shows the still | No |
| pilot-ended-settle | minimal | "Now on Starter" drawer on the portal (120 px, MUT-1697) and half sheet on the phone (120 pt, MUT-1698), the first open after the grace | Once. Phone: starts at the 420 ms mark of `motion/pilot-sheet/` (the sheet has landed). Portal: starts when the drawer's open transition ends. Not replayed on reopen; the recap panel's `pilot-ended` stays static | No |

**Reduced motion** (OS setting; `MediaQuery.disableAnimations` in Flutter): skip all animation and render the final frame. Exception: the save-confirmation scenes render their **authored** drawing (section 7.4).

---

## 1. empty-state — "drop in" (tier: minimal)

Cycle **900 ms**, one-shot (no loop in product — the Claude Design demo loops it `infinite` purely for display). Parts: `nuqta`, the box (`rect` + flap `path`; group them as `box` when porting).

MUT-350 trims this from the original 3200ms loop: keeps the drop and the box squash, drops the "pop back" re-entrance flourish entirely. The dot falls into the box and stays gone — a moment that fires on every empty list shouldn't ask the eye to watch it leave and return.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `nuqta` | 0–170 | hold at rest (80, 45) | — | — |
| | 170–600 | translateY 0 → +46 (falls into box), scale 1 → 0.9 | own centre | spring |
| | 600–695 | opacity 1 → 0 (disappears into box) | | spring |
| | 695–900 | stays hidden — cycle ends with the box alone, nuqta gone | | — |
| `box` | 0–575 | hold | — | — |
| | 575–695 | squash: scaleX 1 → 1.04, scaleY 1 → 0.94 (nuqta impact) | own bottom-centre | overshoot |
| | 695–900 | back to scale 1 | | overshoot |

## 2. destructive-confirmation — "kick open" (tier: minimal)

Cycle **750 ms**, one-shot (no loop in product). Parts: `lid`, `nuqta`.

MUT-350 trims this from the original 2600ms loop: keeps the lid kick-open and the nuqta settle, drops the ambient `bin`/`bin-lines` rattle and the `motion` flicker entirely — both read as noise on a moment that fires on every delete.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `lid` | rest | rotate −14° (authored tilt) | pivot (112, 60) | — |
| | 0–90 | hold at −14° | | — |
| | 90–150 | → −26° and translateY −3 (kicks open) | | overshoot |
| | 150–210 | → −8° | | overshoot |
| | 210–270 | → −20° | | overshoot |
| | 270–345 | → −14° (settles) | | overshoot |
| `nuqta` | 0–90 | hidden: offset (−14, +22) from rest, scale 0.5 | own centre | — |
| | 90–225 | flies out to (+2, −4), scale 1.15, opacity 1 | | spring |
| | 225–338 | settles at rest (122, 30), scale 1 | | spring |
| | 338–750 | hold | | — |

`bin`, `bin-lines`, and `motion` are no longer animated — `bin`/`bin-lines` render static (no rattle), `motion` renders hidden (no flicker; it never earns a frame in the one-shot).

## 3. onboarding — "invitation" (ambient, tier: grand)

Four independent loops. Parts: `path`, `nuqta`, `sparkles` (3 children), `arch`. `ground` is static.

| Part | Cycle | Change | Origin | Easing |
|---|---|---|---|---|
| `path` | 1400 ms | stroke-dashoffset 0 → −20 (the dotted path marches toward the door). Dash pattern 1 / 9 | — | linear |
| `nuqta` | 2800 ms | scale 1 → 1.25 at 1400 → 1 (breathing glow) | own centre | spring |
| `arch` | 2800 ms | translateY 0 → −1.5 at 1400 → 0 (barely lifts, in sync with the nuqta) | own bottom-centre | spring |
| `sparkles` › child 1 | 2800 ms | opacity 0.25 → 1 → 0.25, scale 0.7 → 1.15 → 0.7, peak at 1400 | own centre | ease-in-out |
| `sparkles` › child 2 | 2800 ms | same; delay 900 | | ease-in-out |
| `sparkles` › child 3 | 2800 ms | same; delay 1800 | | ease-in-out |

**Flutter:** use one `AnimationController(duration: 2800ms)..repeat()` for nuqta, arch and sparkles (apply the delays by offsetting the interval), plus a separate 1400 ms controller for `path`.

## 4. milestone-personal — "celebrate" (playful, tier: grand)

Cycle **2400 ms**, easing **overshoot** unless noted. Parts: `ribbons`, `medal`, `medal-inner`, `nuqta`, `confetti` (6 children).

**Swing group:** `ribbons` + `medal` + `medal-inner` + `nuqta` swing together around **pivot (80, 22)**, the ribbon top.

| Time | Rotation |
|---|---|
| 0 | 0° |
| 480 | +7° |
| 960 | −5° |
| 1392 | +3° |
| 1728 → end | 0° |

**Layered on top:**

| Part | Time | Change | Easing |
|---|---|---|---|
| `nuqta` | 0–192 | radius 4 (tiny) | — |
| | 192–576 | radius 4 → 13 (pop) | overshoot |
| | 576–864 | radius 13 → 10 (settles) | overshoot |
| `medal-inner` | 0–2400 | stroke-dashoffset 0 → −32 (dashes rotate around the ring) | linear |
| `confetti` › each | 0–144 | hidden: scale 0, translateY +10 | — |
| | 144–624 | scale → 1.2, opacity → 1 (burst) | overshoot |
| | 624–960 | scale → 1 | overshoot |
| | 960–1920 | hold | — |
| | 1920–2400 | drift: translateY +6, opacity → 0 | overshoot |

Confetti stagger: odd children (1st, 3rd, 5th) start 100 ms late.

**One-shot version:** play 0–1920 and leave the confetti visible. Or play the full 2400 so the confetti clears and only the medal remains.

## 5. milestone-firm — "rise" (restrained, tier: grand)

Cycle **3400 ms**, easing **spring**. Parts: `steps` (3 rects), `flag`, `nuqta`. `ground` is static.

| Part | Time | Change | Origin |
|---|---|---|---|
| `steps` › rect 1 (short) | 0–204 | scaleY 0.15, opacity 0.4 | own bottom-centre |
| | 204–952 | scaleY → 1, opacity → 1 | |
| `steps` › rect 2 (mid) | same, +120 ms | | |
| `steps` › rect 3 (tall) | same, +240 ms | | |
| `flag` | 0–748 | hidden: translateY +30, opacity 0 | own bottom-centre |
| | 748–1496 | rises to rest, opacity → 1 | |
| `nuqta` | 0–1360 | hidden: translateY −10, scale 0 | own centre |
| | 1360–1972 | settles onto the pole top (113, 22), scale 1 | |

There's no overshoot anywhere in this scene, which keeps it restrained compared with milestone-personal.

**One-shot version:** play 0–1972 and hold the final frame.

## 6. Accountant access scenes

| Scene | Animation | Notes |
|---|---|---|
| accountant-empty | **drop in** (tier: minimal) | Exactly section 1's timings and easing. `nuqta` rests at (118, 64) and lands on the open page at (118, 110). The `book` group takes the box's squash (own bottom-centre). `reader` (dashed) is static. |
| link-ready | none | Static. |
| shared-books | none | Static. Shown on a #E0D7FF panel. |
| link-closed | none | Static. One asset for locked, no longer available and viewer limit reached. |
| client-books-empty | **drop in** (tier: minimal) | Exactly section 1's timings and easing. `nuqta` rests at (80, 40) and lands in the dashed `slot` at (80, 86). `slot` takes the squash (own bottom-centre); `shelf` and `books` are static. |
| share-ended | none | Static. |

None of these scenes mirror in RTL.

## 7. save-confirmation (tier: minimal+, MUT-626)

Three scenes, one per entry type: `save-expense`, `save-income`, `save-conversion`. Each has two one-shot tracks, **entrance** and **done**, in two tones. The tone is a motion variant of the same drawing, not a second drawing:

| Tone | Who | Easing | `sparks` | Squash |
|---|---|---|---|---|
| playful | Personal, Business | `overshoot` (unless a row says otherwise) | shown on done | full (values in each table) |
| restrained | firm features on | `spring` everywhere; no overshoot anywhere, like milestone-firm | hidden for the whole moment | about half (values in brackets) |

**Timeline of the moment** (MUT-627 owns the timer; this section owns the motion):

| Phase | Time | What moves |
|---|---|---|
| entrance | 0–480 | the scene's entrance track, once. The confirmation line fades in 0–200 (opacity 0 → 1, translateY +6 → 0, `spring`) so it is readable by 200. Buttons take taps from the first frame. |
| countdown | 480–6000 | **nothing in the scene.** It holds its last entrance frame: no loops, no idle motion. Only the Undo fill drains, linearly, from full to empty, anchored at the button's start edge. |
| done | on Confirm or at 6000 | the scene's done track (≤ 1000, listed per scene) while the buttons fade out (150, linear) and **Done / تم** fades in (200, linear) in their place. Then the screen fades back to Capture (200, linear), starting 1000 after done began. |
| undo | on Undo | the entrance track played backwards in **240** (same keyframes, reversed, same easing per tone), with the screen fading out 40–240. No done track, no Done. Capture returns with the draft refilled. |

Coordinates are viewBox units. Times are ms from the start of the track.

### 7.1 save-expense — "stamp"

Parts: `slip`, `slip-lines` (moves with `slip`), `nuqta` (the stamp), `sparks` (4 children). Authored rest = the stamped receipt: nuqta at (80, 108), r 10.

**Entrance (480 ms)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `slip` + `slip-lines` | 0–360 | translateY +24 → 0, opacity 0 → 1 (slides up into place) | — | overshoot (spring) |
| | 360–480 | hold | | — |
| `nuqta` | 0–160 | hidden: translateY −14, scale 0 | own bottom-centre | — |
| | 160–480 | scale 0 → 1.25 at translateY −14 (the stamp, raised, ready) | | overshoot (spring) |
| `sparks` | 0–480 | hidden (opacity 0) | — | — |

Hold: slip at rest, nuqta raised at translateY −14, scale 1.25.

**Done (700 ms, +40 stagger = 740)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `nuqta` | 0–180 | translateY −14 → −20, scale 1.25 → 1.3 (wind-up) | own bottom-centre | ease-in-out |
| | 180–300 | → translateY 0, scale 1 (strikes the slip) | | ease-in-out |
| | 300–400 | squash: scaleX 1.2 (1.08), scaleY 0.8 (0.92) | | overshoot (spring) |
| | 400–600 | → scale 1, rest at (80, 108) | | overshoot (spring) |
| `slip` + `slip-lines` | 0–300 | hold | pivot (80, 130), the slip's bottom-centre | — |
| | 300–400 | scaleX 1.02 (1.01), scaleY 0.96 (0.98) (takes the impact) | | overshoot (spring) |
| | 400–600 | → scale 1 | | overshoot (spring) |
| `sparks` › each (playful only) | 0–320 | hidden: scale 0, opacity 0 | own centre | — |
| | 320–500 | scale → 1.2, opacity → 1 (flick out) | | overshoot |
| | 500–700 | → scale 1, then stay | | overshoot |

Sparks stagger: even children (2nd, 4th) start 40 ms late.

### 7.2 save-income — "drop in"

Parts: `nuqta` (the coin), `jar` (body, lip and shine move together), `sparks` (4 children). Authored rest = the coin above the open jar: nuqta at (80, 38), r 11. The nuqta is drawn **before** `jar` in the source so it falls behind the lip; keep that order on port.

**Entrance (480 ms)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `jar` | 0–360 | translateY +16 → 0, opacity 0 → 1 | — | overshoot (spring) |
| | 360–480 | hold | | — |
| `nuqta` | 0–140 | hidden: translateY −8, scale 0 | own centre | — |
| | 140–480 | → translateY 0, scale 1 (hovers above the jar) | | overshoot (spring) |
| `sparks` | 0–480 | hidden | — | — |

**Done (800 ms, +150 stagger = 950)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `nuqta` | 0–120 | translateY 0 → −6 (lifts) | own centre | ease-in-out |
| | 120–360 | → translateY +30, scale 0.92 (falls) | | ease-in-out |
| | 360–440 | → translateY +40, scale 0.8, opacity → 0 (gone behind the lip) | | ease-in-out |
| | 440–800 | stays hidden | | — |
| `jar` | 0–400 | hold | pivot (80, 136), the jar's bottom-centre | — |
| | 400–520 | squash: scaleX 1.05 (1.025), scaleY 0.93 (0.965) | | overshoot (spring) |
| | 520–720 | → scale 1 | | overshoot (spring) |
| `sparks` › each (playful only) | 0–480 | hidden: translateY +8, scale 0.6, opacity 0 | own centre | — |
| | 480–800 | → rest, scale 1, opacity 1 (they rise), then stay | | overshoot |

Sparks stagger: child 2 +50, child 3 +100, child 4 +150.

### 7.3 save-conversion — "swap"

Parts: `arc` (dotted arc + arrowhead), `coin-a` (outline: the "from" coin), `coin-b` (filled), `nuqta`, `sparks` (4 children). Authored rest: coins at (38, 96) and (122, 96), r 15, on a shared arc of radius 42 centred on **pivot (80, 96)**, nuqta at the pivot, r 9.

**Entrance (480 ms)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `arc` | 0–300 | opacity 0 → 1 | — | ease-in-out |
| `coin-a` | 0–60 | hidden: scale 0 | own centre | — |
| | 60–360 | scale 0 → 1 | | overshoot (spring) |
| `coin-b` | 0–120 | hidden: scale 0 | own centre | — |
| | 120–420 | scale 0 → 1 | | overshoot (spring) |
| `nuqta` | 0–200 | hidden: scale 0 | own centre | — |
| | 200–480 | scale 0 → 1 | | overshoot (spring) |
| `sparks` | 0–480 | hidden | — | — |

**Done (900 ms, +40 stagger = 940)**

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `coin-a` + `coin-b` | 0–630 | rotate 0 → 180° clockwise around the pivot: `coin-a` travels over the top of the arc to the right, `coin-b` under the bottom to the left. Playful's overshoot carries them about 18° past and back, which is the settle. | pivot (80, 96) | overshoot (spring) |
| | 630–900 | hold, swapped | | — |
| `nuqta` | 0–600 | hold | own centre | — |
| | 600–750 | scale 1 → 1.4 (1.2) (pulses once) | | overshoot (spring) |
| | 750–900 | → scale 1 | | overshoot (spring) |
| `arc` | 0–900 | static | — | — |
| `sparks` › each (playful only) | 0–640 | hidden: scale 0, opacity 0 | own centre | — |
| | 640–800 | scale → 1.2, opacity → 1 | | overshoot |
| | 800–900 | → scale 1, then stay | | overshoot |

Sparks stagger: even children +40. Coins rotate as whole groups, so the inner rings turn too; both are circles, so nothing visibly spins.

### 7.4 Reduce Motion, RTL and dark

- **Reduce Motion** (MUT-406 S1): render the authored drawing with no motion, through entrance, countdown, done and undo. Playful keeps its `sparks` (they're in the drawing); restrained still hides them. The confirmation line paints at once. The Undo fill doesn't drain: it stays full and the label counts down instead, "Undo · 6" … "Undo · 1" ("تراجع · 5", Western digits). Done is a plain cross-fade (buttons out, Done in, 200 linear), then the 200 ms fade back.
- **RTL**: `save-expense` and `save-income` don't mirror, like every other scene. `save-conversion` mirrors as a whole about x = 80 (scaleX −1), so the arc and its arrowhead read right-to-left and the outline "from" coin starts on the right, where an Arabic reader starts, matching "$100.00 ← ₪365.00". The scene is authored LTR; the done track then runs anticlockwise on screen, which is the mirror of the same track. The Undo fill is anchored at the button's start edge and shrinks toward it: toward the left in English, toward the right in Arabic.
- **Dark**: the three palette colours resolve through `IllustrationColor` as for every scene. The mock uses `fieldBg` #3B334C, `primary` #BCA9F7 and `peachStrong` #EEA471 as stand-ins.

### 7.5 Screen (for MUT-627)

| Element | Light | Dark | Notes |
|---|---|---|---|
| Background, playful | expense `lavender` #E0D7FF · income `mint` #BAEBD4 · conversion `butter` #F6E8B3 | #453A64 · #134E39 · #57451E | the type's tint fills the screen |
| Background, restrained | `surface` #FFFCF7 | #2E273C | plus a 6 pt band in the type's tint under the top safe area |
| Illustration | — | — | upper part of the screen, up to 256 pt square, shrinks first when space is short (min 88 pt) |
| Confirmation line | `ink` | `ink` | ThmanyahSerifDisplay 28/700, amount in IBMPlexMono 500 at 0.86 em, each amount bidi-isolated LTR. Scales with text up to 1.5× (clamped, like Capture). |
| Detail line | `ink2` #564E68 | #BAB3C8 | ThmanyahSans 15/400, "Coffee · Today", scales freely |
| Undo (secondary) | `surface`, 1 pt `line`, text `primaryHover` #5E439E, fill `primary` at 16 % | text `primary`, fill at 22 % | ≥ 52 pt (target ≥ 44), `MRadius.md` 14 |
| Confirm (primary) | `primary` #795DBA, text `onPrimary` | #BCA9F7, text #2B1F3F | same size, at the end side |
| Large text | — | — | at ≥ 1.6× the buttons stack (Confirm last, nearest the thumb) and the column may scroll; at 2× on iPhone SE nothing clips |

Open for MUT-627: under VoiceOver the 6 s may need to persist, as action snack bars do (`actionSnackBarPersists`).

---

## 8. bills-empty and bill-paid (tier: minimal, MUT-310, from the MUT-309 notes)

**bills-empty "drop-in":** one-shot, 600 ms, then still. The peach `nuqta` (the full stop after the third line) drops 18 from above on the spring. Everything else stays still. Both drawings (`bills-empty`, `bills-empty-rtl`) name it `nuqta`. **Reduced motion:** the authored drawing.

**bill-paid (once, on the Record payment sheet after a payment that leaves nothing):** done by 480 ms.

| Part | Time | Change | Easing |
|---|---|---|---|
| `paper` | 0-200 | opacity 0 → 1, translateY +8 → 0 | spring |
| `stamp` | 120-420 | scale 0.6 → 1, own centre | overshoot |
| `check` | 300-480 | opacity 0 → 1 (the notes draw it with `stroke-dashoffset`; the source art has no dash on it, so it fades) | spring |

**Reduced motion:** the authored drawing.

---

## 9. Done settles into a tip (tier: minimal+, MUT-1222)

A tip rides a pause that is already on screen (Basel's alternative A, 2026-12-04). On the phone, Done plays its normal beat first, and only then, when a tip is due, the scene, the Done label and the confirmation line settle into a compact header and the tip card rises from under the line. On the portal, the save strip grows into the card. **Nothing here is new drawing:** it moves the existing save scenes (§7), the Done label, the confirmation line and a plain card container. The tip art itself (`tip-scan`, `tip-invite-accountant`) is static.

Rules for the whole section:
- **Easing:** `settle` (critically damped, 350 ms) for every position, size and height change, in **both tones**. Fades are `linear`. Nothing overshoots in this section, the playful tone included: the playful/restrained difference lives only in the Done track before it (§7).
- **Tier:** minimal+, like §7. Done's own beat (≤ 1000 ms, §7.1–7.3) is untouched and plays first. The settle starts on Done's **last frame** (Done + 1000) and only when a tip is due. Without a tip, Done fades back to Capture exactly as today (§7, done phase).
- **No timer.** Once settled, nothing moves and nothing counts down until the person closes the layer or answers the card.
- **Interruptible.** Taps and drags are taken from the first frame of the settle. A Done tap, a card answer or a swipe during the settle acts from the current frame (§9.2, §9.3). It never finishes the settle first.
- **Implementation:** lay the compact header out once, in its final place and style, then animate each part from the inverse transform of its Done position (FLIP). Never re-layout text per frame.

**Timeline of the phone moment** (the times are from Confirm or the end of the countdown; MUT-627 owns the timer, this section owns the motion):

| Phase | Time | What moves |
|---|---|---|
| done | 0–1000 | §7's done phase, unchanged: the scene's done track, the buttons fade out (150, linear), **Done ✓ / تم ✓** and the Done button fade in (200, linear) |
| no tip due | 1000–1200 | the layer fades back to Capture (200, linear), exactly as today |
| settle (tip due) | 1000–1350 | §9.1 |
| settled | 1350 → | nothing. Holds until §9.2 or §9.3 |

### 9.1 Settle (350 ms, starts at Done + 1000, `settle`)

Times are ms from the start of the settle. Sizes are in pt; "inline-start" is left in English and right in Arabic and Hebrew.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| scene (`save-expense` / `save-income` / `save-conversion`, frozen on its done-track final frame) | 0–350 | scale from its Done size (up to 256 pt, at least 88) to **64 pt**, and translate into the compact header's slot: inline-start, top of the content area (below the grabber). Scale factor = 64 ÷ Done size (0.25 at 256 pt). The scene's own parts don't move: it is one frozen picture | own centre → slot centre | settle |
| **Done ✓** label | 0–350 | type size 28 → 22 by scale (1.273 → 1), no re-layout, and moves to beside the scene: inline end of the 64 pt slot, gap 12, its centre on the slot's upper half | own start-centre | settle |
| confirmation line (one box, two text layers) | 0–350 | the box moves from the Done line's start-top corner to under the Done label (aligned to its start edge, gap 2) and scales 2.0 → 1 (28 → 14 pt) | own start-top | settle |
| | 0–175 | the outgoing layer fades 1 → 0. It is the Done line drawn at half size (14/700 `ink`, centred, in a box half the Done line's width), so at scale 2 it is exactly the Done line, with its own line breaks | — | linear |
| | 100–275 | the incoming layer fades 0 → 1: the compact line (14/400 `ink2`, start-aligned, its own line breaks). Both layers ride the one transform, so the size, weight, colour and wrap change read as one line shrinking into place | — | linear |
| tip card (`surface` #FFFCF7, 1 pt `line` border, radius 20; dark `surface` #2E273C, `line` #4B435A) | 0–120 | hidden: opacity 0, translateY +24 | — | — |
| | 120–350 | translateY +24 → 0, opacity 0 → 1: it rises from **under the line, on the same axis**. Its top edge ends 16 below the header | own top-centre | settle (translate), linear (opacity) |
| grabber (4 × 36 pt, `line`, top centre of the layer) | 120–350 | opacity 0 → 1, with the card: it tells the person the layer can now be swiped | — | linear |
| screen tint (the type's tint, §7.5), Done button | 0–350 | **static.** No dim, no scrim. Done stays where it is and stays the only filled button | — | — |

The playful scene keeps its `sparks` (they are part of the done frame) and simply scales with it. The restrained scene still has none.

### 9.2 Close

Triggers: a Done tap, a card answer (Show me how, Not now, Fewer like this), Android back, two-finger Z (VoiceOver escape), Escape (keyboard), the app going to the background.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| whole layer, card included | 0–200 | opacity → 0, from wherever the settle is. Exactly today's exit (§7, done phase) | — | linear |

Nothing about the card plays separately: it leaves inside the layer. If the close comes during the settle, the settle stops on the current frame and the fade starts from there. Show me how then opens the guide from the card's position (MUT-677); Fewer like this shows its toast on the screen underneath.

### 9.3 Swipe down

Available anywhere on the layer once the card has started to rise (settle + 120).

| Phase | Change | Easing |
|---|---|---|
| drag down | the layer's translateY follows the finger **1:1** | — (direct) |
| drag up | rubber-banded: translateY = −(1 − 1 ÷ (d × 0.3 ÷ h + 1)) × h, where d is the finger's upward travel and h the layer height (resistance 0.3: a drag of one full layer height moves it about 0.23 h; it approaches h but never reaches it) | — (direct) |
| release, closes | when the **projected** end is below 25 % of the layer height **or** the downward velocity is above **800 pt/s**. Projected end = offset + velocity × 0.499 s (the UIScrollView normal deceleration, 0.998). The layer keeps moving down on a damping-1.0 spring (response 0.35) started with the hand-off velocity, and fades to 0 over 200 ms (linear) at the same time. Treat it as closed (§9.2's ledger) on release | settle, with velocity |
| release, returns | otherwise it springs back to 0 on `settle`, started with the hand-off velocity | settle, with velocity |

No detent and no haptic at the threshold. A swipe during the settle takes the layer from its current frame; the settle's remaining motion inside the layer stops where it is if the swipe closes, or finishes on the return.

### 9.4 Reduce Motion and large text

**Reduce Motion** (iOS Reduce Motion, Android remove animations, `MediaQuery.disableAnimations`):

| Part | Time | Change | Easing |
|---|---|---|---|
| Done | 0–1000 | §7.4's still frame: the authored drawing, the line painted at once, a plain cross-fade of buttons to Done (200). When a tip is due, this still frame already shows the **compact header** (scene at 64 pt, Done ✓ at 22, line at 14/400 `ink2`) from its first frame | — |
| tip card | 1000–1200 | opacity 0 → 1, in place (no rise). The grabber fades in with it | linear |
| close | 0–200 | opacity → 0 | linear |
| swipe | drag | still tracks the finger 1:1 (direct manipulation stays) | — |
| swipe release | 0–200 | closes: opacity → 0, no spring travel. Returns: snaps back to 0 with a 200 ms opacity dip to 0.85 and back, no position animation | linear |

**Large text** (`textScaler > 1.6`, and every Reduce Motion rule above still applies when it is also on): the header starts compact **without the scene** (Done ✓ and the line only), the card scrolls inside the layer, the card's buttons stack full width, and Done stays pinned at the bottom. There is no settle at this size: the card cross-fades in (200, linear) after Done's beat.

### 9.5 Milestone inside Done

A celebration wins Done over a tip (it spends no budget). No card, no settle, no grabber.

| Part | Time (from Done + 1000) | Change | Origin | Easing |
|---|---|---|---|---|
| save scene | 0–200 | opacity 1 → 0, at the same size and position | — | linear |
| milestone scene | 0–200 | opacity 0 → 1, **same box**: the same square and centre as the save scene. The 120 × 96 sources (`milestone-first-scan`, `milestone-first-invoice`) are fitted inside the square by width, centred | — | linear |
| | 0 → | plays its existing **one-shot** track once: `milestone-personal` (playful) §4, 0–1920, confetti left visible; `milestone-firm` (restrained, as today's firm rule) §5, 0–1972, hold; `milestone-first-scan(-rtl)` and `milestone-first-invoice(-rtl)` their existing one-shot tracks, unchanged | — | per its section |
| confirmation line | 0–200 | cross-fades to the milestone line, same place and style | — | linear |
| Done ✓ label | — | static | — | — |
| layer | after the track ends + 1000 hold | fades back to Capture (200, linear). A Done tap closes it earlier, from the current frame (§9.2) | — | linear |

Total, playful: 1000 (Done) + 1920 + 1000 + 200 ≈ 4.1 s. Restrained: ≈ 4.2 s. RTL: the `-rtl` milestone sources are used as they are; nothing is mirrored at runtime.

**Reduce Motion:** the milestone's authored drawing cross-fades in (200, linear) over the save scene's still frame, the line cross-fades with it, then the same 1000 hold and the 200 fade.

### 9.6 Portal: the save strip grows into the tip card

MUT-628's save confirmation: bottom inline-start, 380 px wide; at 375 px, full width minus 16 px gutters. The box's **bottom edge never moves**. The strip («حُفظ ⁦₪ 86.50⁩ · وقود» · «تراجع») is the box's first row and keeps its size and content; it rides up with the box's top edge.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| box | 0–350 | height grows **upward** from the strip's height to strip + card. The card content is revealed under the strip as the box opens (clipped by the box) | bottom edge | settle |
| card content (D1/D2 art at **52 px**, title, body, Show me how, Not now, Fewer like this, ✕ at the inline end) | 0–120 | hidden: opacity 0 | — | — |
| | 120–350 | opacity 0 → 1 | — | linear |
| strip, at 6 s (MUT-627's window ends) | 0–250 | height → 0 and opacity → 0, out of the **top** of the same box; the box's top edge comes down with it, the card keeps its bottom anchor | top edge | settle (250 ms) |
| box, when the card is answered or closed (✕, Esc) | 0–350 | height → 0 from the top, content clipped; then removed | bottom edge | settle |

Focus is never moved into the card; the box sits after `main` as a `region` labelled by the tip's title. **Reduce Motion** (`prefers-reduced-motion: reduce`): no height animation. The card content appears in place with a 200 ms opacity fade; the strip's collapse and the card's close are 200 ms opacity fades, and the box jumps to its new height when the fade ends.

**Idle banner** (phone Recent, portal Home notice, F2): it pushes the list down when it appears (height 0 → its height on `settle`, content fading in 120–350, linear). On an answer it collapses in place: height → 0 on `settle` (350), content fading 0–150 (linear), and the list below closes the gap on the same curve. Reduce Motion: 200 ms opacity, then the gap closes at once.

### 9.7 RTL, dark, tones

- **RTL:** the compact header is mirrored by layout: the scene sits at the inline start (right in Arabic and Hebrew), the Done label and line at its inline end. `save-conversion` keeps its §7.4 mirror. The card rises on the vertical axis, so nothing else has a direction. The portal box anchors at the inline-start corner.
- **Dark:** no change to the motion. Colours as §7.5 and the card's dark values in §9.1.
- **Tones:** playful and restrained run the **same** §9 tracks. Only Done's track before them differs (§7).

## 10. books-check-run (tier: minimal+, MUT-1055)

Scene `books-check-run` (160×120 viewBox, shown at 220×165 on the portal and 200×150 pt on the phone). Two tracks: **run** (loops while the server works) and **settle** (once, when results arrive). An empty result plays **settle-empty** instead.

**Authored drawing.** The source draws every part at its own rest. The four slips sit in a row above the dotted `slot-line` (slip bottoms at y 78). `slip-1` is on the leading edge and `slip-4` on the trailing edge. The five stacks stand on the line, in the report's group order from the leading edge: `stack-copy` (3 slabs), `stack-match` (5, mint), `stack-unfiled` (2), `stack-noreceipt` (4), `stack-detail` (1). The `nuqta` rests under `slip-4` at (122, 89), r 5. Because the stacks and slips overlap in the source, **the runtime hides every stack (opacity 0, scaleY 0) from the first frame of `run`** (the same way save-expense hides `sparks`).

Easing tokens: `spring` = `MMotion.spring` (0.32, 0.72, 0, 1), `overshoot` = `MMotion.overshoot` (0.34, 1.56, 0.64, 1). These are the real theme curves, not section 1's stand-ins.

### 10.1 run: "scan" (loop, 1600 ms)

The slips lift one at a time, starting at the trailing edge, so the scan travels toward the leading edge. The `nuqta` steps along under each slip as it lifts, then dips out and comes back at the trailing edge.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| stacks (all five) | 0–1600 | hidden: opacity 0, scaleY 0 | own bottom-centre | — |
| `slip-4` | 0–200 | translateY 0 → −6 | — | spring |
| | 200–400 | → 0 | | spring |
| `slip-3` | 400–800 | same as `slip-4`, +400 | | spring |
| `slip-2` | 800–1200 | same, +800 | | spring |
| `slip-1` | 1200–1600 | same, +1200 | | spring |
| `nuqta` | 0–380 | hold under `slip-4` | own centre | — |
| | 380–480 | translateX 0 → −28 (under `slip-3`) | | spring |
| | 780–880 | → −56 (under `slip-2`) | | spring |
| | 1180–1280 | → −84 (under `slip-1`) | | spring |
| | 1440–1520 | scale 1 → 0 | | spring |
| | 1520 | translateX → 0, at scale 0 (no motion seen) | | — |
| | 1520–1600 | scale 0 → 1 | | overshoot |
| `slot-line` | — | static | — | — |

Loop it with one `AnimationController(duration: 1600ms)..repeat()`. On the web, use `animation-iteration-count: infinite`.

### 10.2 settle: "into groups" (once, 700 ms)

This starts the moment results arrive, from whatever frame `run` is showing. Every part tweens from its current value, and the `run` controller stops. Stacks whose group has no rows stay hidden, and the others keep their slots, so the layout never shifts. "Up to five" means up to five.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `slip-1` | 0–240 | translateY → +14, scale → 0.5, opacity → 0 (drops into the line) | own bottom-centre | spring |
| `slip-2` | 30–270 | same | | spring |
| `slip-3` | 60–300 | same | | spring |
| `slip-4` | 90–330 | same | | spring |
| `stack-copy` | 120–380 | opacity 0 → 1 (first 80 ms), scaleY 0 → 1 | own bottom-centre | spring |
| `stack-unfiled` | 160–420 | same | | spring |
| `stack-noreceipt` | 200–460 | same | | spring |
| `stack-detail` | 240–500 | same | | spring |
| `stack-match` (mint) | 200–460 | same, held at rotate −7° | own bottom-centre | spring |
| | 460–700 | rotate −7° → 0° (squares last) | | overshoot |
| `nuqta` | 0–420 | from its current place to rest on top of `stack-match` (52, 49.5): translate (−70, −39.5) from authored rest, scale → 1 | own centre | spring |
| | 420–700 | rides the squaring of `stack-match` (child of the same pivot, or matching rotate) | pivot = `stack-match` bottom-centre (52, 96) | overshoot |

End pose = `books-check-run-still.svg`, drawn as its own file.

### 10.3 settle-empty (once, 700 ms)

| Part | Time | Change | Easing |
|---|---|---|---|
| `slip-1`…`slip-4` | 0–330 | as 10.2 (drop, shrink, fade; same stagger) | spring |
| `nuqta` | 0–240 | scale → 0 | spring |
| scene | 300–500 | cross-fade to `books-check-empty` in its **authored** pose (200 ms, linear). Don't replay its drop-in | linear |
| | 500–700 | hold | — |

### 10.4 Reduced motion, RTL and dark

- **Reduce Motion** (`MediaQuery.disableAnimations`): no loop. While the check runs, render the authored drawing with the stacks hidden. When results arrive, cross-fade 200 ms (`MMotion.reduceMotionFade`, linear) to `books-check-run-still` (`-rtl` in RTL), or to `books-check-empty` when there's nothing to fix.
- **RTL**: use `books-check-run-rtl.svg` and `books-check-run-still-rtl.svg`. Each is the LTR drawing mirrored as a whole about x = 80 (`matrix(-1 0 0 1 160 0)`, like every `*-rtl.svg`). **The tables above apply unchanged.** They are written in the parts' own coordinates, so inside the mirrored group "translateX −28" already moves toward the leading edge, which is right in Arabic and Hebrew, and `stack-copy` stands on the right.
- **Dark**: the parts resolve through `IllustrationColor`. That needs three tokens it doesn't have yet (see the note below).

### 10.5 New IllustrationColor tokens (added in MUT-1058)

The generator's palette had no mintStrong or butter. The brief asks for mint for "settled" and butter for "possible", so the Books check sources also use:

| Hex in source | Token | Light | Dark |
|---|---|---|---|
| `#BAEBD4` | `mint` | MColors.mint #BAEBD4 | MColorsDark.mint #134E39 |
| `#51B48D` | `mintStrong` | MColors.mintStrong #51B48D | MColorsDark.mintStrong #62C49D |
| `#F6E8B3` | `butter` (D1 only, the clip on the invoice and receipt pair) | MColors.butter #F6E8B3 | MColorsDark.butter #57451E |

Done in MUT-1058: `IllustrationColor.mintStrong` and `.butter`, and the generator's palette map (`mint` already existed). The generator skips the landing/store `books-check-hero*` files.

---

## 11. books-check-empty "drop in" (tier: minimal, MUT-1055)

Section 1's timings and easing, with one change: the nuqta **stays** where it lands. This scene's point is "nothing to fix, all squared", so the dot comes to rest on top of the stack instead of falling inside it. Parts: `stack` (three slips, tabs aligned), `nuqta`. Authored drawing = the final pose: nuqta resting on the mint top slip at (80, 28.5), r 8.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `nuqta` | 0–170 | hidden-high: translateY −34, opacity 1 | own centre | — |
| | 170–600 | translateY −34 → 0, scale 1 → 0.9 | | spring |
| | 600–695 | scale 0.9 → 1 | | spring |
| | 695–900 | hold at rest | | — |
| `stack` | 0–575 | hold | own bottom-centre (80, 102) | — |
| | 575–695 | squash: scaleX 1 → 1.04, scaleY 1 → 0.94 | | overshoot |
| | 695–900 | → scale 1 | | overshoot |

**Reduced motion:** the authored drawing. **RTL:** `books-check-empty-rtl.svg`, because the tabs sit on the trailing edge. The motion is unchanged.

---

## 13. pilot-kept (tier: grand-restrained, MUT-1101)

The pilot tester has paid and come back from Stripe. Beside the scene, the headline says the business is active. The feeling is **"calm and recognised: all of it carries on"**. It is the counterpart of `pilot-ended`: the same `calendar`, `receipt` and `sheet` (same shapes, same inner marks) stay out on an open `desk` instead of going into the box. The calendar gains a fresh row of dots (`calendar-next`, the next month carrying on), and the `nuqta` lands on the sheet as the "this is yours" mark. It is not `plan-upgraded` (that stays for real upgrades, MUT-734): no tiers, no rise, no ticks or badges.

Scene `pilot-kept.svg` and `pilot-kept-rtl.svg`, 160×160, shown at 160 px on `surface` (#FFFCF7; dark #2E273C). It also holds at 120 px. The authored drawing is the **final pose** (playful: with `sparkles`).

**Parts.** `ground` (static), `desk` (top and legs, static), `calendar` (static) › `calendar-next` › `next-1`, `next-2`, `next-3`, `sheet`, `receipt`, `nuqta` (on the sheet at (87, 98), r 8), `sparkles` (2 children). The sheet is drawn after the calendar and receipt, and the nuqta after the sheet; keep that order on port.

**Easing tokens.** `spring` = `MMotion.spring` (0.32, 0.72, 0, 1) and `overshoot` = `MMotion.overshoot` (0.34, 1.56, 0.64, 1), the real theme curves, as in §10 and `motion/plan-upgraded/`.

**Tones.** It is the same drawing with a motion variant. **Restrained** (firm profile): every row uses `spring`, and `sparkles` stay hidden (opacity 0) for the whole run and in the still. **Playful** (personal profile): the three rows marked "spring · overshoot" use `overshoot`, and `sparkles` show. Positions (`translateY`) are `spring` in both tones, so nothing ever dips below the desk.

### 13.1 Track (one-shot, 1200 ms, on mount)

Times are ms from mount. Coordinates are viewBox units.

| Part | Property | From | To | Start | Duration | Easing (restrained · playful) | Origin | Note |
|---|---|---|---|---|---|---|---|---|
| `ground`, `desk`, `calendar` (its first row) | — | — | — | 0 | 1200 | — | — | static, visible from frame 0 |
| `sheet` | opacity | 0 | 1 | 0 | 160 | `linear` | — | |
| `sheet` | translateY | −8 | 0 | 0 | 420 | `spring` | — | settles onto the desk |
| `receipt` | opacity | 0 | 1 | 80 | 160 | `linear` | — | stagger +80 |
| `receipt` | translateY | −8 | 0 | 80 | 420 | `spring` | — | ends 500 |
| `next-1` | scale | 0 | 1 | 420 | 300 | `spring` · `overshoot` | own centre | hidden (scale 0) until 420. Inline-start first, like `plan-upgraded`'s dots |
| `next-2` | scale | 0 | 1 | 480 | 300 | `spring` · `overshoot` | own centre | stagger 60 |
| `next-3` | scale | 0 | 1 | 540 | 300 | `spring` · `overshoot` | own centre | ends 840 |
| `nuqta` | opacity | 0 | 1 | 680 | 80 | `linear` | — | hidden until 680. Lands last |
| `nuqta` | translateY | −18 | 0 | 680 | 360 | `spring` | own centre | lands on the sheet at (87, 98) |
| `nuqta` | scale | 0.4 | 1 | 680 | 360 | `spring` · `overshoot` | own centre | playful: the small hop, about 1.1 at the peak, then 1. Ends 1040 |
| `sparkles` › each | scale + opacity | 0 | 1 | 880 | 280 | `overshoot` | own centre | **playful only**. Child 2 starts 40 ms late (920), ends 1200. Restrained: opacity 0 throughout |

End pose = `pilot-kept.svg` (playful) or `motion-pilot-kept-still-restrained.svg` (restrained, no `sparkles`). Nothing moves after 1200: the headline and the drawer's copy are read on a still scene.

### 13.2 Reduced motion, RTL, dark, accessibility

- **Reduce Motion** (`MediaQuery.disableAnimations`, `prefers-reduced-motion: reduce`): render the final pose (`motion/pilot-kept/motion-pilot-kept[-rtl]-still[-restrained].svg`). It may fade in, opacity 0 → 1 over at most 150 ms, `linear`.
- **RTL:** use `pilot-kept-rtl.svg`. It is the LTR drawing mirrored as a whole about x = 80 (`matrix(-1 0 0 1 160 0)`, like every `*-rtl.svg`), so the calendar stands on the right and `next-1` is its rightmost dot. **The table applies unchanged.** It is written in the parts' own coordinates, so the dot stagger starts from the right in Arabic and Hebrew. Every other move is vertical.
- **Dark:** the three palette hexes resolve through `IllustrationColor` as for every scene. Previews in `illustrations/dark/` use `fieldBg` #3B334C, `primary` #BCA9F7 and `peachStrong` #EEA471 as stand-ins.
- **Once per account:** the "seen" flag belongs to the account, not the device. A reload, a later visit or another device shows the end pose with no motion.
- **Decorative:** `aria-hidden="true"` and no `alt`. The headline beside it carries the meaning.

## 14. pilot-ended settle (tier: minimal, MUT-1101)

The first time after the pilot's grace ends, the "now on Starter" drawer (portal) or half sheet (phone) opens on the **existing** `pilot-ended.svg`. Beside it: "You're now on Starter", the recap, what Starter no longer includes, and "Nothing is deleted." The feeling is **"safe and put away"**: not loss, not celebration. The motion says what the last line says: the records go safely into the box.

**No new drawing.** Every part it animates already has an id in `pilot-ended.svg`: `calendar`, `receipt`, `sheet`, `box`, `nuqta`, `sparkles` (and `ground`, static). The source is unchanged. The objects are drawn **before** `box`, so they drop behind the box front; keep that order on port.

**Tones.** Both tones run the **same** track: `spring` only, no `overshoot` anywhere, `sparkles` hidden (opacity 0) for the whole playback and in the reduced-motion still. This is not a success.

**Where it starts.** Phone (120 pt half sheet on `surface`, dark #2E273C): the sheet enters with `motion/pilot-sheet/` unchanged, and this track starts at the sheet's **420 ms** mark, when the sheet has landed. Until then the scene rides the sheet in this table's 0 ms pose. Portal (120 px drawer on `surface`): the track starts when the drawer's open transition ends.

### 14.1 Track (one-shot, 860 ms)

Times are ms from the start of the settle (phone: sheet + 420, so it ends at sheet + 1280).

| Part | Property | From | To | Start | Duration | Easing | Origin | Note |
|---|---|---|---|---|---|---|---|---|
| `ground` | — | — | — | 0 | 860 | — | — | static |
| `calendar` | translateY | −12 | 0 | 0 | 360 | `spring` | — | drops into the box, back first. Visible throughout |
| `receipt` | translateY | −12 | 0 | 60 | 360 | `spring` | — | stagger 60 |
| `sheet` | translateY | −12 | 0 | 120 | 360 | `spring` | — | stagger 60; front-most, lands last. Ends 480 |
| `box` | scaleX, scaleY | 1, 1 | 1.01, 0.964 | 360 | 120 | `spring` | own bottom-centre | the box line settles under the load: 2 px on its 56 px height, at most |
| `box` | scaleX, scaleY | 1.01, 0.964 | 1, 1 | 480 | 200 | `spring` | own bottom-centre | ends 680 |
| `nuqta` | opacity | 0 | 1 | 600 | 80 | `linear` | — | hidden until 600. Settles last |
| `nuqta` | translateY | −8 | 0 | 600 | 260 | `spring` | own centre | onto the box front at (80, 124) |
| `nuqta` | scale | 0.6 | 1 | 600 | 260 | `spring` | own centre | no overshoot. Ends 860 |
| `sparkles` | opacity | 0 | 0 | 0 | 860 | — | — | hidden in **both** tones |

**Stagger order** is back to front (drawing order: `calendar`, `receipt`, `sheet`), not left to right, so it has no direction and **no `-rtl` is needed**. The scene doesn't mirror, like every scene in section 6.

### 14.2 Reduced motion, dark, accessibility

- **Reduce Motion:** the authored drawing with `sparkles` hidden, i.e. the track's end pose (`motion/pilot-ended-settle/motion-pilot-ended-settle-still.svg`, the same source with that one group left out). It may fade in, opacity 0 → 1 over at most 150 ms, `linear`. The sheet follows `motion/pilot-sheet/`'s own reduced-motion rule.
- **Dark:** unchanged motion; colours through `IllustrationColor`.
- **Once:** it plays on the first open after the grace only. Reopening the drawer or sheet shows the still.
- **Decorative:** `aria-hidden="true"`. "Nothing is deleted." carries the meaning.

---

## 12. voice-onboarding (tier: minimal)

Three surfaces teach one sentence: the one-time card on home, the row in Settings › Shortcuts (no motion), and the "Talk to MTB3A" screen. Reference implementation: `voice-onboarding/index.html`. Scenes: `voice-card.svg`, `voice-hero.svg`, `voice-saved.svg` (160×160, the three house colours, `rotate()` the only transform in the source).

**Tones.** Playful for Personal and Business; restrained for firm features. Restrained = every `overshoot` below becomes `spring`, scales that peak above 1 go straight to 1, and `sparks` stays hidden (opacity 0) for the whole run. Playful shows `sparks` where the tables say so.

**Draw.** "Draws" means stroke trim 0 → 1 along the path (CSS: `stroke-dasharray: 1; stroke-dashoffset: 1 → 0`, using the `pathLength="1"` already on `wave-1..3` and `tick`; Flutter: `PathMetric.extractPath`). The direction is the path's own direction; never reverse it in RTL.

### 12a. voice-card — home card (shown at 56×56)

Entrance **400 ms**, then still. The card is the container view; the SVG parts animate inside it.

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| card (container) | 0–320 | translateY +12 → 0 (px), opacity 0 → 1 | — | spring |
| `bubble` | 0–400 | static (rides the card) | — | — |
| `nuqta` | 0–160 | hidden: scale 0 | own centre | — |
| | 160–320 | scale 0 → 1.2 (playful) · 0 → 1 (restrained) | | overshoot · spring |
| | 320–400 | scale → 1 (playful only) | | overshoot |
| `sparks` › each | 0–200 | hidden: opacity 0, scale 0.7 | own centre | — |
| | 200–400 | opacity → 1, scale → 1 (playful only). Children 2 and 3 start 40 / 80 ms late, still inside 400 | | overshoot |

Dismiss on «لاحقًا» / "Later" — **250 ms**, then the card is removed and never shown again.

| Part | Time | Change | Easing |
|---|---|---|---|
| card | 0–150 | opacity 1 → 0, scale 1 → 0.98 | ease-in-out |
| | 0–250 | height → 0, vertical margins → 0 (the list below closes the gap) | spring |

«جرّب» / "Try" opens the Talk screen with the normal push; the card is then also retired.

### 12b. voice-hero — top of the Talk screen

Entrance **600 ms**, then an idle pulse of the nuqta every 4 s, **3 pulses, then still for good** (until the screen is opened again).

| Part | Time | Change | Origin | Easing |
|---|---|---|---|---|
| `phone`, `bubble` | 0–600 | static, visible from frame 0 | — | — |
| `nuqta` | 0–200 | scale 0 → 1.15 (playful) · 0 → 1 (restrained) | own centre | overshoot · spring |
| | 200–300 | scale → 1 (playful only) | | overshoot |
| `wave-1` | 0–120 | hidden (trim 0) | — | — |
| | 120–330 | draws 0 → 1 | | spring |
| `wave-2` | 210–420 | draws 0 → 1 (stagger +90) | | spring |
| `wave-3` | 300–510 | draws 0 → 1 (stagger +90) | | spring |
| `sparks` › each | 400–600 | opacity 0 → 1 (playful only) | own centre | ease-in-out |

Idle pulse (after the entrance; pulses start at 4 000, 8 000 and 12 000 ms):

| Part | Time in pulse | Change | Origin | Easing |
|---|---|---|---|---|
| `nuqta` | 0–600 | scale 1 → 1.2 (playful) · 1 → 1.12 (restrained) | own centre | ease-in-out |
| | 600–1200 | scale → 1 | | ease-in-out |

Waves don't pulse. Leaving the screen cancels pending pulses.

### 12c. Phrase chips

Press state only, both tones: **scale 1 → 0.98** in 60 ms on touch-down, back to 1 in 60 ms on release (≤ 120 ms total), own centre, `ease-in-out`. No haptic. A chip shows its tag (Expense / Income) and does nothing else on tap in this release.

### 12d. Conversation preview — «▶ شوف كيف» / "See how"

Five bubbles, **900 ms apart**. Typing dots occupy the **400 ms** before each assistant bubble, in the assistant's position, and are replaced by it.

| # | Speaker | Copy (ar / en) | Typing dots | Bubble in |
|---|---|---|---|---|
| 1 | person | «دفعت في متابعة» / "Log an expense in MTB3A" | — | 0 |
| 2 | assistant | «كم المبلغ؟» / "How much?" | 500–900 | 900 |
| 3 | person | «٢٠ شيكل» / "20 shekels" | — | 1 800 |
| 4 | assistant | «أين أسجّله؟» / "Where should I log it?" | 2 300–2 700 | 2 700 |
| 5 | assistant | «تم حفظ ‎-₪20.00 في شخصي» / "Saved -₪20.00 in Personal" + `voice-saved.svg` | 3 200–3 600 | 3 600 |

Each bubble (relative to its "bubble in" time):

| Part | Time | Change | Easing |
|---|---|---|---|
| bubble | 0–250 | opacity 0 → 1, translateY +8 → 0 (px) | spring |
| typing dots (3) | −400–0 | each dot opacity 0.3 → 1 → 0.3, 3 dots offset by 100 ms, one beat only | ease-in-out |

Bubble 5 carries `voice-saved.svg` (rendered at 56 px beside the line):

| Part | Time (from 3 600) | Change | Origin | Easing |
|---|---|---|---|---|
| `slip` | 0–250 | rides the bubble | — | — |
| `tick` | 100–500 | hidden (trim 0) → draws 0 → 1 (≤ 500 ms, ends by 4 100) | — | spring |
| `nuqta` | 0–400 | hidden: scale 0 | own centre | — |
| | 400–550 | scale 0 → 1.2 → 1 (playful) · 0 → 1 (restrained) | | overshoot · spring |
| `sparks` › each | 450–650 | opacity 0 → 1 (playful only) | own centre | ease-in-out |

At **4 250** the run is finished: **light impact haptic** (`UIImpactFeedbackGenerator(.light)` / `HapticFeedback.lightImpact()`), and the button label swaps to «↻ مرة ثانية» / "↻ Again" (cross-fade 150 ms). Tapping it clears the bubbles (fade 150 ms) and replays from 0. **No looping.** While a run is playing the button is disabled.

The amount is IBM Plex Mono, Western digits, isolated LTR (`‎-₪20.00`). The spoken «٢٠ شيكل» stays as the person said it.

### 12e. Add to Siri

Press state only (same as 8c: 0.98, ≤ 120 ms). No motion on the result: iOS takes over and leaves the app.

### 9f. Haptics, Reduce Motion, RTL

- **Haptics:** one light impact when the preview finishes (8d). None anywhere else, chips and Add to Siri included.
- **Reduce Motion:** the card appears and disappears without slide, scale or height animation (cut, the list re-lays out at once). All three drawings render their final frame: no draw, no pop, no pulse; `sparks` follow the tone as a still. Preview bubbles keep their 900 ms cadence but appear without fade or rise; typing dots show as static dots for the 400 ms beat. Chip and button press: opacity 1 → 0.7 instead of scale.
- **RTL:** the drawings are **not** mirrored (same rule as section 6). Bubbles **do** mirror: the person's bubble sits at the **start** edge (right in Arabic and Hebrew, left in English), the assistant's at the end edge. Text alignment follows the bubble.

---

## Part inventory (quick reference)

| Scene | Animated parts | Static parts |
|---|---|---|
| empty-state | `nuqta`, box (`rect` + flap) | — |
| destructive-confirmation | `lid`, `nuqta` | `bin`, `bin-lines`, `motion` (no longer animated, MUT-350) |
| onboarding | `path`, `nuqta`, `arch`, `sparkles/*` | `ground` |
| milestone-personal | `ribbons`, `medal`, `medal-inner`, `nuqta`, `confetti/*` | — |
| milestone-firm | `steps/*`, `flag`, `nuqta` | `ground` |
| accountant-empty | `nuqta`, `book` | `reader` |
| link-ready | — | `link-a`, `link-b`, `pin-tag`, `nuqta` |
| shared-books | — | `book`, `eye`, `nuqta` |
| link-closed | — | `book`, `strap`, `lock`, `nuqta` |
| client-books-empty | `nuqta`, `slot` | `shelf`, `books` |
| share-ended | — | `book`, `ribbon`, `nuqta` |
| bills-empty | `nuqta` | — |
| bill-paid | `paper`, `stamp`, `check` | — |
| save-expense | `slip`, `slip-lines`, `nuqta`, `sparks/*` (4) | — |
| save-income | `nuqta`, `jar`, `sparks/*` (4) | — |
| save-conversion | `coin-a`, `coin-b`, `nuqta`, `sparks/*` (4); `arc` fades in on entrance and mirrors in RTL | — |
| done-settle (§9) | the whole frozen save scene (one transform), the Done label, the confirmation line (two layers), the card container, the grabber | the scene's own parts |
| tip-scan (`-rtl`) | — | `frame`, `slip`, `slip-lines`, `nuqta` |
| tip-invite-accountant (`-rtl`) | — | `reader` (dashed), `book`, `book-lines`, `nuqta` |
| books-check-empty | `stack`, `nuqta` | — |
| books-check-first | — | `shelf`, `slots`, `pile`, `nuqta` |
| books-check-run | `slip-1`…`slip-4`, `nuqta`, `stack-copy`, `stack-match`, `stack-unfiled`, `stack-noreceipt`, `stack-detail` | `slot-line` |
| books-check-run-still | — (reduced-motion still) | `slot-line`, the five stacks, `nuqta` |
| books-check-hero | — | `fan`, `path`, `slip-flying`, `rows` (`row-1`…`row-4`, `slot`, `nuqta`) |
| voice-card | `nuqta`, `sparks/*` (the card container moves, not the SVG) | `bubble` |
| voice-hero | `wave-1`, `wave-2`, `wave-3`, `nuqta`, `sparks/*` | `phone`, `bubble` |
| voice-saved | `tick`, `nuqta`, `sparks/*` | `slip` |
| pilot-kept (`-rtl`) | `sheet`, `receipt`, `calendar-next/next-1…3`, `nuqta`, `sparkles/*` (playful only) | `ground`, `desk`, `calendar` |
| pilot-ended (settle, §14) | `calendar`, `receipt`, `sheet`, `box`, `nuqta`; `sparkles` hidden | `ground` |

**Porting note:** in `empty-state.svg`, the box rect and flap path have no ids. Add `id="box"` to a wrapping `<g>` before export so the runtime can target them.
