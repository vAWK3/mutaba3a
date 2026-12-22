# MUT-2321 UX: Collections (reminder steps, contact log, collection file)

ux-architect (epic-ops), plan-mut-2321, 2026-12-22. Inputs: `shape.md`, `research.md`, the W1 final design (`../mut-2005/ux-get-paid-issue.md` §9, `final-w1-get-paid.html`), How to pay (`../mut-2274/ux.md`), linked papers (`../linked-papers/ux-refined.md`), DESIGN.md (portal), the phone's MColors (`mutaba3a_theme.dart`, same hexes as the portal roles), `docs/i18n/glossary.md`, memory rules (minimal copy, no explainers, entity home, icons from our set, no clutter, status only when wrong, no totals on Home, 24-hour, Levantine months, زبون/عميل, common Arabic words, business Home layout A).

Wireframes: `wireframes-collections.html`. One page with three whole alternatives (A/B/C), ar/en/he (Arabic opens first, RTL for ar and he), light/dark, and a State switch (Normal, Nothing late, Offline, No phone or email). Each alternative shows the desktop portal at 1180 px and the Flutter phone at 390×844, with an iPad note. A "Jump to" row reaches the seeded cases: Rami (pre-legal step due today, file 1 missing), Maya (firm step due today, USD), Nour Al-Huda (file ready), Avi (paused, promised to pay), Samer (not started, no mobile). Tested in jsdom: 3 alternatives × 3 languages × 2 themes × 4 states, 21,120 random clicks plus directed flows, with no script error, no blank frame and no `undefined`/`NaN`. Headless Chromium also loaded it with no console errors. The script is one IIFE, storage is wrapped in try/catch, and there is no `alert` or `confirm`.

**Recommendation: A "Inside To-do".** Reasons in §7.

All copy is a **draft**. Arabic goes through `arabic-copy-pass`, English through `/slopmonster`, and Basel approves. The message templates (§9) are also **draft until lawyer review (MUT-2326) and Basel's approval**.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Reminder steps (the sequence) | خطوات التذكير | Reminder steps | שלבי תזכורת | One per customer and currency. "Sequence" is never shown. |
| Turn on | تذكير على مراحل | Remind in steps | תזכורות בשלבים | The one action that starts it. |
| Step 1 | تذكير ودّي | Friendly reminder | תזכורת ידידותית | |
| Step 2 | تذكير حازم | Firm reminder | תזכורת נחרצת | |
| Step 3 | إنذار أخير | Final notice | התראה אחרונה | |
| Step 4 | إنذار قبل إجراء قانوني | Pre-legal notice | התראה לפני הליכים | A formal letter. Print letter is offered from step 3. |
| Paused | متوقف حتى {date} / متوقف · {reason} | Paused until {date} / Paused · {reason} | מושהה עד … | Reasons: Promised to pay (with a date), Disputes the amount, Payment plan, Other. |
| Contact log | سجلّ التواصل | Contact log | יומן פניות | Every step, every manual Remind, plus logged calls, meetings and registered letters. Never the message text. |
| Log contact | تسجيل تواصل | Log contact | תיעוד פנייה | Kind plus an optional "Promised to pay by" (which pauses the steps). No free-text note. |
| Collection file | ملف التحصيل | Collection file | תיק גבייה | Deliberately **not** «قضية» or "case": it says readiness, not a legal claim (research §4.9, and memory "Matter label stays الملف"). |
| Checklist items | اتفاق موقّع بالسعر · إثبات تقديم الخدمة أو التسليم · محاولات التواصل · إنذار قبل إجراء قانوني | Signed agreement with the price · Proof of service or delivery · Contact attempts · Pre-legal notice | הסכם חתום עם המחיר · הוכחת שירות או מסירה · ניסיונות פנייה · התראה לפני הליכים | |
| Ready | جاهز | Ready | מוכן | Shown as plain words with the `check` icon (a good state, so no chip). "N missing" is a butter chip (needs action). |
| Download file | تنزيل الملف | Download file | הורדת התיק | A PDF summary plus a ZIP of the evidence. |
| Close file | إغلاق الملف | Close file | סגירת התיק | Stops the steps (the Shape's "Dismiss"). In-place confirm, Undo toast. |
| Chasing (B only) | المطالبات | Chasing | מעקב גבייה | B's tab name. «المتابعة» is avoided because it is the brand name. |

New glossary rows are needed for: reminder steps, the four stage names, paused, contact log, collection file, the checklist items, and Chasing (B only). They should be added in the same change (ADR-567, `npm run i18n:glossary`).

### Where it lives (the entity's home)

The **customer page is the home** of the steps, the log and the file in every alternative (memory: entity-home rule). It holds the To collect block (per currency) next to the Collection area. On desktop the two columns sit side by side; on the phone they stack.

| | A Inside To-do (rec.) | B A Chasing place | C The chase card |
|---|---|---|---|
| Due step | A row in Home's **Late to pay** card (W1's card, now shown on any day a step is due), plus the To collect row's line "Firm reminder · Today" with **Send** | A board card in Income › **Chasing** with "Due today"; Home: one line "Chasing · 2" | The chase card's next-step box; Home: one line "Reminders to send · 2" that walks the due cards one by one (W1 C queue) |
| Send | **One tap**: the W1 Remind drawer (portal) or sheet (phone), set to the step | Card, then drawer, then Send | Card, then Send |
| Steps / log / file | Customer page sections (log collapsed, file collapsed until the final notice is sent) | The same panel in the board's drawer and on the customer page | One card (4-step track, next box, log, file) in a drawer and on the customer page |
| File ready | Customer page, plus **one** calm Home count "Collection file ready · 1" | The board's File column | Inside the card; the To collect row shows "Collection file · Ready" |
| To collect row | Step line plus Send / Remind / Open | Unchanged, plus "In Chasing ›" | A mini 4-dot track plus Open |

### Links
- A step **is** a reminder. Sending one writes a `CustomerReminderLog` row (with stage), so Home's REMINDED_HIDDEN_DAYS hide, the reminded mark and the re-ask keep working unchanged.
- A manual Remind (W1) counts as a contact attempt. If the steps are on and the friendly step is the next one due, it counts as that step (Shape Q5).
- Full payment ends the steps (`reason: paid`). The log stays.
- The file's items come from data where they can: an **accepted quote** (MUT-2010, name plus time) or a **fee agreement** (MUT-100, law profiles) meets "Signed agreement". An issued **delivery note** or **tax invoice** meets "Proof of service". The log meets "Contact attempts". The pre-legal step meets "Pre-legal notice" after its waiting days. Anything else is attached.

---

## 2. Journey

**First time (Rana, a studio owner, phone, between jobs).** Home's Late to pay card lists سامر خوري, 14 days late, with Remind. She taps Remind and the W1 sheet rises. At the bottom is a "Remind in steps" switch. She turns it on and taps WhatsApp. Samer has no mobile number, so the button becomes "Add mobile number" and a field opens. She types the number and WhatsApp opens with the friendly text. She sends it and comes back. The toast reads "Recorded · Friendly reminder · سامر خوري" with Undo. From then on nothing shows until the firm step's day.

**The tenth time.** At 09:00 she opens Home. The Late to pay card has two rows: رامي حداد "Pre-legal notice · Today" and מאיה לוי "Firm reminder · Today". She taps Send on Maya. The Hebrew firm message is already written (Maya's language), with the USD amount and her statement link. She taps WhatsApp. For Rami she wants paper, so on the laptop she opens the same step and taps Print letter, mails it registered, and later attaches the postal receipt in the file.

**Avi calls.** He promises Thursday. On Avi's page she taps Log contact, chooses Call and Promised to pay with a date. The steps pause until that date and the row reads "Paused until 24 كانون الأول". If he doesn't pay, the firm step comes due the next day by itself.

**Month end, desk.** Home shows "Collection file ready · 1". She opens نور الهدى للتجارة: all four checks are green. She taps Download file, keeps Hebrew as the file language, and hands the ZIP to her lawyer. Or she decides it's not worth it and taps Close file, which stops the steps, with Undo.

**Accountant / bookkeeper.** A bookkeeper (Hadi) can send drafted steps and log calls; the log names him. Closing the file and editing the steps for every customer are owner and co-owner only. An accountant reads the log and the file and changes nothing.

---

## 3. Flows and edges

### F1 Turn steps on
1. Entry points:
   - the customer page's Reminder steps block, "Remind in steps" (when not started);
   - the W1 Remind drawer or sheet's "Remind in steps" switch (default off);
   - the business setting "Start for every late customer" (off by default; (i) contextual help).
2. Turning on from the page opens the first step straight away when it is already due (it usually is: due date + 3 days has passed).
3. Edges:
   - Personal profile: not offered.
   - Accountant: read-only.
   - Not late: the block isn't shown (pre-due nudges are Later).
   - A customer in two currencies: two independent step runs, one per currency; the page shows one block per currency (seed has one each).

### F2 Send a due step (the core)
1. A: Home Late to pay row or To collect row › **Send**. B: board card › drawer › Send. C: row Open or Home queue › card › Send.
2. The W1 drawer/sheet opens, set to the step:
   - the title is the stage name and the customer;
   - "Step n of 4 · amount · N days late";
   - the late documents (ticked);
   - the message in the customer's language (ع/EN/עב, editable; the phone shows a preview with Edit);
   - the statement + How to pay link (MUT-2274);
   - the channels: **WhatsApp**, **Mail**, **Print letter** (steps 3–4), **Copy**, plus "I called instead".
3. The tap records the step (Undo 10 s, as shipped). The phone hands off to WhatsApp. The row's line moves to the next stage with its date.
4. Edges:
   - **No mobile:** WhatsApp reads "Add mobile number", a field opens, and the number saves to the customer on send.
   - **No email:** Mail is disabled and reads "Add email".
   - **Offline (phone):** sending works (WhatsApp needs no server), and the log entry shows the `pending` icon "Saves when online".
   - **Offline (portal):** banner, channels disabled.
   - **Undo:** the log row is marked undone, the step comes back as due, and a run that this send turned on is turned off again.
   - **Two devices:** the step state comes from the server; the second device shows it on its next load. If both tap within seconds, the server keeps the first and the second gets "already recorded" (idempotent on customer, currency and stage).
   - **"I called instead"** opens Log contact with Call preset. Saving counts as that step (channel CALL).
   - **Pre-legal step:** shows a `[lawyer text]` placeholder until MUT-2326 supplies the letter wording; Print letter makes a PDF letter for registered mail.
   - **Quiet hours:** a step never *becomes due* between 21:00 and 08:00, on Friday evening, on Saturday or on a holiday (calendar data). This is behaviour, not copy. The owner can still send any time from the page.
   - **Caps:** at most one open step per customer and currency; at least 7 days between steps; at most N due steps listed on Home per day (data, default 5; the rest wait for the next day). Behaviour, not copy.
   - **Payment recorded:** a partial payment keeps the steps and the next message carries the new amount; full payment ends the run (`collection_sequence_ended {reason: paid}`).

### F3 Pause, resume, stop
- Pause pane: reason chips; Promised to pay adds date chips (+3 days, next Sunday, 1 Jan, 15 Jan).
- The row reads "Paused until {date}" or "Paused · {reason}". A promise date resumes the run by itself, and the next step comes due the day after.
- Resume is a text button on the paused row. Stop steps (danger text in the pause pane) turns the run off, with an Undo toast.
- Disputed hides the customer from Home's Late to pay card until resumed (the To collect row still shows it).

### F4 Log contact
- Kind: Call, Meeting, Registered letter, Other. When: now (24-hour), editable. Outcome: No promise / Promised to pay (date), which pauses.
- No free text (Shape: no message text; and a note invites storing personal data).
- Edges:
  - Phone offline: queues with `pending`.
  - Portal offline: Save disabled.

### F5 The collection file
1. When it shows:
   - **Israeli business profiles only** (v1);
   - on the customer page as a collapsed row "Collection file · N missing" until the final notice is sent, then open;
   - in C and B inside the card or drawer.
2. Items: the four checks (see Objects), with their source on the sub-line:
   - "Quote 0012 · accepted · رامي حداد · 2 تشرين الأول 14:05";
   - "Tax invoice 0041";
   - "4 attempts";
   - "Sent 4 تشرين الثاني · Printed letter".
   Pre-legal notice shows **waiting** ("Sent 22 كانون الأول · Ready from 21 كانون الثاني 2027") during its waiting days (default 30, lawyer data). A printed letter adds a sub-row "Registered-mail receipt · Attach".
3. Attach (pane):
   - **For** chips: Signed agreement, Proof of service, Registered-mail receipt, Other paper;
   - portal: a drop zone; phone: Photo, Scan or File;
   - Attach saves it under the business papers vault rules (§6).
4. Download file (pane):
   - the contents with ✓ or Missing: Summary (PDF), Statement, Tax invoices (n), Agreement, Proof, Contact log (n), Pre-legal notice, Postal receipt;
   - File language (עברית default, العربية, English);
   - the `[lawyer text: export disclaimer]` placeholder;
   - **Download file** is primary when Ready, secondary otherwise. It is never blocked: a lawyer may take an incomplete file (question 4).
   - The file then shows "Downloaded {date time}".
5. Close file: an in-place confirm "Close the file? Steps stop for {name}." with an Undo toast. A closed file shows "File closed · Reopen".
6. Edges:
   - Offline: Attach and Download disabled with "Needs a connection".
   - USD debt: the file keeps USD (no conversion, ADR-004).
   - Non-Israeli profile: no file section; steps work.

### F6 Steps for every customer (settings)
- From the "Steps for every customer" link on any steps block, or Profile settings › Invoicing.
- Four rows with a ± stepper ("N days after the due date"), defaults 3 / 10 / 21 / 35.
- "Start for every late customer" switch, with (i) contextual help.
- A `[lawyer data]` placeholder for the defaults, deadlines and quiet hours.

---

## 4. State inventory

| Surface | States |
|---|---|
| Home Late to pay card (A) | rows with a due step (stage + Today + Send); not-started late rows (days late + Remind); paused and disputed rows omitted; nothing due and none not-started → card not drawn |
| Home count line | A "Collection file ready · n"; B "Chasing · n"; C "Reminders to send · n" (queue); none → not drawn |
| To collect row | A: stage + Today (butter) + Send / stage + date / Paused until / Paused · reason / file Ready / file N missing / File closed / not started + Remind. C: mini track + same words + Open. B: "In Chasing ›" or Remind. Pending icon after an offline send |
| Steps block | not started; running (sent ✓ rows with date, time and channel, due row with Send, upcoming rows "From {date}"); paused (row with Resume); all sent; closed (Reopen); C track variants of each |
| Step drawer/sheet | default; message language switched; editing (phone); no mobile → Add mobile number → field; no email; offline (portal disabled / phone sends + pending); steps 3–4 with Print letter; step 4 lawyer placeholder; queue "1 of 2" + Next (C); recorded toast + Undo; WhatsApp hand-off (phone) |
| Contact log | collapsed with count (A); open; empty "No contact yet"; entries: step, reminder, call, meeting, registered letter, other; by a bookkeeper; promised line; pending |
| Collection file | hidden (non-IL profile); collapsed "N missing"; open: each item met / missing (Attach) / waiting (Ready from); postal sub-row; other papers; Ready; Downloaded line; close confirm; closed |
| Attach pane | kind chosen; no file (drop zone or Photo/Scan/File); file picked (chip with ✕); offline |
| Download pane | contents ✓ / Missing; language; lawyer placeholder; offline |
| Pause pane | no reason (Pause disabled); Promised + date; Disputed; Payment plan; Other; Stop steps |
| Settings pane | offsets ±; auto-start on/off; lawyer placeholder |
| B board | 6 columns with counts; cards: due today chip, date, paused chip, file Ready / N missing; empty column "—"; Nothing overdue |
| Phone | all of the above as sheets; full sheet for the step and the chase card; offline banner; Income tabs with Chasing (B) |
| Push (not drawn; question 3) | at most one a day at 09:00 when steps are due: "2 reminders to send today" (counts only) |

---

## 5. Missing icons (the set lacks them; placeholders in the page)

`pause`, `resume`, `phone-call`, `collection-file`, `registered-mail`, `pre-legal-notice`.

Icons used from the set: `whatsapp`/`whatsapp-rtl`, `email`, `copy`, `print`, `bell`, `check`, `missing`, `pending`, `offline`, `attach`, `upload`, `download`, `file`, `photo`, `scan`, `quote`, `signature`, `tax-invoice`, `delivery-note`, `statement`, `link`, `share`, `edit`, `people` (meeting).

---

## 6. Server facts the UI needs (for the planner)

1. **Sequence per customer and currency** (`CollectionSequence`):
   - `organizationId, customerId, currency, state (ON|PAUSED|OFF|ENDED), pausedReason (PROMISED|DISPUTED|PLAN|OTHER)?, pausedUntil?, startedAt, startedByUserId, endedReason (PAID|CLOSED|STOPPED)?`;
   - unique on (customer, currency).
2. **Stage settings as data**, per business with system defaults: `[{stage, offsetDays, deadlineDays, tone key}]` (defaults 3/10/21/35 and deadlines 0/7/7/30); `minGapDays` 7; quiet hours plus the holiday calendar; the daily Home cap; `warningWaitDays` 30; `minAttempts` 3; `autoStart` false. All lawyer-confirmed (MUT-2326); no constant in code.
3. **Due computation on the server** (one source for portal, phone, push):
   - per run, `nextStage`, `nextDueOn` (oldest due + offset, ≥ previous sent + minGapDays, ≥ pausedUntil + 1, moved out of quiet hours) and `isDue`;
   - served with the To collect / customer / Home payloads.
   - `GET /profiles/{id}/collections/due` (Home card, count, queue order: oldest debt first).
4. **The log extends `CustomerReminderLog`**:
   - `stage` (0–3, null for a manual Remind);
   - `channel` gains `LETTER` and `CALL`;
   - a `kind` (REMINDER | CONTACT) with `contactKind` (CALL|MEETING|REGISTERED|OTHER) and `promisedUntil?`;
   - `remindedByUserId` keeps the person.
   Undo = `undoneAt` (10 s), as shipped. Recording a step is idempotent on (customer, currency, stage) while not undone. Home's REMINDED_HIDDEN_DAYS reads the same table. No message text.
5. **Message composition stays on the client** (as W1). The client needs:
   - per stage, the template key;
   - `deadline` (today + deadlineDays);
   - the oldest due date;
   - the total per currency;
   - the statement + How to pay link (cached for the phone offline).
   Templates live in the app's i18n (ar/en/he), lawyer-approved.
6. **Print letter:** `GET …/collections/{customerId}/{currency}/letter.pdf?stage=` renders the stage letter on the business letterhead (branding MUT-1883) in the chosen language; printing records channel LETTER.
7. **File readiness** (`GET …/collections/{customerId}/{currency}/file`), with each item `{key, state MET|MISSING|WAITING, source {type, id, label, at}, readyOn?}`:
   - **agreement:** an accepted quote (MUT-2010 `acceptedName/acceptedAt`) or an active `Agreement` (MUT-100) for this customer, or an attached paper of kind AGREEMENT;
   - **proof:** an issued delivery note or tax invoice covering the debt, or an attached PROOF;
   - **attempts:** live log rows ≥ minAttempts;
   - **warning:** pre-legal step sent and `warningWaitDays` passed (`readyOn`).
   Readiness also requires: the profile is Israeli and the sequence is not closed.
8. **Evidence store:** the business papers vault (`BusinessPaper`) needs a nullable `customerId` and `currency`, plus new kinds `CASE_AGREEMENT`, `CASE_PROOF`, `CASE_POSTAL`, `CASE_OTHER` (same attachment storage, purge and share rules; not listed in the org-level papers page). Planner decides (Shape Q4).
9. **Export:**
   - `POST …/file/export {language}` builds the PDF summary (debt, documents, statement, checklist with sources, log with dates, times and channels, lawyer disclaimer text) plus a ZIP of the evidence;
   - returns a short-lived download URL;
   - records `exportedAt/exportedBy`.
   Online only.
10. **Close / reopen:** `POST …/file/close` ends the run (`CLOSED`); reopen within the Undo window or from the page.
11. **Roles:**
    - owners and co-owners: everything;
    - bookkeeper: send steps, log contacts, attach;
    - accountant: read.
12. **Push (if question 3 = yes):** one a day at 09:00 in the profile zone when ≥1 step is due; counts only; respects quiet hours.
13. **Events** (no names, phones or amounts):
    - `collection_sequence_started {source: page|remind|auto}`;
    - `collection_step_due`;
    - `collection_step_sent {stage, channel, days_overdue_bucket, offline}`;
    - `collection_sequence_paused {reason}`;
    - `collection_sequence_ended {reason}`;
    - `collection_contact_logged {kind, promised}`;
    - `collection_case_ready`;
    - `collection_evidence_attached {kind}`;
    - `collection_case_exported {language, ready}`;
    - `collection_case_closed`.
14. **Flag `COLLECTIONS`** in `/v1/me.features`; the file part also gated on the profile country (IL).

---

## 7. Decisions (principle → research)

1. **A over B and C.**
   - *Starts where they already are* and *fewest decisions*: the late row and Home's card are where the worry starts, and the step is one tap to a written message.
   - It reuses the Remind sheet Basel picked (W1) and the Late to pay card (W1 C), so there is no new place.
   - Basel's decision text says the steps are drafted "in To-do"; A is that literally.
   - B adds a tab that duplicates To collect; it's good for firms (it could come Later as a view).
   - C costs a tap per send.
   - Research: Xero and QuickBooks schedules as data, Morning remind-now.
2. **Customer page is the home of steps, log and file** (entity-home rule). Optional gaps (missing evidence) live there plus at most one calm Home count (A: "Collection file ready"). Nothing pops up mid-flow; Attach is never asked during a send.
3. **Steps are drafts; the tap records** (Basel: never auto-send). Undo instead of "did you send it?" (*Undo over are-you-sure*); we can't see WhatsApp anyway (research §5.4).
4. **The owner turns steps on per customer; auto-start off by default** (*calm*; Shape Q2). Relatives and friends stay manual.
5. **Tone rises by stage, and the stage name is the only label** (*says only what's needed*). No counts or amounts on Home (house rule); the step row shows customer and stage.
6. **Pause with a reason, and a promise date resumes by itself** (Chaser's pause on dispute; *survives interruptions*). Disputed keeps the person off Home's card.
7. **"I called instead" counts as the step** (Shape Q5). People in our market call; the log stays truthful.
8. **Print letter from the final notice on**: the Israeli specified-sum route reportedly wants a registered-mail warning (research §4.3, lawyer to confirm). The postal receipt is a sub-row under the warning item.
9. **"Collection file", readiness only, never "case" or «قضية»** (research §4.9 "avoid pretending to be a lawyer"; memory "Matter label stays الملف"). Download is never blocked by readiness; the checklist informs and doesn't gate.
10. **Status only when wrong:** "N missing" and "Due today" are butter chips; Ready and sent steps are plain words with a ✓; a sent step has no chip.
11. **No free-text notes in the log** (Shape: no message text; privacy). Outcome chips cover the one fact that changes behaviour: the promise date.
12. **Phone works offline for sending** (W1 decision 7); file actions need a connection and say so in two words.

---

## 8. Product questions for Basel (recommended answers)

1. **Which alternative?** *Recommended: A.*
2. **Steps start by themselves for every late customer?** *Recommended: no; per customer, with a business switch off by default* (Shape Q2).
3. **A daily push when steps are due?** *Recommended: yes, one at 09:00, counts only ("2 reminders to send today"), off in quiet hours.* Without it, steps wait until he opens the app.
4. **Allow Download file before the file is Ready?** *Recommended: yes*, with the button secondary until Ready. A lawyer may still take it; we never decide for him.
5. **Does an accepted quote count as the "signed agreement"?** *Recommended: yes* (name plus time is recorded, MUT-2010), **subject to the lawyer**; otherwise it is "attach a signed copy".
6. **Does an issued tax invoice alone count as proof of service?** *Recommended: yes for v1* (Basel's code facts), lawyer to confirm; a delivery note or attached proof is stronger.
7. **Who may close a file?** *Recommended: owners and co-owners only*; bookkeepers send and log.
8. **Disputed customers off Home's card?** *Recommended: yes*, until resumed.
9. **Default offsets 3 / 10 / 21 / 35 days?** *Recommended: yes*, lawyer confirms; editable per business.

---

## 9. Stage message templates: DRAFT (lawyer review MUT-2326 and Basel's approval)

Placeholders: `{first}` customer's first name or business name, `{business}` profile display name, `{amount}` total in this currency with its symbol, `{due}` the oldest due date (Levantine months in ar), `{link}` statement + How to pay link, `{deadline}` today + the stage's deadline days (data: 7, 7, 30). Sign-off is the business, never MTB3A. No exclamation marks, no threats we can't back, no religious or shaming levers (research §3).

| Stage | ar | en | he |
|---|---|---|---|
| Friendly | مرحبًا {first}، تذكير ودّي من {business}: المبلغ {amount} كان موعد دفعه {due}، وربما فاتكم الأمر. كشف الحساب وطرق الدفع: {link} إذا دفعتم، تجاهلوا هذه الرسالة. شكرًا لكم. | Hello {first}, a friendly reminder from {business}: {amount} was due on {due}, and it may have slipped past. Statement and ways to pay: {link} If you’ve already paid, please ignore this message. Thank you. | שלום {first}, תזכורת ידידותית מ{business}: הסכום {amount} היה לתשלום ב-{due}, ואולי זה פשוט התפספס. דף החשבון ודרכי התשלום: {link} אם כבר שילמתם, אפשר להתעלם מההודעה. תודה. |
| Firm | مرحبًا {first}، المبلغ {amount} ما زال غير مدفوع منذ {due}. نرجو الدفع، أو تحديد موعد للدفع، حتى {deadline}. كشف الحساب وطرق الدفع: {link} إذا كان هناك ما يؤخّر الدفع، يسعدنا الحديث. {business} | Hello {first}, {amount} has been unpaid since {due}. Please pay, or tell us a date you will pay, by {deadline}. Statement and ways to pay: {link} If something is holding the payment up, we’re happy to talk. {business} | שלום {first}, הסכום {amount} עדיין לא שולם מאז {due}. נבקש לשלם, או לקבוע מועד תשלום, עד {deadline}. דף החשבון ודרכי התשלום: {link} אם משהו מעכב את התשלום, נשמח לדבר. {business} |
| Final | {first}، هذا تذكير أخير بالمبلغ {amount} غير المدفوع منذ {due}، بعد تذكيراتنا السابقة. إذا لم يُدفع حتى {deadline}، سننتقل إلى الخطوات المناسبة لتحصيله. كشف الحساب: {link} {business} | {first}, this is a final reminder about {amount}, unpaid since {due}, after our earlier reminders. If it is not paid by {deadline}, we will take the appropriate steps to collect it. Statement: {link} {business} | {first}, זו תזכורת אחרונה לגבי הסכום {amount}, שלא שולם מאז {due}, אחרי התזכורות הקודמות. אם הסכום לא ישולם עד {deadline}, נפעל בדרכים המתאימות לגבייתו. דף החשבון: {link} {business} |
| Pre-legal | إلى {first}، الموضوع: إنذار قبل اتخاذ إجراءات قانونية. لدى {business} مبلغ {amount} غير مدفوع منذ {due} مقابل خدمات قُدّمت لكم، رغم تواصلنا معكم. إذا لم يُدفع المبلغ حتى {deadline}، ننوي اتخاذ إجراءات قانونية لتحصيله دون إنذار آخر. كشف الحساب: {link} {business} | To {first}, Subject: Notice before legal action. {business} is owed {amount} since {due} for services provided to you, unpaid despite our reminders. If the amount is not paid by {deadline}, we intend to start legal proceedings to collect it without further notice. Statement: {link} {business} | לכבוד {first}, הנדון: התראה לפני נקיטת הליכים משפטיים. ל{business} מגיע סכום של {amount} מאז {due} בעבור שירותים שניתנו לכם, והוא לא שולם למרות פניותינו. אם הסכום לא ישולם עד {deadline}, בכוונתנו לפתוח בהליכים משפטיים לגבייתו, ללא התראה נוספת. דף החשבון: {link} {business} |

Line breaks are as in the page's `TPL` (one fact per line). For the lawyer:
- **Pre-legal:** the mandatory content (debt basis, documents, prior contact dates), and whether WhatsApp or mail suffices or only registered mail.
- **Final:** whether "appropriate steps" may be named.
- **All stages:** the deadline days.

---

## 10. UI copy deck (draft; generated from the page's dictionary)

| key | ar | en | he |
|---|---|---|---|
| stepsTitle | خطوات التذكير | Reminder steps | שלבי תזכורת |
| startSteps | تذكير على مراحل | Remind in steps | תזכורות בשלבים |
| firstStep | أول خطوة: {0} · {1} | First: {0} · {1} | ראשון: {0} · {1} |
| st0–st3 | تذكير ودّي · تذكير حازم · إنذار أخير · إنذار قبل إجراء قانوني | Friendly reminder · Firm reminder · Final notice · Pre-legal notice | תזכורת ידידותית · תזכורת נחרצת · התראה אחרונה · התראה לפני הליכים |
| stageOf | الخطوة {0} من 4 | Step {0} of 4 | שלב {0} מתוך 4 |
| today / fromDate | اليوم · من {0} | Today · From {0} | היום · מ-{0} |
| send / remind / open | إرسال · تذكير · فتح | Send · Remind · Open | שליחה · תזכורת · פתיחה |
| pause / resume | إيقاف مؤقت · استئناف | Pause · Resume | השהיה · חידוש |
| pausedUntil / pausedR | متوقف حتى {0} · متوقف · {0} | Paused until {0} · Paused · {0} | מושהה עד {0} · מושהה · {0} |
| rPromised / rDisputed / rPlan / rOther | وعد بالدفع · معترض على المبلغ · دفع بالتقسيط · غير ذلك | Promised to pay · Disputes the amount · Payment plan · Other | הבטחה לשלם · חולק על הסכום · הסדר תשלומים · אחר |
| stopSteps | إيقاف الخطوات لـ{0} | Stop steps for {0} | הפסקת השלבים ל{0} |
| allSent | أُرسلت كل الخطوات | All steps sent | כל השלבים נשלחו |
| stepsAll | الخطوات لكل الزبائن | Steps for every customer | שלבים לכל הלקוחות |
| afterDays | بعد {0} من موعد الدفع | {0} after the due date | {0} אחרי מועד התשלום |
| autoStart | البدء تلقائيًا لكل زبون متأخر | Start for every late customer | הפעלה לכל לקוח באיחור |
| autoStartHelp (i) | تبدأ الخطوات وحدها لكل زبون يتأخر. كل خطوة تنتظر أن ترسلها أنت. | Steps start by themselves for every late customer. Each step still waits for you to send it. | השלבים מתחילים לבד לכל לקוח באיחור. כל שלב מחכה שתשלחו אותו. |
| printLetter | طباعة رسالة | Print letter | הדפסת מכתב |
| calledInstead | اتصلت بدلًا من ذلك | I called instead | התקשרתי במקום |
| log / noLog | سجلّ التواصل · لا تواصل بعد | Contact log · No contact yet | יומן פניות · עדיין אין פניות |
| addContact | تسجيل تواصل | Log contact | תיעוד פנייה |
| kCall/kMeeting/kRegistered | مكالمة · لقاء · رسالة مسجّلة | Call · Meeting · Registered letter | שיחה · פגישה · דואר רשום |
| oNone / promisedBy | بلا وعد · وعد بالدفع حتى {0} | No promise · Promised to pay by {0} | בלי הבטחה · הבטחה לשלם עד {0} |
| fileTitle / fileReady / missingN | ملف التحصيل · جاهز · ناقص {0} | Collection file · Ready · {0} missing | תיק גבייה · מוכן · חסרים {0} |
| fAgreement / fProof / fAttempts / fWarning | اتفاق موقّع بالسعر · إثبات تقديم الخدمة أو التسليم · محاولات التواصل · إنذار قبل إجراء قانوني | Signed agreement with the price · Proof of service or delivery · Contact attempts · Pre-legal notice | הסכם חתום עם המחיר · הוכחת שירות או מסירה · ניסיונות פנייה · התראה לפני הליכים |
| quoteAccepted | عرض السعر {0} · قُبل · {1} | Quote {0} · accepted · {1} | הצעת מחיר {0} · אושרה · {1} |
| contactsN / ofThree | {0} محاولات · {0} من 3 | {0} attempts · {0} of 3 | {0} ניסיונות · {0} מתוך 3 |
| sentX / readyFrom / notSent | أُرسل {0} · جاهز من {0} · لم يُرسل | Sent {0} · Ready from {0} · Not sent | נשלחה {0} · מוכן מ-{0} · לא נשלחה |
| postal / otherPaper / addPaper | إيصال البريد المسجّل · مستند آخر · إضافة مستند | Registered-mail receipt · Other paper · Add a paper | אישור דואר רשום · מסמך אחר · הוספת מסמך |
| attach / dropHere | إرفاق · اسحب ملفًا هنا أو اختر ملفًا | Attach · Drop a file here or choose one | צירוף · גררו קובץ לכאן או בחרו קובץ |
| download / downloaded / fileLang | تنزيل الملف · نُزّل {0} · لغة الملف | Download file · Downloaded {0} · File language | הורדת התיק · הורד {0} · שפת התיק |
| closeFile / closeAsk | إغلاق الملف · إغلاق الملف؟ تتوقف الخطوات لـ{0}. | Close file · Close the file? Steps stop for {0}. | סגירת התיק · לסגור את התיק? השלבים ל{0} ייעצרו. |
| fileClosed / reopen | الملف مغلق · إعادة فتح | File closed · Reopen | התיק סגור · פתיחה מחדש |
| filesReady (A Home) | ملف تحصيل جاهز | Collection file ready | תיק גבייה מוכן |
| toSend (C Home) | تذكيرات للإرسال | Reminders to send | תזכורות לשליחה |
| tabChasing (B) | المطالبات | Chasing | מעקב גבייה |
| toastRec | سُجّل · {0} · {1} | Recorded · {0} · {1} | נרשם · {0} · {1} |
| toastPaused / toastResumed / toastStopped | أُوقفت الخطوات لـ{0} · استؤنفت الخطوات · توقفت الخطوات لـ{0} | Steps paused for {0} · Steps resumed · Steps stopped for {0} | השלבים ל{0} הושהו · השלבים חודשו · השלבים ל{0} הופסקו |
| toastLogged / toastAttached / toastDownloaded / toastClosed | سُجّل التواصل · أُرفق بالملف · نُزّل ملف التحصيل · أُغلق الملف | Contact logged · Added to the file · Collection file downloaded · File closed | הפנייה תועדה · צורף לתיק · תיק הגבייה הורד · התיק נסגר |
| needsConn | يحتاج اتصالًا | Needs a connection | צריך חיבור |
| push (Q3) | تذكيران للإرسال اليوم | 2 reminders to send today | 2 תזכורות לשליחה היום |

The reused W1 strings (Remind, Add mobile number, Add email, offline line, pendingSync, Statement link) are unchanged.

---

## 11. For the moments-designer (after the pick)

Candidates: the step sent (row moves to ✓, the next stage slides in), the file turning Ready (the last ✓), and Close file. Calm only; no celebration for a collection step. The placeholders are the six icons in §5. No illustrations.
