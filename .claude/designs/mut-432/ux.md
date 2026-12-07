# MUT-432 UX: log receipts and card statements from your own Claude

epic-ops ux-architect, 2026-12-07. Inputs: the epic's Shape, MUT-1158, MUT-1389, MUT-1390, MUT-1358, MUT-1359, MUT-1362, `research.md` in this folder, and today's code (`ConnectClaudeDrawer.tsx`, `YouAccount.tsx`, `CaptureSourceBadge.tsx`, `pages/statements/*`, `DESIGN.md`; phone `settings_screen.dart`, `account_security_screen.dart`, `connected_apps_screen.dart`, `statements/*`, `MColors`).
**Status: Basel picked B (2026-12-07). §11 is the post-pick refinement and overrides anything above it where they differ.**

Wireframes: `wireframes.html` (one page; A/B/C switcher, ar/en with RTL, light/dark, portal and phone side by side). Hebrew is in the copy deck below, not in the page.

Fixed and not reopened here: Model 2 (the person on the You island, the profile under the chip), the switch is the person's and on by default, off revokes every connected agent, `suggest_profiles` suggests from the person's own vendor history only, Claude.ai cannot send us files, MUT-1359's per-row picker is the only per-row picker, and a cross-profile duplicate names the other profile only.

**Open question these wireframes answer:** where Claude's rows get approved, and how they look inside each profile afterwards.

---

## 1. Information architecture

### 1.1 Objects and their names

| Object | Arabic | English | Hebrew | Notes |
|---|---|---|---|---|
| The feature, the drawer and its row | ربط Claude | Connect Claude | חיבור Claude | Existing key `hosted.connect.title`. «Claude» stays Latin, inside `<bdi>`, in all three languages. |
| The person's switch | السماح لـ Claude | Allow Claude | לאפשר ל-Claude | A `RowSwitch` at the top of the drawer; phone `SwitchListTile`. |
| Switch state (row sub) | مفعّل · {n} مرتبط / متوقف | On · {n} connected / Off | פעיל · {n} מחוברים / כבוי | Row sub on You › Account and phone Settings. |
| A connected agent | تطبيق مرتبط | connected app | אפליקציה מחוברת | Existing list rows: name, trust, connected on, last used, read / read and add. |
| The MCP address | عنوان MCP | MCP address | כתובת MCP | Existing `CopyField`. |
| What Claude sent, as a set | من Claude | From Claude | מ-Claude | B: the review. C: the tray tab. A: the Spent filter. Same words in all three, so the name survives whichever wins. |
| One line Claude sent | سطر | row | שורה | As in the statement review today. |
| The vendor-history suggestion | مقترح | Suggested | מוצע | A quiet mark beside the profile in the picker. |
| No suggestion | اختر ملفًا | Choose profile | בחירת פרופיל | The picker's empty state; the row sits in «لتقرّر» To decide. |
| Profile (label) | الملف | Profile | פרופיל | The chip's own word (MUT-1389). Never «القضية». |
| Look-alike in another profile | موجود في {profile} | Already in {profile} | כבר ב־{profile} | Name only, never amounts (MUT-1362). |
| Look-alike in the same profile | موجودة في دفاترك | Already in your books | כבר בספרים שלך | Existing statement section. |
| Missing receipt | ينقصها إيصال | Needs receipt | חסרה קבלה | Existing tab and phone screen. |
| The person's unsorted inbox | غير مصنّف | Unsorted | לא מסווג | Phone word today; the portal has no view of it (see §9). |
| Mark on a record | أضافها Claude | Added by Claude | נוסף על ידי Claude | Existing `CaptureSourceBadge` (`captureSource: 'mcp'`). |

### 1.2 Where things live (Model 2)

| Thing | Belongs to | Portal | Phone |
|---|---|---|---|
| Allow Claude switch, Connect Claude, connected apps | the person | You › Account › Connect Claude (drawer, `?connectClaude=1`) | Account › Sign-in & security › Claude (new row next to Connected apps; decided after the pick) |
| The receipts-by-email address (a way to attach later) | the person | You › Account › Receipts by email (exists) | Account › Settings (exists) |
| Where each row lands; the suggestion | the profile (per row) | the per-row picker (MUT-1359) | the profile pill per row |
| What Claude added, after it lands | the profile | Spent › Expenses (badge), Spent › Needs receipt | Recent (badge), Needs receipt |
| B only: a batch waiting for approval | the person (only the sender sees it; rows may be Personal) | `/from-claude/$batchId` (outside any profile, like `/capture`); a to-do on Home of each profile it touches | push → From Claude screen |
| C only: drafts waiting | the profile, visible to the sender only | Spent › «من Claude · n» tab | Recent strip «من Claude · n» |

### 1.3 Entry points

- **Claude itself** (the main door; principle 1). The person is already in Claude with the PDF or the folder. Every alternative starts there.
- **The link Claude returns** (B): `reviewUrl` in the tool result; Claude shows it as a link.
- **Home to-do** (B, C): a count, never money (memory: no totals on home).
- **Phone push** (B): at most one per batch; rules in §11.2.
- **You › Account › Connect Claude** and **Account › Sign-in & security › Claude**: only for setup and the switch.
- **Guide MUT-680** (with MUT-672) and the `how_to` tool (MUT-1157): how to connect, from inside Claude.

---

## 2. Journey

**First time (all alternatives).** Rana has a card PDF in her mail and Claude open on her laptop. She asks Claude "can you put this in MTB3A?". Claude has no connector, so it says how (how_to is ours only once connected; until then MUT-680's guide and the drawer). She opens You › Account › Connect Claude: Allow Claude is already on, the address is there with Copy, two steps. She adds the connector in Claude.ai and signs in on MTB3A's consent screen (exists, MUT-434). The drawer's list now shows «Claude · يقرأ ويضيف · رُبط اليوم».

**The statement.** She drops `isracard-2026-11.pdf` into the chat: "سجّل هاد الكشف بمتابعة". Claude reads it, calls `list_profiles` and `suggest_profiles` (13 lines: 9 suggested, 3 unknown, 1 already in Haddad Office). Here the alternatives part:

| | A · In the chat | B · Review in MTB3A | C · Drafts per profile |
|---|---|---|---|
| In Claude | Claude shows the table with a profile per row, asks once about the 3 unknown; Rana answers in one message; rows are written | Claude sends the batch and gives a link; nothing is written | Claude writes 9 drafts to their profiles, 3 to Unsorted; says so |
| Approving | done in the chat | one screen, portal or phone; pick 3 profiles; Confirm | per profile: Spent › From Claude › Approve 4; then Personal; then Unsorted on the phone |
| Afterwards in each profile | ordinary rows with «أضافها Claude»; Spent filter «من Claude» | ordinary rows with the badge; the Home to-do leaves on Confirm | the tab empties and disappears; rows keep the badge |
| Receipts | Needs receipt per profile | Needs receipt per profile (links per profile on the Done screen) | Needs receipt per profile, after approval |

**Receipts later.** Claude.ai can't hand us the photos (research §5). The rows land as Needs receipt in their profiles. Rana attaches them on the phone (camera, existing), forwards them to her receipts address (existing), or, in Claude Code, Claude uploads them itself (signed URL, works today).

**The hundredth time.** Monthly. Most vendors now have a history, so most rows arrive suggested. A: she glances at Claude's table and says "تمام". B: she taps the link (or the push), sees nothing in «لتقرّر», Confirm. C: two or three Approve taps across profiles.

**Turning it off.** You › Account › Connect Claude › Allow Claude off → in-place confirm names the count → off. Claude's next call is refused with a sentence Claude relays (§6). Back on: the switch, then a fresh connect.

---

## 3. Flows

### 3.1 Shared flows (identical in A, B and C)

**F1 Connect (first time).**
1. You › Account: row «ربط Claude», sub «مفعّل» (no apps yet).
2. Drawer: switch (on) · MCP address + Copy · «طريقة الربط»: Claude.ai step, Claude Code command · «التطبيقات المرتبطة»: «لا توجد تطبيقات مرتبطة بعد.»
3. In Claude.ai: Settings › Connectors › Add custom connector → paste → MTB3A consent (exists).
4. Back in the drawer (refetch on focus): the new row. No toast (it happened elsewhere; quiet success, principle 5).
- *Edge, server OAuth off*: existing «ربط Claude غير متاح بعد.» replaces everything below the title; the switch hides (nothing to switch).
- *Edge, signed out (local mode)*: the row isn't shown (no account).
- *Edge, offline*: QueryView's Unreachable with Retry inside the drawer; the switch is disabled.

**F2 Turn off.**
1. Switch → off. If no agents are connected: off at once, toast «توقف Claude» with Undo (nothing to lose, principle 3: undo instead of confirm).
2. With agents: the switch's row turns into an in-place confirm (`InPlaceConfirm`): «إيقاف Claude؟ يُفصل تطبيقان فورًا.» · Cancel (focused) · «إيقاف» (danger). Undo isn't offered because grants can't come back (MUT-1158).
3. Off: the drawer shows only the switch. Row sub «متوقف».
- *Edge, a batch waiting* (B, C): turning off doesn't touch what's already in MTB3A. B's waiting review and C's drafts stay; they're data, the switch is about agents.
- *Edge, failure*: the row returns to on, banner at top «تعذّر الإيقاف. تحقّق من اتصالك وحاول مجددًا.»

**F3 Turn back on.** Switch → on; the address and steps come back; the list is empty; Claude must reconnect (MUT-1158).

**F4 Claude while off.** Any tool call → refused. The agent sees: `Claude access is off for this MTB3A account. The person can turn it on in MTB3A: You › Account › Connect Claude.` Claude relays it in the person's language. New consents are refused on the consent page with «ربط Claude متوقف لحسابك.» and a button to You › Account.

**F5 Disconnect one app.** Existing row confirm and toast. Unchanged.

**F6 Phone settings.** Account › Sign-in & security › «Claude» (next to Connected apps) (sub as on the portal) → screen: switch; when on: connected apps (Disconnect with the existing destructive dialog, `ConfirmDeleteDialog`), MCP address with Copy and Share (to send it to the laptop). Connecting happens in Claude, not on the phone. Off with agents: the same sentence as the portal, in a dialog.

**F7 One receipt** (any alternative, today's behaviour kept). In Claude: "add this Aroma receipt". Claude calls `suggest_profiles` with one line, proposes "Personal?" and writes on yes (`add_expense`, destination required). A single receipt doesn't need a review screen in any alternative.

**F8 Receipt attached later.** Needs receipt (portal tab, phone screen) as today: Attach / No receipt. Plus: in Claude Code, `start_receipt_upload` on the expense ids Claude got back.

**F9 Wrong profile after it landed.** Expense drawer › «نقل إلى ملف آخر…» (exists, with "what changes there"). One action, no new UI.

### 3.2 A · In the chat

A1. Claude reads the PDF and calls `suggest_profiles`.
A2. Claude shows a table: date · vendor · amount · profile (suggested, or "?"). Underneath: "Bezeq ₪129.90 is already in Haddad Office: skipped." and "Which profile for Aroma, Canva and Office Depot?"
A3. Rana: "Aroma personal, the other two the studio. Go." (one message, natural language). Claude calls `add_expense` ×12 with destinations.
A4. Claude: "Added 12: Rana Studio 6 · Personal 6. None has a receipt yet."
A5. In MTB3A: Spent › Expenses of each profile shows the rows with «أضافها Claude». A chip «من Claude» in the Spent toolbar filters to them (shown only when the profile has any). Needs receipt shows 6 in each.
- *Edge, 40+ rows*: the chat table gets long; Claude groups by profile and lists only the unknown ones in full. Still one approval.
- *Edge, a mistake*: fixed in MTB3A (F9) or by deleting; there's no batch undo (editing and deleting through MCP is "Later" in the Shape).
- *Edge, co-owned*: rows written into Haddad Office are visible at once to the other owner, with the badge.
- *Edge, closed month*: `add_expense` refuses per row; Claude reports "2 rows are in a closed month in Haddad Office".
- *Edge, interrupted chat*: rows written before the break stay; idempotency keys stop a second write when Claude retries.

### 3.3 B · Review in MTB3A (recommended)

B1. Claude reads the PDF and calls `suggest_profiles`, then a new batch tool (planner names it; working name `send_for_review`) with all lines and their suggestions. Nothing is written to any profile.
B2. Claude: "Sent 13 rows to MTB3A: 9 have a profile, 3 need one, 1 is already in your books. **Review in MTB3A**" (the link).
B3. The link opens `/from-claude/$batchId`: the statement review (MUT-794) with MUT-1359's per-row profile picker. Sections as today: «لتقرّر» 3 · «للإضافة» 9 · «موجودة في دفاترك» 1 (Bezeq, «موجود في مكتب حداد») · «متروكة» 1 (a refund, out of scope).
B4. Rana picks a profile for the 3 (select rows → «نقل إلى…» bulk, or per row). Footer counts per profile; Confirm.
B5. Done pane: «تمّ» · counts per profile, each a link to that profile's Needs receipt · Undo (all or nothing across profiles, MUT-1358's rule).
B6. In each profile afterwards: ordinary rows with «أضافها Claude». The Home to-do leaves on Confirm; Undo lives on the Done pane (30 s).
- *Phone*: one push «أرسل Claude ‏13 سطرًا للمراجعة» → the From Claude screen (the invoice inbox's pattern: rows, a profile pill each, «اعتمِد 12»). Same review, same server object, so whichever device approves first wins and the other shows «تمّ».
- *Edge, the person never opens it*: Home keeps the to-do (no repeat push). After 7 days (the statement read's own expiry) the batch is deleted quietly (nothing was written). Claude can see it's still waiting (`list_reviews`, read-only) and says so next time.
- *Edge, Claude sends the same statement twice*: the second batch shows those rows in «موجودة في دفاترك» / "In another review" and adds nothing twice.
- *Edge, offline*: the review keeps the choices on the device; Confirm is disabled with «غير متصل»; back online, Confirm returns.
- *Edge, confirm failed*: existing banner «لم يُضف شيء. حاول مجددًا.» (one transaction).
- *Edge, closed month in a target profile*: the existing ClosedMonthNotice on the row; Confirm refuses the whole set (MUT-1358).
- *Edge, co-owned*: only Rana sees the review, even though rows target Haddad Office; the other owner sees rows only after Confirm.
- *Edge, a single receipt*: F7 (no review). Claude uses the review when it has more than a few lines; the tool description says so.
- *Edge, Claude Code with files*: rows arrive with their receipt; the review shows the receipt mark and, after Confirm, they skip Needs receipt.

### 3.4 C · Drafts in each profile

C1. Claude reads the PDF and calls `suggest_profiles`; it writes each line as a **draft** into its suggested profile (`add_expense` with `draft: true`); lines with no suggestion go to Unsorted. It doesn't ask.
C2. Claude: "Added 12 drafts: Rana Studio 4 · Personal 5 · Unsorted 3. Bezeq is already in Haddad Office."
C3. In each profile: Spent › «من Claude · 4» tab (only while drafts exist) and a Home to-do «من Claude · 4». The tab is a list with select, «نقل إلى…», «اعتمِد 4», and per-row Delete.
C4. Approve → the drafts become expenses with the badge; the tab disappears when empty.
C5. Unsorted drafts: on the phone (Recent › «غير مصنّف»). The portal has no Unsorted view today, so in C the portal needs one, or C's unknown lines can't be approved on the portal (cost; §9).
- *Edge, drafts in totals*: drafts don't count in reports, Books check, exports, VAT or plan limits until approved: every one of those reads needs the draft filter (cost).
- *Edge, co-owned*: drafts are visible to the sender only, so the tab differs per person in the same profile.
- *Edge, forgotten drafts*: the tab and the Home count stay; no push.
- *Edge, offline*: approve is disabled with «غير متصل».

---

## 4. State inventory

| Screen | States |
|---|---|
| You › Account row «ربط Claude» | on, no apps «مفعّل» · on with n «مفعّل · 2 مرتبط» · off «متوقف» · server OAuth off: row hidden · local mode: hidden |
| Connect Claude drawer | loading (Skeleton) · first time (switch on, address, steps, empty list) · connected (list) · confirming off (in-place) · off (switch only) · turning off failed (banner) · revoke-one confirming / failed (exist) · unreachable (Retry; switch disabled) · server off («غير متاح بعد») |
| Consent page while off | refusal line + «فتح الحساب» |
| Phone Sign-in & security row «Claude» | same subs as the portal row |
| Phone Claude screen | loading · on/no apps · on/connected · off · off-confirm dialog · load error (Retry) · offline (switch disabled, banner) |
| A · Spent toolbar chip «من Claude» | hidden (none in profile) · off · on (filtered) · on/empty «لا شيء من Claude في هذه الفترة.» |
| B · Review `/from-claude/$id` | loading · ready with To decide · ready, all decided · confirming (busy) · confirm failed (banner) · offline (Confirm disabled) · closed month (row notice) · done (counts, Undo with drain) · undo too late · gone/discarded «لم يعد هذا موجودًا.» · already confirmed on another device «تمّ» |
| B · Home to-do | «من Claude · n للمراجعة» · none (see §11.6 for the final list) |
| B · Phone From Claude screen | list · a row's profile sheet · approving · done · offline · error |
| C · Spent › From Claude tab | hidden (no drafts) · list · selected (bulk bar) · approving · approved (tab gone, toast with Undo) · offline · approve failed |
| C · Phone Recent strip | hidden · «من Claude · n» · Unsorted drafts |
| Spent › Expenses row | badge «أضافها Claude» (all alts) |
| Needs receipt | count tab · list · attach/waive (exist) · empty «لا شيء ينقصه إيصال.» |

---

## 5. Copy deck

Minimal; no explainer lines. Existing keys are reused where they exist (marked *exists*).

| Key (proposed) | Arabic | English | Hebrew |
|---|---|---|---|
| connect.title *exists* | ربط Claude | Connect Claude | חיבור Claude |
| connect.switch | السماح لـ Claude | Allow Claude | לאפשר ל-Claude |
| connect.rowOn | مفعّل | On | פעיל |
| connect.rowOnCount | مفعّل · {n} مرتبط | On · {n} connected | פעיל · {n} מחוברים |
| connect.rowOff | متوقف | Off | כבוי |
| connect.offConfirm.one | إيقاف Claude؟ يُفصل تطبيق واحد فورًا. | Turn off? 1 connected app loses access now. | לכבות? אפליקציה מחוברת אחת תאבד גישה מיד. |
| connect.offConfirm.other | إيقاف Claude؟ يُفصل {n} تطبيقات فورًا. | Turn off? {n} connected apps lose access now. | לכבות? {n} אפליקציות מחוברות יאבדו גישה מיד. |
| connect.offAction | إيقاف | Turn off | כיבוי |
| connect.offDone | توقف Claude | Claude is off | Claude כבוי |
| connect.offFailed | تعذّر الإيقاف. تحقّق من اتصالك وحاول مجددًا. | Couldn’t turn off. Check your connection and try again. | לא הצלחנו לכבות. כדאי לבדוק את החיבור ולנסות שוב. |
| connect.consentOff | ربط Claude متوقف لحسابك. | Connecting Claude is off for your account. | חיבור Claude כבוי בחשבון שלך. |
| connect.openAccount | فتح الحساب | Open Account | פתיחת החשבון |
| connect.urlLabel *exists* | عنوان MCP | MCP address | כתובת MCP |
| connect.share (phone) | مشاركة | Share | שיתוף |
| connect.appsEmpty *exists* | لا توجد تطبيقات مرتبطة بعد. | No apps connected yet. | עדיין אין אפליקציות מחוברות. |
| connect.intro *exists, change* | drop it (says "approve in the chat", only true in A) | | |
| fromClaude.title | من Claude | From Claude | מ-Claude |
| fromClaude.homeTodo.one / other | من Claude · سطر واحد للمراجعة / من Claude · {n} سطر للمراجعة | From Claude · {n} row(s) to review | מ-Claude · {n} שורות לבדיקה |
| fromClaude.sentAt | أُرسل {date} {time} | Sent {date} {time} | נשלח {date} {time} |
| fromClaude.suggested | مقترح | Suggested | מוצע |
| fromClaude.chooseProfile | اختر ملفًا | Choose profile | בחירת פרופיל |
| fromClaude.inOther | موجود في {profile} | Already in {profile} | כבר ב־{profile} |
| fromClaude.moveTo | نقل إلى… | Move to… | העברה אל… |
| fromClaude.perProfile | {profile} {n} | {profile} {n} | {profile} {n} |
| fromClaude.noReceipt | بلا إيصال | No receipt | בלי קבלה |
| fromClaude.withReceipt | مع إيصال | Receipt | עם קבלה |
| fromClaude.approveN (C, phone B) | اعتمِد {n} | Approve {n} | אישור {n} |
| fromClaude.push | أرسل Claude ‏{n} سطرًا للمراجعة | Claude sent {n} rows to review | Claude שלח {n} שורות לבדיקה |
| fromClaude.gone | لم يعد هذا موجودًا. | This is no longer here. | זה כבר לא כאן. |
| fromClaude.filterEmpty (A) | لا شيء من Claude في هذه الفترة. | Nothing from Claude in this period. | אין כלום מ-Claude בתקופה הזו. |
| statements.confirm / undo / doneTitle / confirmFailed / offline *exist* | تأكيد / تراجع / تمّ / لم يُضف شيء. حاول مجددًا. / غير متصل | | |
| statements.needs.* *exist* | ينقصها إيصال … | Needs receipt … | חסרה קבלה … |
| expenses.drawer.addedByClaude *exists* | أضافها {claude} | Added by {claude} | נוסף על ידי {claude} |
| phone settings row | Claude | Claude | Claude |

Agent-facing strings (English; Claude translates): the off refusal (F4); tool descriptions for the batch tool ("Use for more than 3 lines. Nothing is written until the person confirms in MTB3A. Show the reviewUrl as a link."). Hebrew needs a Hebrew speaker's review (MUT-686 rule).

---

## 6. Decisions (each with its principle and the research behind it)

1. **The switch sits at the top of the Connect Claude drawer, not as its own row.** One place for the person's Claude (Model 2). *Fewest decisions (3).* Notion keeps the switch and the list of who connected on one settings page (research 2.4).
2. **Turning off confirms only when something would be lost, and names the count.** No agents: off at once with Undo. *Undo instead of "are you sure?" (3); Calm (5).* Ramp makes consent and expiry explicit (2.3); DESIGN.md's in-place confirm.
3. **No "Read only / Full" choice in our UI.** The scope is chosen on the consent screen (exists) and shown per app («يقرأ فقط» / «يقرأ ويضيف»). *Nothing to set up (2).* Ramp asks at consent, not in settings (2.3).
4. **The phone can't connect; it can switch and copy the address.** Connecting happens where Claude runs. *Starts where they already are (1).*
5. **One receipt stays in the chat in every alternative** (F7). A review screen for one line is ceremony. *Fewest decisions (3).* Morning: photo in, lands ready (2.7).
6. **Unknown vendors are never guessed.** No suggestion = «اختر ملفًا»; it waits in To decide (B), is asked (A), or goes to Unsorted (C). *Nothing to set up (2)* by inference, never by guessing. Expensify's silent default causes "landed in the wrong place" complaints (2.5).
7. **After landing, Claude's rows are ordinary rows with the existing badge.** No separate "Claude area" inside a profile once approved. *Says only what's needed (8).* Dext publishes approved items into the books as normal entries (2.6).
8. **Receipts come later through doors that exist** (Needs receipt, email-in, Claude Code). No new upload UI. *Starts where they already are (1)*: the photo is on the phone. Research §5 (custom connectors can't send files).
9. **A batch waiting for review is the person's, even when rows target a co-owned profile.** Personal lines never show to a co-owner. *Model 2;* MUT-1362's own-profiles guardrail.
10. **No counts on the profile chip or in its sheet.** MUT-1389 AC2 ("exactly one mark, no other text") and "nothing on the chip". C's seed placement (chip › This profile › From Claude) moves to Spent and Home (§9).
11. **Home shows counts, never money.** Memory rule (no totals on home).
12. **Hebrew store vendor names stay as Claude typed them** (`dir="auto"`); the canonical vendor key is server-side (MUT-1390).

---

## 7. The three alternatives

### A · In the chat
- **Thesis:** the person is already talking to Claude, so they approve there, once, and rows go straight into their profiles.
- **Best at:** speed for people who trust their Claude; no context switch; least to build (suggest_profiles + tool descriptions + a Spent filter chip).
- **Costs:** a 30-row table in a chat is hard to check and fix; mistakes land in the books (and a co-owner's view) immediately; no batch undo (MCP edit/delete is Later); duplicates and closed months are explained in prose by Claude, not shown; phone sees only results. What Claude says isn't ours to word, so the approval moment's quality varies by client.
- **Learns from:** QuickBooks' connector (saved right away, check afterwards; research 2.1). Its cautionary side too.

### B · Review in MTB3A (recommended)
- **Thesis:** Claude does the reading and the guessing; MTB3A shows the batch once, in the statement review people already know, and nothing lands until they confirm.
- **Best at:** checking many rows (sections, per-row picker, bulk move, duplicates shown, closed-month notice), one Undo across profiles, phone parity, privacy on co-owned profiles. Reuses the most: MUT-794's review, MUT-1358's targets and undo, MUT-1359's picker, the phone invoice inbox's "Approve N".
- **Costs:** one hop out of the chat (a link); a new server object (a batch with no file) and a person-level route; a push to wire; batches that are never opened need expiry.
- **Learns from:** Dext's costs inbox with batch approval (2.6), Morning's "ready for the accountant" (2.7), research §4.3's hybrid.

### C · Drafts in each profile
- **Thesis:** Claude's rows land as drafts where they belong; each profile approves its own.
- **Best at:** respecting Model 2 literally (the profile's things in the profile); suits a firm where each profile is checked by a different person; no hop out of the chat.
- **Costs:** a draft state on expenses that every total, report, export, Books check, VAT and plan limit must exclude (the largest build and the biggest regression surface); approval spread over several profiles for one statement; Unsorted lines have no portal view; the chip sheet can't show where drafts wait (MUT-1389 AC2).
- **Learns from:** Expensify's per-workspace reports (2.5), Xero's draft documents (2.2).

---

## 8. Recommendation: B

1. **The job is "give it to my Claude once, approve once".** B is the only one where one statement means exactly one approval on a screen made for checking rows, on whichever device is at hand. A approves once but in a place made for talking; C splits one statement into one approval per profile.
2. **It reuses what's decided** (MUT-1358/1359 per-row profile, MUT-794's sections and undo, MUT-1362's name-only look-alike), so the statement upload and Claude's batch become one review, not two.
3. **Nothing lands unchecked**, which matters more here than speed: rows go into co-owned books and into VAT periods. QuickBooks' "saved right away" is the pattern research warned against.
4. **Phone parity for free:** the same review with the phone's existing "Approve N".
5. **A stays available for one receipt** (F7), so the fast path isn't lost.

What would change the recommendation: if Basel wants the epic's literal "Done when … approves rows in chat", A is the honest fit; if firms with a different checker per profile become the main users, C.

---

## 9. Rule conflicts and gaps noticed (for the planner)

1. **Epic "Done when" says "approves rows in chat".** B moves approval into MTB3A. If B is picked, the Done-when line needs rewording.
2. **Phone placement. SETTLED after the pick:** the Claude row goes under Account › Sign-in & security, next to Connected apps. (Was: the brief said Account › Settings; today the phone's Connected apps (Malafat) sits in Account › Sign-in & security (`account_security_screen.dart`). The wireframes follow the brief (Settings › Claude) and keep Malafat's list where it is. Two places for "connected apps" on the phone, …). The wireframe's phone row now sits there.
3. **Two Arabic names for one concept on the portal:** `connect.appsTitle` «التطبيقات المرتبطة» vs `connectedApps.title` «التطبيقات المتصلة». The phone uses «المرتبطة». Recommend «التطبيقات المرتبطة» everywhere.
4. **`connect.intro` says "when you approve it in the chat"**: true only in A. Drop it (minimal copy).
5. **MUT-1389 AC2** forbids counts in the chip sheet, so C's seed "chip › This profile › From Claude" is moved to Spent and Home.
6. **The portal has no Unsorted view.** A and B don't need one (unknowns are asked or decided in the review); C does.
7. **MCP tool descriptions** say "destination has no default: ask every time"; with suggestions (MUT-1390) they say "propose the suggestion, ask once for the set". In B the batch tool asks nothing in the chat.
8. **Push in B. SETTLED in §11.2.**

## 10. Placeholders for the moments-designer

- `[D? still: Connect Claude drawer's empty list: a small mark beside «لا توجد تطبيقات مرتبطة بعد.»]`: maybe nothing.
- `[D? icon: Claude row icon on You › Account and phone Settings]`: we can't use Anthropic's mark as our icon without checking brand rules; a generic "connected assistant" glyph from Brand v2.
- `[D? motion: B's Done pane: rows settle into their profiles' counts]`, reduced-motion: counts appear.
- `[D? haptic: phone Approve N success]`: the existing save haptic.
- `[D? still: B's "gone/discarded" empty state]`.

---

## 11. Post-pick refinement: B (2026-12-07)

Basel picked **B · Review in MTB3A**. A and C stay on the page behind the switcher, marked "Not refined", exactly as he saw them. B is the default.

### 11.1 The server object: a "From Claude" review is a statement read with no file

I reuse MUT-790's `BankStatementRead` rather than add a model, so the review, choices, Confirm, row keys, Undo and Needs receipt all come for free.

| Field / rule | Upload today | From Claude |
|---|---|---|
| `source` (new column, `'upload'` default) | `'upload'` | `'agent'` |
| `storageKey` | the file | `NULL` (no file; Claude.ai can't send one) |
| `fileSha256` | the file's hash | SHA-256 of the canonical lines (date, amount minor, currency, description, sorted). The same lines sent again to the same anchor profile return the same review: no second batch. |
| `status` | `PENDING` → `DONE` after OCR | `DONE` at creation; `result` holds the rows Claude sent, in the existing `StatementReading` shape, each with its `suggestedProfileId` from `suggest_profiles`. `printedTotal` is optional and drives the existing total-mismatch line. |
| `organizationId` (anchor) | the profile uploaded in | the profile most rows were suggested into; a tie or no suggestion falls back to the person's most recently opened writable profile. The anchor only says where the record lives. Every row has its own target (MUT-1358). |
| `uploadedByUserId` | the uploader | the person whose Claude sent it |
| Who sees it | everyone who can see the profile's statements | **the sender only.** The list and read routes filter `source='agent'` reads to `uploadedByUserId = me`. Co-owners, accountants and Malafat never see it, even on the anchor profile. It isn't listed in Spent › Statements. |
| Rows | ≤ 2,000 (existing `too_many_rows`) | the batch tool takes ≤ 500 lines per call. A larger set becomes more than one review. |
| Choices | `BankStatementChoice` | same, plus MUT-1358's `targetProfileId`. A row with no choice follows its suggestion; a row with no suggestion waits in «لتقرّر». |
| Confirm | MUT-1135 + MUT-1358 | the same transaction across target profiles. Entries carry `captureSource 'mcp'`, so the existing «أضافها Claude» badge shows. Row keys are recorded per target profile, so uploading the real statement later shows those rows as «موجودة في دفاترك». Closed-month refusal checked per target. **No scan metered**: there was no OCR. |
| Receipts | none | rows staged by Claude Code (`start_receipt_upload` before the batch) carry their receipt id; Confirm attaches it. The others land in each profile's Needs receipt. |
| Expiry | `expiresAt` 7 days | the same 7 days. On expiry it is deleted with nothing written. The tool result returns `reviewUrl` and `expiresAt`. A read-only `list_reviews` lets Claude say "still waiting" next time. |
| Undo | 30 s, all or nothing | the same (MUT-1358: all profiles or none, 409 `UNDO_TOO_LATE`). |
| Route | `/p/$id/expenses/statements/$readId` | `/from-claude/$readId`, outside any profile (like `/capture`). The chip is hidden there (MUT-1389 hides it on person-level routes). A back link names the profile you came from. |

Telemetry (server sink, counts only): `mcp_tool_called {tool:'send_for_review', lines, suggested}`, then `statement_confirmed {source:'agent', rows, profiles, suggestion_taken}` through the existing statement events.

### 11.2 The push: at most one per batch, under MUT-601

- **Only if unopened.** The push goes 15 minutes after the batch arrives, and only if the person hasn't opened the review on any device. The common case is Rana at her laptop clicking Claude's link, so no push is sent.
- **Quiet hours** (21:00–08:30, `quiet-hours.ts`): a batch that becomes due inside them waits until 08:30, and only if it's still unopened then.
- **Caps:** it counts as a system push under `REMINDER_CAP_PER_DAY/WEEK`, or `MOMENTS_PUSH_PER_*` when `MOMENTS_ENGINE` is on. When the cap is spent there is no push, and the Home to-do still carries it.
- **Respects Notifications:** it uses the reminders category, so turning reminders off silences it.
- **Lock-screen text is a count only:** «أرسل Claude ‏13 سطرًا للمراجعة». No vendor, no amount (MUT-601: no money on a lock screen).
- Never a second push for the same batch. None for a single receipt (F7).

### 11.3 Home to-do in every profile the batch touches

- **Touched** means the anchor, plus every profile that is a row's current target (suggested or chosen).
- **Same item everywhere:** «من Claude · 13 سطر للمراجعة» plus «أُرسل 7 كانون الأول 19:40», in each touched profile's Home › Receipts & to-dos and on the phone's Recent strip. The count is the whole batch, so it reads the same everywhere. Counts only, no money.
- **Sender only**, like the review.
- **Ends:** it disappears on Confirm, on discard, or at expiry. The earlier «من Claude · تمّ» row is dropped, because a 30 s Undo doesn't outlive a Home visit.

### 11.4 Undo across profiles

The Done pane shows «تمّ», one line per profile with its count (each linking to that profile's Needs receipt), and «تراجع» with the 30 s drain bar. This is the statement review's own rule (`UNDO_WINDOW_MS`, familiarity). Undo removes every entry in every profile or none; if any entry changed meanwhile, «لا يمكن التراجع الآن» (exists). After the window, fixes go through the expense drawer's Move and Delete (F9).

### 11.5 apple-design pass on B (each finding names its principle)

| # | Finding | Principle (apple-design) | Changes the plan? |
|---|---|---|---|
| 1 | The review must say where you came from and how to get out: a back link naming the profile, the title «من Claude» and the sent time. The chip is hidden (there's no single profile here). | Wayfinding (§16) | **Yes**: back link, chip hidden (was «كل الملفات»). |
| 2 | «موجودة في دفاترك» and «متروكة» start folded. «لتقرّر» comes first and open, so the one thing to do is the most obvious. | Simplicity, not minimalism: show the common path first (§16.6) | **Yes**: folded sections. |
| 3 | With no file to compare against, the person can't check Claude's reading. When Claude passes the statement's printed total, show the existing «الأسطر … · في الكشف …» line. | Responsibility: previews and checks with AI (§16.3) | **Yes**: optional `printedTotal` on the batch tool. |
| 4 | No "are you sure?" before Confirm. Undo for 30 s instead, all or nothing. | Agency: forgiveness over confirmation (§16.2) | No (kept). |
| 5 | A push the person doesn't need is noise: only if unopened for 15 min, never in quiet hours, under caps. | Multimodal: Utility, feedback only where it earns its place (§13) | **Yes**: §11.2 (was "one per batch"). |
| 6 | Changing a row's profile updates the footer counts and Confirm's state on the same frame. Confirm's press shows on pointer-down. The busy state appears only if the save takes over ~400 ms. | Response (§1) | No (build note). |
| 7 | Phone: the per-row profile sheet rises from the tapped pill's row and returns there. The bulk «نقل إلى…» sheet rises from the footer button. | Spatial consistency: anchored origins (§7) | No (build note for the moments-designer). |
| 8 | Phone bulk move: a «تحديد» mode as in the invoice inbox, cards become selectable, and the footer turns into «نقل n إلى…». Without it, moving 3 rows means 3 sheets. | Familiarity (phone invoice inbox) + Simplicity (§16.4, §16.6) | **Yes**: phone Select mode added. |
| 9 | Keep each platform's own verb: portal «تأكيد» (statement review), phone «اعتمِد n» (invoice inbox). | Familiarity: same thing, same place, per platform (§16.4) | No (decided, noted). |
| 10 | A closed month shows on the row the moment that profile is picked, not only when Confirm refuses. The person picks another profile there. | Feedback: warn before problems, validate inline (§16) | No (MUT-1200 notice reused; placement made explicit). |
| 11 | Done pane: rows settle into per-profile lines with a critically damped spring (damping 1.0, response ~0.4). Reduced motion: a cross-fade. Phone success haptic on the same frame as «تمّ». | Springs (§4), Reduced motion (§14), Harmony (§13) | No: placeholders for the moments-designer. |
| 12 | Phone cards keep 44 pt targets. The whole pill row is the tap target. At the largest Dynamic Type the amount wraps under the vendor instead of truncating. | Flexibility (§16.5) | No (build note). |

### 11.6 Final state inventory (B)

| Screen | States |
|---|---|
| Review `/from-claude/$id` (portal) | loading · ready (To decide open; Already in your books and Skipped folded) · totals line (only with `printedTotal`; mismatch uses the existing wording) · rows selected (bulk «نقل إلى…») · all decided (Confirm enabled) · a row targets a closed month (row notice, Confirm disabled) · confirming (busy after 400 ms) · confirm failed (banner) · offline (banner, Confirm disabled, choices kept on the server as they're made) · done (per-profile counts + Needs receipt links + Undo 30 s) · undo too late · confirmed on another device («تمّ», no Undo) · gone / expired («لم يعد هذا موجودًا.» + back) · unreachable (Retry) · not yours (404, same as gone) |
| Phone From Claude screen | list (To decide first) · profile sheet for a row · Select mode · bulk «نقل n إلى…» sheet · approving · done (+ Undo) · confirmed elsewhere · offline · error · gone |
| Phone push | sent (count only) · held for quiet hours to 08:30 · not sent (opened already, or cap spent) |
| Home to-do (each touched profile, sender only) | «من Claude · n سطر للمراجعة» · none |
| Phone Recent strip | same as the Home to-do |
| Phone Account › Sign-in & security › Claude | on «مفعّل» · on with n «مفعّل · n مرتبط» · off «متوقف» |
| Connect Claude (portal drawer and phone screen) | unchanged from §4 |

### 11.7 Copy additions and changes (B)

| Key | Arabic | English | Hebrew | |
|---|---|---|---|---|
| fromClaude.back | ‹ {profile} | ‹ {profile} | ‹ {profile} | new |
| fromClaude.select (phone) | تحديد | Select | בחירה | reuses invoiceInboxSelect |
| fromClaude.moveN (phone) | نقل {n} إلى… | Move {n} to… | העברת {n} אל… | new |
| fromClaude.moveSelected (sheet title) | نقل المحدد إلى | Move selected to | העברת הנבחרים אל | new |
| fromClaude.homeTodo | من Claude · {n} سطر للمراجعة | From Claude · {n} rows to review | מ-Claude · {n} שורות לבדיקה | plural forms per locale |
| fromClaude.push | أرسل Claude ‏{n} سطرًا للمراجعة | Claude sent {n} rows to review | Claude שלח {n} שורות לבדיקה | unchanged; count only |
| statements.totalMismatch | الأسطر: {read} · في الكشف: {printed} | Rows read: {read} · Statement says {printed} | השורות: {read} · בדף החשבון: {printed} | exists (he to check) |
| statements.undoTooLate | لا يمكن التراجع الآن | Can't undo now | אי אפשר לבטל עכשיו | exists |
| fromClaude.homeDone | removed | | | dropped |

Agent-facing (English; Claude relays): the batch tool's description says "Use for more than 3 lines. Nothing is written until the person confirms in MTB3A. Show reviewUrl as a link. Pass printedTotal when the statement prints one." The result includes `reviewUrl`, `expiresAt`, and counts `{suggested, toDecide, alreadyInBooks}`.

### 11.8 What changed from what Basel saw (B)

1. **Phone row moved** from Account › Settings to Account › Sign-in & security, next to Connected apps.
2. **Review header:** a back link to the profile you came from. The profile chip is hidden (was «كل الملفات»).
3. **Folded sections:** «موجودة في دفاترك» and «متروكة» start folded.
4. **Totals line:** shown when Claude passes the statement's printed total.
5. **Phone Select mode** with bulk «نقل n إلى…» (the profile sheet now also serves several rows).
6. **Push rules:** only if unopened after 15 minutes, held through 21:00–08:30, under the MUT-601 / moments caps. The seeded times moved from 21:40 to 19:40 (push 19:55), because 21:40 falls in quiet hours. A new Edges state, «بعد 21:00», shows the 08:30 push.
7. **Home:** the «من Claude · تمّ» row is gone; the to-do leaves on Confirm.
8. **Expiry:** an unconfirmed batch is deleted after 7 days (was 30), matching the statement read.
9. **Server object settled:** a statement read with `source='agent'`, no file, sender-only, not listed in Statements, not metered, `captureSource 'mcp'`.
10. **A and C** are marked "Not refined" on the page.
