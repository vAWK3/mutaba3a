# MUT-2321 UX refined: A + C (for MUT-2324 portal, MUT-2325 phone)

ux-architect (epic-ops), 2026-12-22, after Basel's pick. Builds on `ux.md` (the three alternatives), `copy-deck.md` (§2 and §8 approved, with st2 "Final reminder" and autoStartHelp removed), `plan.md` and the merged server (`server/src/routes/collections.ts`, `server/src/home/sources/collections.ts`). Wireframe: `wireframes-refined.html` (one alternative, portal 1180 px beside the phone 390×844, ar/en/he, light/dark; State switch: Normal, Dismissed today, Nothing due, Offline, Reminders-only customer, Not started; jump to the five seeded customers and a 09:00 push). Tested in jsdom: 3 languages × 2 themes × 6 states, every jump and log/file toggle in each (36 combinations), directed flows, and 15,000 random clicks. No script error, no blank frame, no `undefined`/`NaN`/`[object Object]` in text or labels. Script: one IIFE, storage in try/catch, no `alert`/`confirm`, no risky globals.

## Basel's answers (2026-12-22), as applied

1. **A + C.** A = the due step is a To-do row with one-tap Send. C = the chase card (track, next step, log, file). A is dismissable and shows at most once a day; this holds on the phone and on the portal.
2. **Steps start only when someone turns them on for a customer.** That is one tap from the late row (To collect, Late to pay) or from the customer page. The business switch "Start automatically for every late customer" stays, off by default.
3. **Level per customer:** Reminders only (friendly + firm) or Escalate (on to final + pre-legal). It is set on the chase card. Server ticket MUT-2338.
4. **Push B:** one a day at 09:00, a count only, never in quiet hours (MUT-2339). Tapping it opens Home's To-do item.
5. **Days 3/10/21/35.** An accepted quote counts as the signed agreement, and an issued tax invoice alone counts as proof of service.
6. **Copy deck §2 and §8 approved.** Every other string is listed under "NEW strings" below.

Basel's words settle all of the planner's decisions. None breaks a memory rule, with one exception that I handle and record (decision R4: the (i) on the level control).

---

## 1. IA delta (from `ux.md` §1)

| Surface | Before (ux.md, A or C) | Now (A + C) |
|---|---|---|
| Home › Needs you | A: due steps were rows in **Late to pay**. C: a "Reminders to send · n" line opened a queue. | **One grouped item, "Reminders to send"** (`toSend`) with its count and a ✕. It has a row per due customer: name, mini track, stage · Today (or date), and **Send**. Tapping the row opens that customer's **chase card**. **Late to pay** (W1, as built) now lists only late customers with **no run**: "Remind in steps" (text button) and Remind (W1). **Collection file ready · n** stays as its own line (owners). |
| Income › To collect row | A: a stage line + Send. C: a mini track + Open. | Mini track (2 or 4 dots) + stage · Today/date in one secondary line. The action is **Send** when a step is due, **Remind in steps** + Remind when there is no run, and **Open ›** (chase card drawer) otherwise. |
| Customer page | A: separate Steps / Log / File sections. C: the card. | Its collection area **is the chase card**: Reminder steps header (+ "Steps for every customer" for owners), **level** (Reminders only \| Escalate, with (i)), **track** (4 nodes, or 2 on Reminders only), **next-step box**, Pause and Log contact, **Contact log** (folded, with a count), **Collection file** (Israeli business profile + Escalate only; folded until the final reminder is sent). |
| Chase card elsewhere | C: a drawer from the row. | The **same card** as a portal drawer (560 px, `?chase=<customerId>:<currency>`) and a phone full sheet. It opens from a Home item row or a To collect "Open ›", with a "Customer page ›" link. Send swaps the drawer body to the Remind pane (DESIGN.md "panes inside a drawer"). Back returns to the card. |
| Push | none | MUT-2339: 09:00, count only. Tapping it opens Home at the item. |
| Remind sheet (W1) | A: had a "Remind in steps" switch. | **Switch removed.** Starting runs lives on the row and the card (see Changed list). |

Entity home (memory rule): the **customer page** is the home of the steps, the log and the file. Home carries two things only: the daily to-do (required work, dismissable) and the one calm file count.

## 2. Flows

### F1 Turn steps on (with level)
1. **From a row** (Home Late to pay, To collect): tap **Remind in steps**. The run starts at the default level, **Reminders only** (*pending Basel*, R1).
   - If the friendly step is already due (it usually is: due + 3 days has passed), the **Remind sheet/drawer opens at the friendly step** with no extra tap.
   - Otherwise the toast reads "Steps started for {name}" with Undo.
2. **From the customer page / chase card** (not started): the level control shows, preset to Reminders only. Tap **Remind in steps**. The run starts at the chosen level, and the friendly sheet opens if due.
3. **Closing the sheet without sending** leaves the run on. The step stays in To-do and on the row.
4. **Undo:**
   - toast Undo (not-due case) turns the run off again;
   - in the due case, Stop in the Pause pane ends it (with Undo).
5. **Edges:**
   - Personal profile: not offered.
   - Accountant: read-only card with no buttons.
   - Bookkeeper: can start, at the default level only. The level control shows as plain text.
   - Offline: portal disabled; phone queues it (`pending`).
   - No mobile (Samer): WhatsApp reads "Add mobile number", a field opens, and the number saves on send (W1).
   - Two currencies: one run each. The level is per customer and applies to both.

### F2 Send from To-do (the core)
1. Home › Reminders to send › **Send** on a row opens the W1 Remind drawer (portal) or sheet (phone) set to that row's stage:
   - title "{stage} · {name}";
   - "Step n of N · amount · N days late";
   - the late documents;
   - the message in the customer's language (ع/EN/עב);
   - the statement + How to pay link.
2. Channels:
   - WhatsApp · Mail · Copy, plus **Print letter** at the final and pre-legal steps (from the card's next-step box, Print letter opens the same pane with Print letter as the primary);
   - **I called instead** (opens Log contact with Call preset; saving records the step as channel phone_call).
3. The tap records the step. The toast reads "Recorded · {stage} · {name}" with Undo, and the row **leaves the item** [D2]. When the last row leaves, the item collapses. That collapse is not a dismissal: due steps appearing later the same day show again.
4. **Tapping the row itself** (not Send) opens the **chase card**. Send there does the same thing; Back returns to the card.
5. **Edges:**
   - Pre-legal shows the `[lawyer text]` placeholder (MUT-2326).
   - Phone offline: sending works and the log row shows `pending`.
   - Portal offline: banner, and channels disabled.
   - Two devices: the server is idempotent per (customer, currency, stage). The second device drops the row on its next load.
   - More due than `homeDailyCap` (5): oldest first; the rest appear next day. Their To collect rows still show Send today.

### F2b Dismiss for today
1. The ✕ on the item (icon `close` from our set; label and tooltip "Hide until tomorrow"; 44 pt) hides the item **until the next day in the profile's timezone**, for **this person on this profile**, on **every device** (server-held).
2. Toast: "Hidden until tomorrow" + Undo. Undo deletes the dismissal [D1 reverses].
3. Not dismissed means the item shows every time Home opens that day. The next day it shows again if steps are still due. New due steps later the same day **do not** bring a dismissed item back.
4. After a dismissal, the due steps can still be reached from To collect rows (stage · Today + Send) and customer pages. Nothing else on Home changes.
5. **Offline:**
   - portal: ✕ disabled with the "Needs a connection" tooltip;
   - phone: hides at once and queues the call (`pending` in the toast).
6. **Push:** no push that day if the person dismissed before 09:00. A push already shown that is tapped after a dismissal opens Home without the item.
7. **The file line does not share the dismissal (decision R2).** "Collection file ready · n" is the file's single calm Home count (entity-home rule). It is owner-only, appears rarely, and goes away when the owner acts: Download, Close file, or the API's case dismiss. A daily ✕ on it would turn a rare decision into a daily chore, and hiding it with the reminders would bury the one moment the owner must decide on a lawyer. It also never nags: it has no push and no badge.

### F3 Pause, resume, stop, level
1. **Pause:**
   - The Pause pane has reason chips. Promised to pay adds date chips.
   - Next-step box: "Paused until {date}" (or "Paused · {reason}") with **Resume**.
   - A promise date resumes the run by itself on the day after.
   - Toast with Undo.
2. **Stop:** "Stop steps for {name}" (danger text in the Pause pane) ends the run, with Undo.
3. **Level (owners and co-owners):**
   - The segmented control changes in place. The track morphs between 2 and 4 nodes, and the file folds in or out [D3].
   - No toast and no confirm: it is reversible with one tap and deletes nothing.
   - **Escalate → Reminders only, before the final is sent:** the run continues with friendly and firm. After both are sent it is "All steps sent" and nothing is due. The run stays active, so raising the level later continues it.
   - **Escalate → Reminders only, after the final is sent (Rami):** nothing further is due. The track shows the 2 reminder nodes, both done; the final reminder stays in the contact log. The file hides (evidence is kept, not deleted), and the Home file line drops this customer.
   - **Reminders only → Escalate after "All steps sent":** the final reminder's day is `max(anchor + 21, firm sent + 7)`, outside quiet hours. If that day has passed, it is **due now**: the next-step box shows Send, and the step joins Home's item on the next load (unless dismissed today; then it shows tomorrow). If the final was already sent before a lowering, the next step is pre-legal, computed the same way.
   - Raising while paused stays paused, and the dates are shown.
   - Changing the level on a closed file is not offered; Reopen first.
4. **Roles:**
   - The bookkeeper starts, sends, logs, pauses, resumes and stops. The server's `canIssueOn` allows all of these, and someone on the phone who hears "Thursday" needs Pause.
   - Level and all file actions: owners and co-owners.
   - Accountant: reads everything, with no buttons.

### F4 Log contact
- Kind chips: Call, Meeting, Registered letter, Other. When: now, in 24-hour time, editable. Outcome: No promise or Promised to pay, with date chips (a promise pauses the run).
- "I called instead" saves the due step as a call.
- No free text.
- Offline: the phone queues it; on the portal, Save is disabled.

### F5 Collection file
1. **Shown only on Israeli business profiles with level Escalate.**
   - It is folded ("Collection file ▾" plus a "N missing" chip) until the final reminder is sent, then it opens [D4].
   - The checklist (agreement / proof / attempts / pre-legal) shows sources:
     - "Quote 0012 · accepted · …": an accepted quote is the agreement;
     - "Tax invoice 0041": an issued tax invoice is the proof;
     - pre-legal "Sent … · Ready from …" while its 30 days run;
     - postal receipt as a sub-row when a letter was printed.
2. Owners: Attach, Download file (primary when Ready, never blocked), Add a paper, Close file (in-place confirm, Undo). Others read.
3. Home "Collection file ready · n": owners, Escalate runs with every step sent and the file Ready. It opens the customer page at the file.

### F6 Settings (owners)
- "Steps for every customer" (from the card header) opens a pane:
  - four rows "{n days} after the due date" with ± steppers (3/10/21/35, data);
  - **Start automatically for every late customer** (switch, off; no (i), per the approved deck);
  - the `[lawyer data]` placeholder.
- Auto-started runs use the default level (Reminders only).
- The settings pane does not offer a business-wide default level (R1 keeps it as data).

## 3. State inventory

| Surface | States (portal desktop, phone; iPad = phone build at regular width, card as a 560 pt side sheet) |
|---|---|
| Home · Reminders to send | rows (1 to `homeDailyCap`), oldest due first, each with name · mini track · stage · Today/date · Send; the count beside the title; ✕. **Dismissed today**: not drawn. **Nothing due**: not drawn. **Offline**: portal ✕ and Send disabled (the drawer explains); phone works, with pending. **Push-opened**: scrolled into view, rows flash once [D5]. **Accountant**: not shown (the Home source serves senders only). **Bookkeeper**: shown. |
| Home · Late to pay (W1) | rows for late customers with no run: days late, **Remind in steps**, Remind. None: not drawn. Paused or running customers: never here (T7). |
| Home · Collection file ready · n | owners; none: not drawn; independent of the ✕. |
| To collect row | due (mini track + butter "stage · Today" + Send); upcoming (track + stage · date + Open ›); paused (track + pause icon + "Paused until …" + Open ›); all sent (track only + Open ›); all sent with file (track + "Collection file · Ready" or "· N missing" chip + Open ›); not started (Remind in steps + Remind); file closed ("File closed"); pending icon after an offline send. |
| Chase card | **not started** (level preset + Remind in steps + "First: Friendly reminder · Today/date"); **due** (stage + Today + Send [+ Print letter at final and pre-legal] + I called instead); **upcoming** (stage + "From {date}"); **paused** (Paused until/· reason + Resume); **all sent** (All steps sent); **closed** (File closed + Reopen); level Reminders only (2 nodes) or Escalate (4); owner (level segmented + (i), settings link, file actions) or bookkeeper (level as text) or accountant (no buttons); offline (portal: level, Send, Pause, Resume, Close disabled; phone: queued). |
| Contact log | folded with count; open; empty "No contact yet"; rows: step, reminder, call, meeting, registered letter, other; by a bookkeeper; promise line; pending. |
| Collection file | hidden (non-IL, Reminders only, not started, closed); folded "N missing"; open (met / missing + Attach / waiting "Ready from"); postal sub-row; other papers; Ready; Downloaded line; close confirm. |
| Remind pane | default; language switched; editing (phone); no mobile → field; no email; letter-primary (from Print letter); pre-legal lawyer placeholder; offline; recorded toast + Undo; WhatsApp hand-off (phone). |
| Pause / Log / Attach / Download / Settings panes | as `ux.md` §4, with visible field labels dropped where the chips name themselves (labels kept as group a11y names). |
| Push (phone) | one a day at 09:00 profile time, count only, never in quiet hours, none when dismissed or nothing due; tap → Home at the item. |

## 4. /apple-design pass (each finding names its principle)

1. **Spatial consistency.**
   - The chase card drawer enters from the inline end and leaves the same way; on the phone the sheet rises from the bottom and returns there.
   - Send inside the card **swaps the pane** rather than stacking a drawer on a drawer, so Back retraces the path.
   - The dismissed item collapses upward in place and Undo restores it along the same path [D1].
2. **Interruptibility.** The collapse and the sheet drag are springs from the current value. A ✕ followed fast by Undo reverses mid-flight instead of finishing first. The sheet follows the finger and its release uses velocity projection (DESIGN drawer spring).
3. **Response.** Send, ✕, Remind in steps and the segments use `press` (pointer-down feedback). The level morph starts on the press frame, not after the server answers: it is optimistic, and rolls back with an error toast on failure.
4. **Agency / forgiveness.**
   - ✕, Send, Pause, Stop and start all have Undo, so nothing asks "are you sure?".
   - Only Close file confirms in place (it ends the run and is the one consequential act).
   - A level change needs neither a confirm nor Undo, because it is its own reverse.
5. **Simplicity.** One grouped item instead of a card per customer (and the "at most 3 of a type" Home cap no longer splits it). Each row has one action; tapping the row is the second path. The stage shows as dots plus one line, never a chip per row (no-clutter).
6. **Familiarity.**
   - The ✕ wording copies the shipped W1 pattern ("Hide until next week" / "Hidden until next week" → "Hide until tomorrow" / "Hidden until tomorrow").
   - A two-way choice is a segmented control, as everywhere in the app.
   - The card's track reads like order tracking (Wallet), which `research.md` cites.
7. **Feedback (status, completion).**
   - Completion: the row leaves, the node fills [D2] and the toast names the stage and the customer.
   - Status: "Today" in butter ink only when action is due; sent steps are plain ✓ (status only when wrong).
   - No haptic on dismiss. A light one on a recorded send is for the moments-designer to decide (utility).
8. **Wayfinding.** Every chase card has "Customer page ›". The customer page carries the same card, so Home → card → page never loses context. Escape closes a pane before the drawer.
9. **Accessibility.**
   - The mini track is `role="img"` named "Step 2 of 4 · Firm reminder". Each item row's button is named "{name} · {stage} · {Today}".
   - Dots never carry meaning by colour alone (✓ and the stage word go with them). ✕ and Send are 44 pt.
   - At large Dynamic Type the row wraps: name, then stage line, then Send below.
   - Reduced motion: the collapse, morph and unfold become a 150 ms cross-fade.
10. **Purpose / calm.** One push a day, counts only. The item is the only daily surface and the person can silence it for the day. The file line appears only when a decision is ripe.
11. **Flexibility.** iPad: the phone build at regular width, the item in Home's column and the card as a 560 pt side sheet. Desktop: the card sits beside To collect on the customer page (two columns), not a stretched phone.

## 5. Decisions taken here (with reasons)

- **R1. Default level = Reminders only** (*pending Basel*, as the planner marked it). Calm, and the stages that make legal claims need someone to choose them. Policy data `defaultLevel`, not a settings row (fewest decisions).
- **R2. The file line is not dismissable with the item** (F2b.7).
- **R3. The W1 Remind sheet's "Remind in steps" switch is removed.** Basel placed the start on the row and the card ("one tap"). A switch inside a one-off Remind added a decision to a one-off send (*fewest decisions*).
- **R4. Level control gets an (i)** (`lvlHelp`). The memory rule (2026-12-18, Hide Personal) says a switch the person taps gets contextual help, and "Escalate" alone invites "escalate what?". Basel's removal of `autoStartHelp` (2026-12-22) was about a label that already says what it does ("Start automatically for every late customer"); "Escalate" does not. The help says what each choice sends, not how it works. Flagged so the Review Desk can drop it if Basel disagrees.
- **R5. One push per person per day, not per profile** (Basel: "one push a day"). The count sums due rows across the person's business profiles (before any dismissal). The tap opens Home of the profile with the oldest due step. There is no profile name on the lock screen (DESIGN reminder voice).
- **R6. Start from a row with nothing due yet** shows a toast with Undo instead of opening an empty sheet.
- **R7. Bookkeeper can pause and stop**, following the merged server (`canIssueOn`). Plan T6's "pause and stop are owner actions" disagrees with the code; the code wins, and the planner should fix T6's text.
- **R8. Visible field labels dropped in panes** where the chips name themselves (Reason, Kind, Outcome, For, Until). They stay as accessible group names. This removes 6 strings from review.

## 6. Changed from what Basel saw

1. The Home due steps are **one grouped item "Reminders to send"** with a ✕, not rows inside Late to pay (A) or a count line that opened a queue (C). The W1 C "one by one" queue is gone: the item's rows do the job.
2. **✕ hides the item until tomorrow** (new; Basel's "dismissable, once per day").
3. **Late to pay keeps only customers with no run**, with a new "Remind in steps" text button beside Remind.
4. The **level control** (Reminders only | Escalate, with (i)) and the **2-node track** are new.
5. The **file is hidden on Reminders only** and when no run exists (A showed it for any late customer).
6. The **Remind sheet's "Remind in steps" switch is removed** (R3).
7. **Print letter** sits in the next-step box at the final and pre-legal steps, not only in the sheet's channel list.
8. Wording follows the approved deck: **"Final reminder"** (was "Final notice"), Stop = «إنهاء الخطوات», autoStart says "automatically" and has no (i).
9. The phone offline line uses W1's "You're offline" instead of A's longer sentence (minimal copy).
10. A **09:00 push** (B) exists, with its tap target.

## 7. Server facts delta (for the planner)

1. **Home dismissal (new, small ticket):**
   - `POST /v1/profiles/{profileId}/home/dismissals` `{item: "collection_steps_due"}` → `200 {item, until: "YYYY-MM-DD"}`, where `until` = tomorrow in the profile's timezone (hidden while `today < until`).
   - `DELETE /v1/profiles/{profileId}/home/dismissals/collection_steps_due` for Undo → 204.
   - Table `home_dismissals(organizationId, userId, item, until, createdAt)` with PK `(organizationId, userId, item)`, upserted, purged with the user (purge catalog). `item` is an enum, so other cards can adopt it later.
   - Home `GET` omits the item while dismissed. Senders only. No audit row: a preference, not a record.
   - Event `home_item_dismissed {item}` and `home_item_undismissed {item}`.
2. **Home grouped card:**
   - Replace the per-customer `collection_step_due` cards with **one** card `collection_steps_due` `{items: [{customerId, name, currency, stage, dueOn, stages: 2|4, sent: n}], count}`, capped by `policy.rules.homeDailyCap`, oldest due first, in the type order where `collection_step_due` was. Exempt it from "at most 3 of a type" (it is one card).
   - Safe while `COLLECTIONS` is off: no shipped client reads it. API minor bump.
   - `home_card_shown` uses `collection_steps_due`.
3. **Level (MUT-2338):**
   - `GET /v1/customers/{id}/collections` gains top-level `level: "reminders_only" | "escalate"` and `levelEditable: boolean` (owners and co-owners).
   - Each sequence gains `stages: CollectionStage[]` (the effective 2 or 4), so the client draws the track from data.
   - `nextStep` is null when the level's last step is sent; the sequence stays `ACTIVE`.
   - `case.available` is false when the level is `reminders_only`; evidence is kept.
   - `POST /v1/customers/{id}/collections/level {level}` (owners and co-owners; 409 on a stale version).
   - `POST …/start` accepts optional `{level}` (default `policy.defaultLevel` = `reminders_only`); the auto-start sweep uses the default.
   - `GET /v1/collections` rows gain `level`, `stages` and `sent`, so To collect can draw mini tracks without N+1 reads.
   - Raising recomputes `nextStep` with the usual `max(anchor + offset, last sent + minDaysBetweenSteps)` and quiet hours.
   - `collection_case_ready` is not emitted for `reminders_only`.
   - Audit `collections.level_changed {from, to}`. Event `collection_level_changed {from, to, stage_reached}`.
4. **Push (MUT-2339):**
   - Daily at 09:00 in the profile zone, per person, across their business profiles (R5).
   - Sent only when the sum of grouped-card rows is ≥ 1, the person did not dismiss today, and 09:00 is not in quiet hours (Friday evening, Saturday, holiday: skip that day).
   - Body is the deck's `push` plural; no names and no amounts.
   - Tap target: phone route `/p/{profileId}/home?item=collection_steps_due` (deep link `mtb3a://p/{profileId}/home?item=collection_steps_due`). Opening it scrolls to the item and flashes its rows; if the item is gone, Home opens as usual.
   - Senders only (owner, co-owner, bookkeeper) with push on; never accountants.
   - Event `collection_push_sent {count_bucket}` (server) and `collection_push_opened` (phone).
5. **Client events (MUT-2324/2325, never skipped):**
   - `collection_chase_card_opened {from: home_item|to_collect|customer_page|push}`;
   - `collection_sequence_started {trigger: owner, from: row|card}` (extends the server's `trigger`);
   - `home_item_dismissed`.
6. **Plan T6 vs code:** pause and stop are `canIssueOn` (bookkeepers included) in `routes/collections.ts`; plan T6 says owner. Align the plan text with the code (R7).

## 8. Copy: deck keys per surface

| Surface | Deck keys (§2, §8) | App / W1 / glossary reused | NEW |
|---|---|---|---|
| Home item | toSend, send, today, st0–st3 | needsYou | hideTillTomorrow, toastHidden, stageOfN (row a11y) |
| Home Late to pay | startSteps, remind | lateGroup, lateBy | toastStarted |
| Home file line | filesReady | — | — |
| To collect row | st0–st3, today, fromDate, pausedUntil, pausedR, fileTitle, fileReady, missingN, fileClosed, send, startSteps, remind, open | lateBy, pendingSync | stageOfN (track a11y) |
| Chase card | stepsTitle, stepsAll, startSteps, firstStep, st0–st3, today, fromDate, send, printLetter, calledInstead, pause, resume, pausedUntil, pausedR, rPromised…rOther, allSent, fileClosed, reopen, log, noLog, addContact, kCall, kMeeting, kRegistered, promisedBy, chLETTER, chCALL | chWHATSAPP, chEMAIL, chCOPY, remindLog | lvlReminders, lvlEscalate, lvlHelp, customerPage |
| Remind pane | st0–st3, printLetter, calledInstead, toastRec | message, msgLang, statementLink, addMobile, addEmail, mobile, edit, offline, undo | stageOfN |
| Pause pane | pause, rPromised, rDisputed, rPlan, rOther, stopSteps, toastPaused, toastResumed, toastStopped | cancel | — |
| Log pane | addContact, kCall, kMeeting, kRegistered, rOther, oNone, rPromised, toastLogged | save | when |
| File / Attach / Download | fileTitle, fileReady, missingN, fAgreement, fProof, fAttempts, fWarning, quoteAccepted, contactsN, ofThree, sentX, readyFrom, notSent, postal, otherPaper, addPaper, attach, dropHere, download, downloaded, fileLang, closeFile, closeAsk, toastAttached, toastDownloaded, toastClosed, needsConn, missing (§8) | photo, scan, fileFrom, statement, taxInvoices, taxInvoice, deliveryNote | exSummary |
| Settings | stepsAll, afterDays, autoStart | save, toastSaved | — |
| Push | push (plural) | — | — |

### NEW strings (for the Review Desk)

Arabic: `arabic-copy-pass` run 2026-12-22 (UI row). `arabic_deslop.py --digits western`: 10 Arabic strings, 8/8 categories clean. Editorial pass by hand. The second-model pass (`cleanse.sh`) was **not completed** (no rival CLI run in this session). **All draft until Basel or a native reviewer approves.**

| key | where | ar | en | he |
|---|---|---|---|---|
| hideTillTomorrow | Home item ✕: accessible name and tooltip | إخفاء حتى الغد | Hide until tomorrow | הסתרה עד מחר |
| toastHidden | toast after ✕ (+ Undo) | أُخفيت حتى الغد | Hidden until tomorrow | הוסתר עד מחר |
| lvlReminders | chase card level segment | تذكيرات فقط | Reminders only | תזכורות בלבד |
| lvlEscalate | chase card level segment | تصعيد | Escalate | הסלמה |
| lvlHelp | (i) beside the level control | تذكيرات فقط: تذكير ودّي ثم تذكير حازم. تصعيد: بعدهما تذكير أخير ثم إنذار قبل إجراء قانوني. | Reminders only: a friendly reminder, then a firm one. Escalate: after those, a final reminder, then a pre-legal notice. | תזכורות בלבד: תזכורת ידידותית ואחריה תזכורת נחרצת. הסלמה: אחריהן תזכורת אחרונה ואז התראה לפני הליכים. |
| stageOfN | Remind pane sub-line; mini-track a11y name (replaces deck `stageOf`, whose "4" is now a parameter) | الخطوة {0} من {1} | Step {0} of {1} | שלב {0} מתוך {1} |
| toastStarted | toast after Remind in steps when nothing is due yet (+ Undo) | بدأت الخطوات لـ{0} | Steps started for {0} | השלבים הופעלו ל{0} |
| customerPage | chase card drawer/sheet link | صفحة الزبون | Customer page | דף הלקוח |
| when | Log contact: date and time field label | الوقت | When | מתי |
| exSummary | Download pane: first item of the file contents | ملخّص (PDF) | Summary (PDF) | סיכום (PDF) |

Notes for the reviewer:
- he «הסלמה» is the literal word for "escalation" and may read as conflict. An alternative is «עד התראה לפני הליכים».
- ar «تصعيد» is a common word.
- toastStarted's «بدأت» matches «أُنهيت الخطوات» in tone.
- `when` uses «الوقت» because «متى» reads as a question.

Strings the original page had that the refined page drops: `autoStartHelp` (removed per approved deck), `offlinePhone` (W1 line instead), `toastCopied` (Copy records the step, so `toastRec`), `toastAllSent`, `next`, `ofN` (no queue), and the pane field labels `reason`, `until`, `kind`, `outcome`, `forItem`, `inFile` (R8). Pane titles reuse deck keys (`pause`, `addContact`, `attach`, `download`, `stepsAll`).

## 9. For the moments-designer

- **Icons the set lacks** (placeholders in the page): `pause`, `resume`, `phone-call`, `collection-file`, `registered-mail`, `pre-legal-notice`. The ✕ uses `close` from the set.
- **Motion placeholders:**
  - D1: item collapse and Undo;
  - D2: step sent (row leaves, node fills);
  - D3: level morph between 2 and 4 nodes, file folding;
  - D4: file unfold after the final reminder;
  - D5: push-tap focus flash.
- All are calm, with no celebration for a collection step, and each has a reduced-motion cross-fade.
