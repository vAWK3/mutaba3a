# MUT-1362 UX: the same expense saved in two of my profiles

ux-architect (Sonnet), 2026-12-11. Wireframes: `wireframes.html` (A/B/C switch, ar/en/he, light/dark, 7 states, desktop 1180, phone 390x844, iPad 820pt, plus the MUT-1444 chip surface). Inputs: `research.md`, `plan.md`, `triage-inbox/ux.md` (layout A, not re-opened), `mut-1055/ux.md` + `copy-deck.md`. All copy is draft until Basel or a native reviewer approves (`docs/i18n/arabic-copy.md`).

## 1. Settled, not re-asked

- Upload warning = the "Also in {profile}" chip on a To review row (MUT-1444). Action Open. Drawer banner with Keep here (= confirm) and Remove (Undo). Name of the other profile only, never amounts.
- R8 in Books check: receipt pair by same file = EXACT; expense pair by currency + amount + at most 3 days + similar vendor = SUGGESTED. Actions Keep in {profile} (deletes the other copy, 30-day Undo) and Both are right (dismissed in both profiles). Own profiles only. Shows in both profiles' reports. Never in Fix all. Basel's own existing pair is not auto-fixed.

## 2. Information architecture and names

| Object | ar | en | he | Where |
|---|---|---|---|---|
| Profile | الملف / الملفّات (portal `ar.json` `profile`: «الملف») | Profile | פרופיל | the word already used everywhere |
| Rule group (R8) | في ملفّين | In two profiles | בשני פרופילים | a group in the Books check report, after R6's group |
| Chip on a To review row | موجود أيضًا في {p} | Also in {p} | קיים גם ב{p} | `triage-inbox` chip.alsoIn (unchanged) |
| Pair | الاثنان / النسختان | the two copies | שני העותקים | never named in UI beyond the two sides |

Entry points: (1) the chip on To review, at upload; (2) the Books check batch banner (MUT-1061 run) and the nav count, which include R8; (3) the report group "In two profiles". Both profiles' reports carry the same finding (same key), so the person finds it from whichever profile they are in. Nothing new in navigation.

Arabic collision to decide (flag for Basel): in `ar.json` the profile is «الملف» and the existing Books check cause R1 is «الملف نفسه» (same file). On an R8 row «الملف نفسه» next to a profile name reads as "same profile". The deck uses «الإيصال نفسه» for the R8 receipt cause and «في ملفّين» for the group (profile, dual). The research proposal «الملف نفسه في ملفّين» is dropped for that reason.

## 3. Journey

First time (the pilot accountant-minded owner, Sami, with «مكتب سامي» and «شخصي»): scans a stack of receipts into the office profile; one is a Shufersal receipt already in «شخصي». The row in To review reads "Also in شخصي", action Open. He opens, sees the banner, taps Keep here (confirms) or Remove. If he does not notice, the batch banner arrives (R8 in the count) and the report group "In two profiles" carries the pair. In the report he sees both copies and picks the survivor. At month close he finds nothing.

Hundredth time: the chip appears seconds after the upload (hash lands late), he removes with one tap, Undo for 6 s. Almost never opens the report group.

Cross-surface: phone share sheet and email forward land in To review (chip); portal and iPad do the same. The report is on all three.

## 4. Flows (the open part: R8 row; A/B/C differ only in how a pair is drawn and where Keep in lives)

Shared by all three:
1. Open Books check (banner, nav count or the report). Group "In two profiles", count in the header.
2. Each pair shows: grade chip (Exact / Possible), cause (Same file | Same amount, close dates), this side in full (vendor, amount, date, file), the other side by profile name and kind plus file name only for a receipt pair. For an expense pair the other side shows the profile and "Expense" and nothing else (amount equals by construction; vendor and date never shown).
3. Choose: Keep in {profile} (the survivor is named) or Both are right.
4. Row collapses in place on the toggle spring, toast "Copy in {p} deleted · Undo" (6 s, pauses on hover/focus/VoiceOver). Undo puts the row back where it was and restores the deleted copy in the other profile.
5. Both are right: toast "Dismissed · Undo"; the finding is gone from both profiles' reports; Restore lives in the dismissed list.

Edges
- **Other side deleted meanwhile (stale):** the row shows "No longer applies" and Refresh; actions gone; the next run hides it (assertFresh). No error tone.
- **Caller owns only one of the two profiles:** plan decision 5 requires ownership of both for any delete, so the row shows no Keep in at all, only Both are right (and the other side's name). Flag: the brief said "no Keep in other" only; Keep here also deletes in the other profile, so it is withheld too. If Basel wants "Keep in other" kept (deleting only this profile's copy needs only this profile), the server rule changes from "both" to "the side being deleted"; say so before MUT-1364.
- **Free plan:** group header with count and "On paid plans" plus See plans. No rows (counts only, as the rest of the report). The To review chip is not gated.
- **Offline:** banner "Offline"; every action disabled, rows still readable. Chip and drawer: Keep here is queued like any confirm; Remove waits (it deletes).
- **Empty:** "Nothing across profiles" with the Books check icon placeholder; the group is hidden when the report has other findings.
- **A third profile:** three profiles holding one file = three pairs; each pair is its own row (plan decision 4).
- **Closed month on the other side / bill-posted:** the server refuses; the row shows "Changed since the check" with Refresh (existing `BOOKS_CHECK_STALE` copy), never a half delete.
- **Interruption:** actions are single taps, no draft. C holds picked choices in memory until Apply; leaving the page drops them (nothing destructive pending).

## 5. State inventory

| Surface | States |
|---|---|
| Report group (portal, phone, iPad) | default pairs · empty · free (count only) · offline (disabled) · stale row · one-owner row (no Keep in) · applied (toast with Undo) · undone |
| Pair (A card, B row, C row) | exact · possible · receipt pair · expense pair · selected (iPad) · menu open (B) · choice picked (C) · collapsing |
| To review row (MUT-1444) | chip + Open · hash not stored yet (no chip, appears on next fetch) |
| Drawer / sheet | banner "Also in {p}" · Keep here · Remove · removed (toast + Undo) |

## 6. The three alternatives

| | A · Pair card | B · One row | C · "In two profiles" group with Apply |
|---|---|---|---|
| Thesis | Show both copies, name the survivor on its own button | One obvious move, the rest one tap away | Treat the pairs as one list to settle, then apply once |
| Where Keep in lives | on each side of the card, label carries the profile name | primary = Keep here; menu holds Keep in {other} and Both are right | two-way segmented per pair (profile names), then one Apply at the group foot |
| Both are right | quiet link under the card | in the menu | quiet link on the row |
| Best at | no wrong-profile deletes; trust in a cross-boundary delete; works the same on phone | speed; same anatomy as R1-R7 rows; shortest report | many pairs at once (Basel's existing pair, a double scan, a batch) |
| Costs | tallest; one pair per screenful on a phone; two big buttons | the destructive default (deletes the other profile's copy) is the unlabelled side; Keep in {other} is a tap deeper | two taps per pair; one Undo for the batch is coarser than the server's per-finding undo; Apply on a phone needs a pinned foot |
| Learns from | Expensify "Keep selected" with the survivor named; Apple Photos Merge (show which survives); Dext side-by-side compare | Zoho "Resolve now" (one primary + dismiss); Hubdoc (trash or not a duplicate) | Dext review queue; QuickBooks match lists with one Accept |
| Desktop | cards stacked, no detail pane | rows with inline actions | rows with segmented, sticky Apply foot |
| Phone | two side-by-side panels, full-width 44pt buttons under each | primary full width + overflow button; menu as a bottom sheet | segmented under the line, Apply pinned above the tab bar |
| iPad (list | detail from 700pt) | list of pairs, detail is the card | list of pairs, detail is the row with its menu | list of pairs, detail is the row; Apply at the list foot |

### Recommendation: A

Pairs across two profiles are rare, the action deletes a record in a different set of books with tax consequences, and the person's real question is "which profile is this right in?". A answers it on the screen: both profile names, both buttons named after the survivor. Principle: Fewest decisions without hidden ones, and Undo instead of "are you sure" only works when the person knows what they tapped (Apple "Spatial consistency", Expensify). Cost accepted: height, which matters little at a handful of pairs. B is the fallback if Basel prefers scan speed; C is the right shape only if batch pairs turn out common (read `books_check_finding_applied` rule r8 and R8 count per owner after release).

## 7. Copy deck (draft)

| Key | ar | en | he |
|---|---|---|---|
| r8.group | في ملفّين | In two profiles | בשני פרופילים |
| r8.exact / poss | تامة / محتملة | Exact / Possible | מדויקת / אפשרית |
| r8.causeReceipt | الإيصال نفسه | Same file | אותו קובץ |
| r8.causeExpense | المبلغ نفسه وتاريخ متقارب | Same amount, close dates | אותו סכום, תאריכים קרובים |
| r8.here (side tag) | هذا الملف | This profile | הפרופיל הזה |
| r8.keepIn | أبقِه في {p} | Keep in {p} | להשאיר ב{p} |
| r8.keepInLabel (C) | أبقِه في | Keep in | להשאיר ב |
| r8.keepHere (B primary) | أبقِه هنا | Keep here | להשאיר כאן |
| r8.both | الاثنان صحيحان | Both are right | שניהם נכונים |
| r8.apply / applyN (C) | طبّق / طبّق · {n} | Apply / Apply · {n} | החל / החל · {n} |
| r8.toastKept | حُذفت النسخة في {p} | Copy in {p} deleted | העותק ב{p} נמחק |
| r8.toastN (C) | طُبّقت {n} | {n} applied | {n} הוחלו |
| r8.toastBoth | تم التجاهل | Dismissed | הוסתר |
| r8.stale | لم يعد قائمًا | No longer applies | כבר לא רלוונטי |
| r8.empty | لا شيء بين الملفّات | Nothing across profiles | אין כפילויות בין פרופילים |
| r8.paid / seePlans | في برامج الاشتراك المدفوعة / اعرض البرامج | On paid plans / See plans | במסלולים בתשלום / לצפייה במסלולים |
| chip.alsoIn | موجود أيضًا في {p} | Also in {p} | קיים גם ב{p} |
| row.open | افتح | Open | פתח |
| drawer.keepHere | أبقِه هنا | Keep here | להשאיר כאן |
| drawer.remove | احذفه | Remove | הסר |
| undo / offline | تراجع / لا اتصال | Undo / Offline | ביטול / אין חיבור |

Reused from MUT-1055: undo, offline, paidOnly, seePlans, exact, possible. Hebrew «שניהם נכונים», «להשאיר» match research; Arabic «أبقِه في» matches the existing «أبقِه هنا». «احذفه» for Remove needs a check against the portal's existing delete verb.

Icons (names from `src/components/icons/generated`, drawn by Claude Design, not here): ReceiptIcon, ExpenseIcon, OverflowIcon, OfflineIcon, BooksCheckIcon (empty state). No icon is missing from the set.

## 8. Decisions

1. **The survivor is named by its profile** (A, and in C's segmented) — Spatial consistency, Fewest decisions; Expensify. Avoids "Keep here" meaning two different profiles depending on where you read the report.
2. **Other side: name, kind and file name only** — decided; keeps the privacy line Xero draws.
3. **One finding in both profiles, dismissed in both** — Calm; Xero users hate flags that come back.
4. **No Fix all for R8, no automatic delete** — decided; Agency: a delete in another set of books is always a person's tap, with Undo.
5. **Chip is the upload warning, not a dialog** — Starts where they already are; Dext keeps the suspect in "To review".
6. **Free plan sees a count and "On paid plans"** — consistent with the rest of Books check; chip not gated.
7. **iPad uses the list | detail pattern of MUT-966 from 700pt**, the detail being the alternative's own component, so nothing is designed twice.
8. **Toast Undo 6 s, timer pauses on hover, focus and VoiceOver** — as MUT-1055 section 3.11.

## 9. apple-design pass (findings, each with its principle)

| # | Principle | Finding | Build note |
|---|---|---|---|
| 1 | Feedback: completion | An applied row vanishes and the list jumps. | Collapse in place on the toggle spring, counts update the same frame, then the toast. |
| 2 | Spatial consistency | Undo must return the row to its place in both profiles' reports. | Re-expand at the old index; the other profile's report refetches. |
| 3 | Thumb reach | A's two buttons sit mid-card on a phone. | 44pt full-width under each panel; the card scrolls under the tab bar. |
| 4 | Dynamic Type | A's side-by-side panels do not fit at large sizes. | Stack the two sides at 200% text or under 360pt. |
| 5 | Interruptibility | A second tap during collapse. | Retarget; the toast never covers an action. |
| 6 | Reduced motion | Collapse and toast enter. | Opacity only. |

## 10. Handoff to the moments designer

Placeholders: still for the empty state (BooksCheckIcon context); no motion beyond the row collapse and toast; haptic: light success on Keep in / Both are right, same frame as the collapse. Nothing needs a sound.

## 11. Telemetry (from plan.md)

`review_also_in_opened`, `books_check_finding_applied` with rule r8 and `keep_side`, `_dismissed` r8. Under A, `keep_side` is read directly from the tapped button.
