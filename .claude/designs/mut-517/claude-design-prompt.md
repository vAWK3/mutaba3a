# MUT-517 · Claude Design prompt: the phone welcome / sign-in

Attach `mut-517-reference.zip` (same folder). Read its README first.

## What to design
The first screen a person sees in the MTB3A phone app before signing in (iOS and Android, one Flutter app), in Arabic (right to left, default) and English. One screen: art, a headline and one line, then the sign-in door and the create-account door. It is the phone sibling of the portal welcome (MUT-513): same idea, same family of art, not a copy.

## What it must say (meaning, not final wording)
- What MTB3A is, in one line: who owes you, what came in, what went out, kept apart per currency.
- Two doors: **Sign in** (primary) and **Create an account**. No "try on this device" door on the phone: records live on the account.
- Nothing else. No feature tour, no carousel, no legal text on this screen.
Final Arabic and English copy is written by us and passed through our Arabic review; use placeholder lines of the right length (a headline of about 3 to 5 words, a lede of about 10 to 12 words) and show both languages.

## Art
- Continue the portal's open-doorway-and-dotted-path idea (`art/PortalWelcomePage.tsx`, `WelcomeArt`) in the phone's illustration language (`art/phone-onboarding.svg`: arch and nuqta). One scene, about 160 to 220 pt, flat shapes, the brand palette only, no gradients that cannot be drawn in Flutter paths.
- Deliver SVG with named groups so we can animate: the path draws in, the door settles (about 600 ms, ease-out), nothing loops. A still frame for Reduce Motion. Ship an RTL variant only if the art is directional.
- Light and dark versions.

## Constraints
- Brand: the MTB3A mark and wordmark in `brand/`; colours and type from `tokens/` (portal `theme.css`, phone DESIGN). Colours by role, no new hues.
- Arabic first; never mirror numerals; Latin digits.
- Sizes: it must hold at iPhone SE (375 x 667, the tightest) and iPhone 16 (393 x 852), with large text. At SE the art shrinks before the buttons move off screen; both buttons stay above the fold.
- Buttons 48 pt high or more, full width, 16 pt side margins; primary filled, secondary outlined.
- Icons only from our custom set; do not draw stand-in icons.
- Copy is minimal: say only what the person needs to proceed.
- Accessibility: art is decorative (hidden from screen readers); contrast 4.5:1 for text, 3:1 for the secondary button's edge.

## Deliverables
1. Two frames (ar, en) at SE and at 16, light; the same in dark.
2. The scene as SVG with named groups, plus the motion notes (what moves, when, how long).
3. Anything in the pack you would change, and why, in three lines.
