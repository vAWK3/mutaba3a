# MUT-1097 Co-owners: Claude Design brief

Route: brief file (lane account; the autopilot starts the Design artifact). Design system: **Mutaba3a Brand v2**
(Claude Design project 160fbfa7; `Brand v2.dc.html` + `support.js`). Reference zip for the designer: the shipped scenes
`shared-books`, `link-closed`, `link-expired`, `accountant-empty`, `handover-welcome(-rtl)` (from
`src/components/illustrations/generated` in mini-crm, and the phone's `client_books_art.dart` / `sharing_art.dart`
renders), plus `wireframes.html` from this folder.

Reused, nothing new needed: `link-expired` (invitation ended), `link-closed` (cancelled / declined / used), the phone's
`EmailInviteIcon` (Invite row), the brand loader. Avatars are initials on palette circles (text, not art).

CD-1 is needed whichever alternative Basel picks. CD-2 only if he picks C. Once he has picked, the moments-designer may
change still/motion/haptics for these; this brief is the starting point.

---

## CD-1 · `owner-invite` scene (+ `owner-invite-rtl`)

**Paste into claude.ai/design:**

> Using the Mutaba3a Brand v2 design system, draw one spot illustration named `owner-invite`, in a light and a dark
> version, and a mirrored right-to-left composition `owner-invite-rtl` for Arabic and Hebrew. It shows two or three
> business partners who now keep one set of books together: one open ledger or folder shared between hands, with a
> small third seat being filled (a hand placing a card, or a chair pulled up). Equal partners, no one is above another;
> no faces in detail, no text, no numbers, no currency signs, no gender-coded clothing. Feeling: calm, trustworthy,
> professional, a decision made together, not a party. Palette: lavender, mint and peach from Brand v2 on the canvas
> colour, the nuqta accent once. It sits in a context panel next to a sign-in form and at the top of a phone screen, so
> it must read at 240×170 pt and still hold at 320×220 pt. Keep the visual weight on the reading-start side (left in
> LTR, right in RTL), which is why the RTL version is a re-composition, not a flip.

- **Purpose:** gives the invitation page a face, so a forwarded link reads as genuine before any text is read.
- **Where:** portal `/owner-invite` two-panel context panel (about 320×220 CSS px); phone accept screen top (full width
  minus 32 pt, about 150 pt tall); C only: the welcome moment, centred, 320×200.
- **Themes:** light on `canvas #FCF6ED`, dark on `canvas #221B2D`; no outline that disappears on either.
- **RTL:** separate drawing `owner-invite-rtl` (the generated set already pairs `-rtl` names; `Scene` picks it).
- **Delivery:** SVG for the portal (`src/components/illustrations/generated`, through the existing generator), PNG
  @2x and @3x for the phone, both themes, both directions (8 files + 4 SVG). Named `owner-invite`,
  `owner-invite-dark`, `owner-invite-rtl`, `owner-invite-rtl-dark`.
- **Motion:** the shipped `drop-in` one-shot (nuqta drops onto the art, under a second) is enough; no new motion.
- **Tickets that depend on it:** MUT-1099, MUT-1100. Until delivered, `Scene` renders the placeholder (`PlannedScene`
  list, as `partner-empty` did).

## CD-2 · the "joined" moment (only if alternative C is picked)

**Paste into claude.ai/design:**

> Using Brand v2, design a short motion spec, not a Lottie file: when a person accepts an invitation to co-own a
> business profile, the invitee's initials avatar travels from the invitation card into the row of partner avatars
> beside the profile name, and the row makes room. Under 700 ms, one movement, no confetti, no bounce on arrival
> (critically damped), optional single soft haptic on settle. Provide: key poses as SVG frames (start, mid, settled),
> the timing and the curve as numbers the code can use (Brand v2 springs: `spring` cubic-bezier(0.32, 0.72, 0, 1),
> `toggle` 350 ms, `nav` 420 ms), the reduced-motion equivalent (a 200 ms cross-fade), and the RTL direction of travel.

- **Purpose:** makes "you now share this business" visible on the switcher in C.
- **Where:** portal top bar avatar stack; phone Capture header avatar stack.
- **Delivery:** motion spec (markdown + SVG key frames). The phone has no Lottie runtime; the code implements it with
  `MMotion`.
- **Tickets:** MUT-1099, MUT-1100 (C only).


## Planner note

Reference zip: `MUT-1097-claude-design-refs.zip` (link-closed, link-expired, client-books-empty, handover-welcome(+rtl) from the accountant-channel claim, pilot-welcome-1..3, the wireframe page). If Basel prefers, `handover-welcome` can stand in for CD-1 until the new scene lands; the builder uses a placeholder either way.
