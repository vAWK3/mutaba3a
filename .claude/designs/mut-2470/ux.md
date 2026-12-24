# MUT-2470 Groups become Events (epic MUT-1462): UX

epic-ops ux-architect, 2026-12-24. Inputs: `shape.md`, `research.md` (this folder), `../mut-1404/ux.md` + `wireframes-projects.html` (Projects, A chosen), `../mut-268-expense-groups-*` (the original groups screens), portal `src/hosted/components/groups/*` and `src/hosted/shell/SpecialCorner.tsx`, phone groups screens at tag `v0.14.1+51`, phone `special_sheet.dart` and `MColors` on `origin/mac-main`.
Wireframes: `wireframes-trips.html` (page title "Events"; A opens by default; B and C reachable; portal beside phone; ar/en, light/dark; Arabic word toggle مناسبة / فعالية).

**Name (Basel, MUT-2470 comment 21552, 2026-12-24): the object is an Event.** A trip is only the example: the name field's placeholder («رحلة إلى إسطنبول» / "Trip to Istanbul" / «טיול לאיסטנבול») and the guide's worked example. No explainer text. This replaces the Shape's "Trip" recommendation. Basel picks the Arabic word with the layout: **«مناسبة» (recommended)** or «فعالية». English is Event, Hebrew is אירוע (one value).

Model (planner, not reopened): an Event **is** today's expense group renamed (ADR-094: membership computed by date, minus "left out", plus "kept" marks; per currency, never summed; 200 per profile; 366 days max). Independent of Projects: one expense can be in a project (stored) and an event (by date).

Principle names: the ux-architect's nine (1 Starts where they are, 2 Nothing to set up, 3 Fewest decisions, 4 Survives interruptions, 5 Calm, 6 Feels physical, 7 Arabic first, 8 Says only what's needed, 9 Accessible) and Apple's (Purpose, Familiarity, Simplicity, Craft; feedback, wayfinding, grouping & mapping, spatial consistency, reduced motion).

---

## 1. Recommendation

**A, Events in their own place**, with «مناسبة».

- Two ways of collecting live in two places: Projects (by hand) and Events (by dates). The difference is carried by where things are and what the forms ask (a customer vs two dates), so no explainer is needed (8 Says only what's needed; Simplicity). B puts both rules on one screen and one form, which is the Shape's named risk.
- It is what Groups were. The phone restore from `v0.14.1+51` is a port with the fewest changes and the portal components already exist (Familiarity; cost).
- It borrows the one good part of C that already existed at the tag: the quiet ongoing-event row on Recent (no money), so day 2 in Amman starts where the person is (1 Starts where they are).
- Cost accepted: one more ✦ row on both surfaces.
- «مناسبة» over «فعالية»: «مناسبة» is the everyday Levantine word and covers a trip, a fair or a wedding; «فعالية» reads as an organised public activity (a fair yes, a family week no) (7 Arabic first).

## 2. The three alternatives (each whole on portal and phone)

| | A. Own place (recommended) | B. One list with projects | C. In the timeline |
|---|---|---|---|
| Thesis | Groups return as Events: own ✦ row, list, page | One "Projects and events" place, two sections, one New form with a type switch | Events are bands of days in Expenses / Recent; the list is secondary |
| Entry | ✦ Special › Events (portal, after Projects); ✦ sheet › Events (phone, after Projects); Recent's ongoing row | ✦ › Projects and events (replaces the Projects row) | Ongoing band at the top of Recent / Expenses; ✦ › Events stays as a second way |
| List | Sections Now and upcoming · Ended, bare rows | Section Events, section Projects | Expense timeline with bands; "All" on a band opens the plain list |
| New | Drawer / sheet: Name, From, To → offered expenses | One form: Event / Project switch at the top | Pick "Starts here" on a day header, "Ends here" on another → offered |
| Event page | Per-currency tabs, headline, ≈ line, By day, By category, Left out, Add from before | Same, plus the projects its expenses are in | The timeline scoped to the dates under one band header; categories and left out below |
| In a project too | Drawer: Project field; under it one line "Event · Amman fair · Leave out". Nothing on rows | Drawer section «ضمن» with two bare rows (project, event) | Row's muted second line shows the project; the band is the event |
| Best at | Clear rules, familiar, cheapest | Short ✦ sheet; one hub | Starts where they are |
| Costs | One more ✦ row | Two rules side by side; no product icon for the combined row; longest name | Biggest build (bands in two lists × two surfaces, range gesture, overlapping events); every list changes |
| Learns from | TravelSpend, Trail Wallet, Revolut (offered, not forced) | Xero projects + tracking (and its confusion) | Revolut trips in the feed, Apple Photos trips |

## 3. Information architecture (A)

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Event / Events | مناسبة / المناسبات (alt: فعالية / الفعاليات) | Event / Events | אירוע / אירועים | renames group (مجموعة / Group / קבוצה) |
| Dates | من · إلى | From · To | מ־ · עד | To optional (open up to 365 days, ADR-094) |
| Left out | مستبعدة | Left out | לא נכללו | mark on a dated expense |
| Added from before / after | (kept mark; no label of its own) | | | shows under "Before" / "After" sections |
| Statuses | الحالية والقادمة · انتهت | Now and upcoming · Ended | עכשיו ובקרוב · הסתיימו | upcoming rows say "Starts 18 Jan"; ongoing "Day 4 of 8" |

Where it lives:
- **Portal**: ✦ Special › Events (`TripIcon`, the row Groups had) after Projects → `/p/:id/events`, `/p/:id/events/:eventId`. The old `/expenses/groups*` paths redirect. Expense drawer: the existing "In groups" line (`InGroupsLine`) becomes the Event line under the Project field.
- **Phone**: ✦ sheet › Events (`MTripIcon`) after Projects → list → event screen; iPad list + detail split as at the tag. Recent: the ongoing-event row returns (name, "Day 4 of 8", count; no money). Correction sheet (expense detail): the Event line.
- **Links**: event page row → expense drawer; drawer Event line → event page; Project field → project page. An event page never lists projects in A (they are independent).
- **Icons**: all from the product set (`MTripIcon`/`TripIcon`, `MMatterIcon`, `MCalendarIcon`, `MOverflowIcon`, `MOfflineIcon`, `MErrorIcon`). B's combined row has no product icon: labelled empty slot. Empty-state art: `[D? still: empty Events]` for the moments pass.

## 4. Journey (A)

- **Before.** Nour is going to the Amman fair (9–12 Dec). On the portal or phone: ✦ › Events › New event. Name (placeholder «رحلة إلى إسطنبول»), From 9 Dec, To 12 Dec, Next. Nothing dated yet: Create (no offer step when there are no expenses in the range).
- **During.** Every expense logged on the phone on those days joins by its date, no picker (2 Nothing to set up). Recent shows "Amman fair · Day 2 of 4 · 5 expenses" at the top; one tap opens the event. No money on Recent (home rule).
- **After, made late.** Back on the 13th with nothing set up: New event, 9–12 Dec, Next → "9 expenses in these dates · JOD 626.90 · ₪ 189", all ticked. She unticks the Zalatimo sweets → "Add 8". The untick becomes a left-out mark, so a cash expense logged later for the 11th still joins (ADR-094).
- **Correcting.** Add from before → the flight booked on 2 Dec (₪ 1,260), Add, toast with Undo. On the page: JOD 604.90 (7) and ₪ 1,449 (2), never summed; ≈ ₪ 3,115 at the 12 Dec rate under JOD.
- **In a project too.** The stand printing (JOD 180, Al-Sharq Print) is on the Orbit Labs booth project. Its drawer shows the project field and "Event · Amman fair"; both figures count it.
- **Hundredth time.** Turkey family week on now; Dubai expo upcoming; last year's events under Ended. Success signal: opening an event again after its end date.

## 5. Flows (A; B and C differences in §2)

1. **New event** (portal drawer / phone sheet rising from the + in the list header): Name (required, 120; placeholder is an example, not a hint) · From (required) · To (optional). Next.
   - Expenses dated in the range → step 2 **Offered**: count + per currency, grouped by day, all ticked; tap a row to untick; primary "Add all" becomes "Add 8". Back keeps what was typed.
   - None → Create directly. Toast «أُنشئت «معرض عمّان»» · Undo; lands on the event page.
   - Errors inline: empty name; To before From; more than 366 days; 200 reached ("200 events is the limit").
2. **Leave out**: event page row menu (portal) / swipe (phone) / drawer Event line → Leave out. Leaves totals at once, appears under Left out · n; toast with Undo. Bring back from Left out.
3. **Add from before / after**: page action → drawer/sheet listing the 14 days before (scroll for after), ticks, Add n; toast with Undo. They show in a "Before" / "After" section on By day.
4. **Event page**: crumb Events ›; name; dates · days; actions Add from before, ⋯ (Edit, Delete; Undo). Currency tabs (one per currency, first = most entries); headline amount, count, ≈ line labelled with the rate date (hidden when FX fails). By day: day sections, bare rows, "Also ₪ 189" for other currencies that day. By category: bars per currency. Left out · n.
5. **Edit dates**: ⋯ › Edit. Shortening leaves marks as they are; expenses outside the new range drop out; toast with Undo.
6. **Delete**: ⋯ › Delete, no confirm, Undo toast. Expenses are untouched.

Edges: overlapping events (an expense on a shared day counts in both; no warning); open-ended event (To empty: "Ongoing", stops at 365 days, "Year reached"); edits on a second device (list refreshes on focus; 409 → reload notice); signed-out local mode (same routes over IndexedDB); expense redated out of range (drops out, a kept mark keeps it); multi-currency (one tab each).

## 6. State inventory

| Screen | States |
|---|---|
| ✦ row | shown; hidden for firm submitters (pending, §9) |
| Recent event row (phone) | none; one ongoing; starts tomorrow; several ongoing ("2 events now"); ended yesterday ("Ended Sat") for a day |
| Events list | loading (3 skeleton rows); empty (status + New event); Now and upcoming only; Ended only; both; offline (cached + "Offline"; a new one "Waiting to send"); error (one line + Retry) |
| New: dates | empty; name error; To before From; too long; limit; saving; save error (kept, Retry) |
| New: offered | n offered (all ticked); some unticked (count/amounts update live); none in range (step skipped); offline (offer from the expenses on the phone; created as "Waiting to send") |
| Event page | loading; upcoming (nothing dated yet: "Starts 18 Jan"); ongoing; ended; one / several currencies; FX unavailable (≈ line hidden); all left out ("Everything here is left out"); deleted on another device (back to list + toast); offline (cached, actions queued) |
| Add from before | candidates; none in 14 days ("Nothing in the 14 days before"); n ticked; saving; error (nothing changed, Retry) |
| Expense drawer Event line | none (no line); one event; two events (two lines); left out ("Left out · Bring back"); project + event |
| Firm submitter | no ✦ row, no Recent row, no figures (pending) |

## 7. Copy deck (A; B/C extras at the end). ar uses «مناسبة»; with «فعالية» swap the noun (both feminine, nothing else changes). Hebrew drafts for a Hebrew speaker's review.

| Key | ar | en | he |
|---|---|---|---|
| eventsTitle | المناسبات | Events | אירועים |
| eventNew | مناسبة جديدة | New event | אירוע חדש |
| eventsEmpty | لا مناسبات بعد | No events yet | אין אירועים עדיין |
| eventName | الاسم | Name | שם |
| eventNamePlaceholder | رحلة إلى إسطنبول | Trip to Istanbul | טיול לאיסטנבול |
| eventFrom / eventTo | من / إلى | From / To | מ־ / עד |
| eventNext | التالي | Next | הבא |
| eventOffered | {count} في هذه التواريخ | {count} in these dates | {count} בתאריכים האלה |
| eventAddAll / eventAddN | أضف الكل / أضف {n} | Add all / Add {n} | הוספת הכול / הוספת {n} |
| eventCreated | أُنشئت «{name}» | {name} created | «{name}» נוצר |
| eventsNow / eventsEnded | الحالية والقادمة / انتهت | Now and upcoming / Ended | עכשיו ובקרוב / הסתיימו |
| eventDayOf | اليوم {d} من {n} | Day {d} of {n} | יום {d} מתוך {n} |
| eventStarts | تبدأ {date} | Starts {date} | מתחיל ב־{date} |
| eventEndedOn | انتهت {weekday} | Ended {weekday} | הסתיים ב{weekday} |
| eventsNowMany | {n} مناسبات الآن | {n} events now | {n} אירועים עכשיו |
| eventDays | {n} أيام (plural rules as groupsDays) | {n} days | {n} ימים |
| eventByDay / eventByCategory | حسب اليوم / حسب التصنيف | By day / By category | לפי יום / לפי קטגוריה |
| eventDayN | اليوم {n} | Day {n} | יום {n} |
| eventBefore / eventAfter | قبل / بعد | Before / After | לפני / אחרי |
| eventAlso | وأيضًا {amount} | Also {amount} | וגם {amount} |
| eventApprox | ≈ {amount} بسعر {date} | ≈ {amount} at {date} rate | ≈ {amount} בשער של {date} |
| eventLeftOut | مستبعدة · {n} | Left out · {n} | לא נכללו · {n} |
| eventLeaveOut / eventBringBack | استبعاد / إرجاع | Leave out / Bring back | לא לכלול / החזרה |
| eventLeftOutSnack | استُبعد «{title}» | {title} left out | «{title}» לא נכלל |
| eventAddBefore | أضف من قبل | Add from before | הוספה מלפני |
| eventAddedSnack | أُضيف «{title}» | {title} added | «{title}» נוסף |
| eventNothingBefore | لا شيء في الأيام الـ14 السابقة | Nothing in the 14 days before | אין כלום ב־14 הימים שלפני |
| eventAllLeftOut | كل ما هنا مستبعد | Everything here is left out | הכול כאן לא נכלל |
| eventLine (drawer) | المناسبة · {name} | Event · {name} | אירוע · {name} |
| eventDeleted | حُذفت هذه المناسبة | This event was deleted | האירוע נמחק |
| eventsLoadFailed | تعذّر تحميل مناسباتك. | Couldn’t load your events. | לא ניתן לטעון את האירועים. |
| eventWaiting | بانتظار الإرسال | Waiting to send | ממתין לשליחה |
| eventErrName | اكتب اسمًا | Add a name | צריך שם |
| eventErrOrder | «إلى» قبل «من» | To is before From | «עד» לפני «מ־» |
| eventErrLong | سنة على الأكثر | One year at most | שנה לכל היותר |
| eventErrLimit | الحد 200 مناسبة | 200 events is the limit | המגבלה היא 200 אירועים |
| undo / retry | تراجع / أعد المحاولة | Undo / Retry | ביטול / ניסיון חוזר |
| B: combo row | المشاريع والمناسبات | Projects and events | פרויקטים ואירועים |
| B: drawer section | ضمن | In | נכלל ב־ |
| C: range | تبدأ هنا / تنتهي هنا | Starts here / Ends here | מתחיל כאן / מסתיים כאן |

Glossary row (Confluence MTB3A glossary 33849346): Event = مناسبة (or the pick) = אירוע; "replaces Group (مجموعة)"; "joins by date; Project joins by hand".

## 8. Decisions (principle named)

1. **Dates make the event, the range is offered, not forced** (2 Nothing to set up; 3 Fewest decisions: one screen, all ticked, untick the odd one). Revolut, Expensify.
2. **Unticking writes a left-out mark, not a narrower rule**: later cash expenses on those days still join (4 Survives interruptions).
3. **Per currency, tabs, never summed; ≈ line labelled with its rate date** (Responsibility; ADR-094/095).
4. **By day is the body, categories second** (Trail Wallet, TravelSpend; grouping & mapping). Bare rows in day sections, no per-row chips (Basel: sectioned, no clutter).
5. **No money on Recent's event row** (home rule; 5 Calm).
6. **Project and event shown only in the drawer, not on rows** (8; Basel's no per-row chips). C's muted second line is the exception it tests.
7. **No confirms; Undo toasts** for create, leave out, add, delete (3; feedback).
8. **Sheets rise from their trigger** (+ in the list header, the row being swiped), haptic on mark, reduced motion = crossfade (6 Feels physical; spatial consistency). Moments pass decides the rest.
9. **Placeholder is the only example** ("Trip to Istanbul"); no hint lines anywhere (8; Basel 21552).
10. **Arabic first**: «مناسبة», Levantine months (كانون الأول), Latin digits in mono isolated spans, Sat-first weeks (7).
11. **44pt rows, VoiceOver reads "Amman fair, JOD 604.90, 7 expenses, and ₪ 1,449"** as `groupHeadlineSemantics` did (9).

apple-design judgement of the three: A wins on Simplicity and Familiarity and wayfinding (one place per rule). B fails grouping & mapping: one list, one form, two behaviours that look alike. C is the strongest on Purpose/1 Starts where they are, but its craft cost is high and it changes every person's main list (Calm).

## 9. Product questions beyond the name

1. **Firm submitters**: hide Events like Projects (P-a precedent), or let a submitter see their own work trips? Recommended: hide in v1, same as Projects.
2. **Recent's ongoing-event row on the phone** (existed at `v0.14.1+51`): bring it back? Recommended: yes, no money.
3. **Capture's "joins {event}" line** (`captureJoinsGroup` at the tag) on event days: keep? Recommended: keep, one quiet line under the date, nothing to tap.

Notes for the planner (not for Basel):
- Analytics: with the object called Event, `trip_created` / `trip_viewed` / `trip_entry_marked` read oddly but `event_*` collides with the analytics word itself. Suggest keeping `trip_*` names internally (or `occasion_*`) and `more_item_opened {item: events}`. Today `SpecialCorner` maps Projects to `groups`; the new row needs its own value.
- Portal routes: `/p/:id/events*` with redirects from `/expenses/groups*` (the Projects plan had them redirect to projects; with no migration they must go to events instead).
- Hebrew: אירוע also means calendar event in iOS; acceptable as Basel chose, but avoid it in any calendar-export copy later.

## 10. A, refined (planner, after Basel's pick, 2026-12-24 04:39)

**Picked:** A (Events in their own place) and «مناسبة» / Event / אירוע. B, C and the word toggle in the wireframe page are kept only as a record. §9's questions are settled as groups behave today: firm submitters see no Events; Recent's ongoing-event row comes back with no money on it; Capture keeps one quiet "joins {event}" line on event days.

**apple-design pass on A (fixed here; the builders follow this section where it differs):**
1. *Feedback / honesty.* Offline writes are **not queued** (groups design D7, ADR-094 writes are never queued): new event, leave out, add and delete offline say offline and change nothing. "Waiting to send" (`eventWaiting`) is dropped; the list still shows the cached copy and "Offline".
2. *Fewest decisions.* The offered step shows only when the range already has expenses. It lists them grouped by day, all ticked, and the primary button counts them ("Add 8"). Unticked expenses are written as left-out marks right after the create, one call each (ADR-095 kept: no batch route).
3. *Calm.* Recent's "ended yesterday" state is dropped: the row shows only while an event is ongoing, or starts tomorrow.
4. *Discoverability.* On the phone, Leave out is a swipe and also the action on the expense's Event line, so it never relies on the swipe alone. The portal uses the row menu and the drawer line.
5. *Copy.* No full stop on one-line statuses: `eventsLoadFailed` = «تعذّر تحميل المناسبات» / "Couldn't load events" / «לא ניתן לטעון את האירועים». Everything else as §7, without the B/C rows.
6. *Wayfinding.* The ✦ order is Projects, then Events. With `projects_v2` off, Events sits where Groups was.
7. *Reduced motion.* Sheets crossfade, and rows that leave collapse instantly.

**Changes that alter what Basel picked:** none. Items 1 to 7 are states and copy inside A.

**Moments (kept small, reusing what exists; no Claude Design brief):**
| Moment | Covered by |
|---|---|
| ✦ row and list icon | `MTripIcon` (phone) / `TripIcon` (portal), already in the custom set |
| Empty Events list | Text and New event only, no art (groups had none) |
| Leave out / bring back / add | Groups' existing `HapticFeedback.selectionClick()` (`group_day_rows.dart` at `v0.14.1+51`); none on the portal |
| Event created | The existing success toast with Undo; no haptic beyond the platform's |
| Sound | None |
Nothing waits for Claude Design.

**Built side by side.** MUT-2472 (portal) and MUT-2473 (phone) each need only the server (merged, 6527d9f3e) and the copy deck above. Neither waits for the other.
