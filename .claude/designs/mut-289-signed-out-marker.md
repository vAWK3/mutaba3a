# MUT-289 · Signed-out marker and sign-up offer (design brief)

**Status:** built 2026-12-11 (Basel asked for it in the coming release; dispatcher, MUT ticket quick wins). The copy is still a draft on the Review Desk (`epic-ops/state/review/mut-289-signed-out-marker-copy.md`).

## Problem
Signed out, the portal runs on the device (ADR-097/100). Records never reach the phone. That gap is the reason to sign up, so the portal should show it. Replaces MUT-187's card.

## Proposal
- **Marker**: one slim bar under the top bar on every signed-out screen under `/p/$profileId`, after the first-visit welcome (MUT-513). Never rendered when signed in or on the pages that need no sign-in. Text, a primary «Create account» action, a quiet «Get the phone app» link, a «Sign in» link, and a dismiss (×). Dismiss lives in `sessionStorage` (`mtb3a.localMarker.dismissed`), so it returns next session.
- **Entry in Settings › Profiles**: the same two actions as a row, always visible while signed out (so a dismissed marker is not a dead end).
- **Create account** goes to `/signup`; **Get the phone app** opens the store page for the platform (App Store / Google Play), no network call until clicked. «Sign in» goes to `/sign-in`.
- **Counting**: clicks go through the MUT-155 consent flow (`track('local_marker_click', { action: 'create'|'app'|'sign_in'|'dismiss' })`; events.json entry first). No event when consent is absent.
- No promise of automatic phone sync for signed-out data; nothing says records "move" to an account (MUT-290 won't do).

## Reuse (COMPONENT_REGISTRY)
`SavedNotice`/`TrialBanner` for the bar anatomy, `welcome.local.*` and `welcome.signIn|create` keys for the existing labels, store URLs from the welcome page. Icons only from the custom set (close, phone).

## Copy (draft, minimal)
| key | en | ar | he |
|---|---|---|---|
| `hosted.localMarker.text` | Saved on this device only, not on your phone | محفوظ على هذا الجهاز فقط، وليس على هاتفك | נשמר במכשיר הזה בלבד, לא בטלפון שלך |
| `hosted.localMarker.create` | Create an account | أنشئ حسابًا | יצירת חשבון |
| `hosted.localMarker.app` | Get the phone app | حمّل التطبيق | להורדת האפליקציה |
| `hosted.localMarker.signIn` | Sign in | تسجيل الدخول | כניסה |
| `hosted.localMarker.dismiss` | Dismiss | إغلاق | סגירה |

Arabic ran through `arabic-copy-pass` (checker clean, 8/8); not native-reviewed, so draft. Hebrew is a draft too (MUT-686 reviewer).

## Impact
Portal only (`src/hosted/shell`, a new `LocalMarker.tsx`, one i18n block, `events.json`). No API, no schema.

## QA scenarios (`qa/features/portal/*.yaml`, spec `@portal.local-marker.*`)
1. Signed out, after welcome: the marker shows on Home and Owed; Create account opens `/signup`.
2. Dismiss hides it; reload in the same session keeps it hidden; a new session shows it again.
3. Signed in: never shown.
4. Before any click, no request is made for the store page or sign-up.
5. Arabic: the bar is right to left, the × sits at the inline end.

## Open questions for Basel
- Marker on the phone-width layout: a bar above the bottom tab bar or under the top bar? Proposed: under the top bar, one line, the actions in a second row.
- Does «Get the phone app» go to a single smart link or two store buttons?

## As built (2026-12-11)
- Open questions taken at their proposed defaults: the bar sits under the top bar on every width (actions wrap to a second row on a phone); «Get the phone app» is one link to the website's get-the-app page (`__GET_APP_URL__`, MUT-1419), which picks the store, and is left out of a build without that page.
- The Settings entry is the You › Settings list (the old lone Sign in row), not the profile sheet: Create an account, Get the phone app, Sign in.
- Counting: signed out there is no consent to give (MUT-155 asks only signed in), so `local_marker_clicked {action, place}` goes the welcome's cookieless way (ADR-230), recorded as ADR-511. Contract 2.105.0.
- MUT-187's card lived in the retired free web app (/app, MUT-445); nothing in the portal to remove.
