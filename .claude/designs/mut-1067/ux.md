# MUT-1067 Receipts by email: UX, IA and flows

ux-architect (epic-ops, for "Plan · MUT-1067"), 2026-12-02. Status: **three alternatives, waiting for Basel's pick.**
Wireframes: `wireframes.html` (same folder; A/B/C, عربي/English/עברית, light/dark, 11 clickable states, portal + phone at 390×844).
Copy: `copy-deck.md`. Art: `claude-design-brief.md` (draft).
Inputs: `research.md`, `shape.md`, `code-today.md`, Basel's decisions (memory `receipts-by-email-whatsapp-epics`), the MUT-1006 ux/wireframes as the format, the app's arb files and the portal's `ar.json`/`en.json` for the names already in use.

Nothing below reopens a decision Basel made: one shared `receipts@mtb3a.com`, verified senders (account email on by default, extra addresses by link), one profile per sender, DMARC fail files nothing, unknown senders dropped silently, everything lands in To review, per-shop rules for everyone and AI only if opted in, every paid plan with a monthly cap, not Starter, the brand and feature lines.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The feature | الإيصالات بالبريد | Receipts by email | קבלות במייל | Settings row, page title, plan-limit row. |
| The address | عنوان الإيصالات | Receipts address | הכתובת לקבלות | Always shown in full: `receipts@mtb3a.com`. [native check ar/he] |
| A sender | عنوان (من «عناوينك») | address (in "Your addresses") | כתובת (ב«הכתובות שלכם») | The list is **Your addresses / عناوينك / הכתובות שלכם**. Research proposed «العناوين الموثَّقة»; the status chip carries "verified" instead, so the list name stays short. |
| Sender states | موثَّق · بانتظار التأكيد · انتهت صلاحية الرابط · متوقّف | Verified · Waiting for confirmation · Link expired · Paused | מאומתת · ממתינה לאישור · פג תוקף הקישור · מושהית | "Paused" = the profile it points to can't take receipts (read-only, lost access). |
| The account email | بريد الحساب | Account email | המייל של החשבון | A sender that exists from day one, with an on/off switch, never removed. |
| The emails history | آخر الرسائل | Recent emails | מיילים אחרונים | The planner's "arrivals". One row per email from a verified or pending sender. |
| An email's outcome | للمراجعة · موجود مسبقًا · تجاوز حدّ الشهر · ليس إيصالًا (تحديث شحن / استرداد / إلغاء) · لم يُسجَّل | To review · Already here · Over this month's limit · Not a receipt (Shipping update / Refund / Cancellation) · Not filed | לבדיקה · כבר קיימת · מעבר למכסה · לא קבלה (עדכון משלוח / החזר / ביטול) · לא נשמר | **"filed" in the planner's list is shown as To review**, the existing state name. «مُسجَّل»/Filed already means *approved* in the receipts list (`receiptsStatusFiled`); using it for "arrived" would say the receipt was approved when it wasn't. |
| The source label | من البريد | From email | מהמייל | On a receipt row and in the review. |
| The original email | الرسالة الأصلية | Original email | המייל המקורי | Opens a PDF: the rendered body (and, for attachment receipts, the body that came with it). |
| The cap | حدّ هذا الشهر | This month's limit | המכסה החודשית | Count vs limit, never money: «38 من 100 هذا الشهر». |
| Gmail's request | طلب Gmail للتأكيد | Gmail confirmation | אישור Gmail | Shown only to the verified sender who asked. |
| Automatic forward | إعادة توجيه تلقائية | Forward automatically | העברה אוטומטית | Uses Gmail's and Outlook's own words for the verb (research §3). |

Existing names reused unchanged: **To review = للمراجعة / לבדיקה / To review**, «لا شيء للمراجعة.», Receipts = الإيصالات / קבלות, Profile = الملف / פרופיל, «أنت غير متصل.», See plans = «اطّلع على برامج الاشتراك». No Inbox, Drafts, Pending or Unsorted.

### Where it lives (all three alternatives share these anchors; they differ in which one is the *home*)

| Surface | Anchor | A | B | C |
|---|---|---|---|---|
| Portal | You › Account › row «الإيصالات بالبريد» (`/you/account/email-receipts`) | **Home**: full page | Row opens the same drawer as the receipts strip | **Home** after setup: full page |
| Portal | Receipts gallery (`/p/:id/expenses/receipts`) header | Empty state only: one line + address + Copy | **Home**: email strip above the list → drawer (Address · Your addresses · Recent emails) | Empty state: "Set up" button → guided setup |
| Portal | Home To review strip (`ToReviewGroup`) | — | — | — (no money, no feature promo on home) |
| Phone | Settings › Account › row | **Home**: full screen | Row opens the same sheet | **Home** after setup |
| Phone | Receipts (`receipts_tab.dart`) header and empty state | Empty state line + Copy | **Home**: envelope button + one-line strip → sheet | Empty state "Set up" → guided setup |
| Phone | Capture's add menu (Scan a receipt / Choose photo …) | — | New item «من البريد» → the sheet | New item «من البريد» → guided setup, then the screen |
| Profile children (portal `/you/<profile>`) | A profile's own row lists the senders that point to it (read-only, links to the page) | same | same | same |
| Client books (accountant) | Client › «الإيصالات بالبريد» | Section on the client page | Strip on the client's receipts | Section on the client page |
| Email | Welcome email (paid trial) and upgrade-confirmed email | One line + address | same | same + "Set up" button to the guided setup |
| Push (phone) | Gmail confirmation only | ✓ | ✓ | ✓ |

**Never on**: the home screen totals, the receipts list rows beyond the source label, Starter (except the upgrade row, §3.2), signed-out local mode.

### What links to what

- Address → Copy (clipboard) · Save as contact (phone: vCard "MTB3A receipts") · mailto on desktop is not offered (forwarding, not composing).
- A sender row → profile picker · Resend link (pending/expired) · Remove (Undo).
- A Recent-emails row → the receipt in To review (outcome To review or Already here) · the original email (any outcome that kept one) · the sender row (Not filed).
- A receipt with "From email" → Original email · the Recent-emails row it came from (portal only, small link "من {sender}").
- Cap line → See plans.
- Gmail card → Google's confirmation link (external), then the card turns into "Forwarding confirmed" for 24h and disappears.

---

## 2. Journey

**Rana, owner of استوديو نور (Business plan), phone first, Arabic.**

1. **First time, phone.** She upgraded on Sunday. The upgrade-confirmed email carries one line, «أعِد توجيهها، والباقي علينا.», and the address. On Monday an AliExpress order confirmation (US$23.40) lands in Gmail. She opens MTB3A to add it the old way. In **B** the receipts screen shows the strip «receipts@mtb3a.com · نسخ» above «لا شيء للمراجعة.»; in **A** the same line sits only in the empty state; in **C** a sheet already greeted her after the upgrade ("Just forward.", Copy, then "Waiting for your first email…").
2. She copies, goes back to Gmail, taps Forward, pastes, sends. Her account email `rana@gmail.com` is verified by default and points to her personal profile, so this one goes there. In **C** the waiting row flips to «وصلت · AliExpress · US$23.40» within the minute; in **A/B** the next time she opens Receipts it's in To review with «من البريد».
3. She opens it, sees the vendor, date and amount read by the AliExpress rule, taps «الرسالة الأصلية» to check it was the order and not the shipping mail, approves.
4. **Second address.** Her supplier invoices go to `office@nour-studio.co.il`. She adds it, picks the profile استوديو نور, gets «أُرسل الرابط إلى office@…». The link arrives in the office mailbox on the desktop; she confirms there. The row turns «موثَّق».
5. **Auto-forward (desktop, month-end).** In Gmail she makes a filter for `aws-billing@` and `bezeq`. Gmail sends its confirmation mail to our address. MTB3A detects it and shows, only to her (because `office@…` is hers and verified): «يطلب Gmail تأكيد إعادة التوجيه من office@…» [أكِّد في Gmail]. One click, done. Phone gets the same as a push.
6. **The hundredth time.** She forwards without opening MTB3A. At month-end on the desktop she opens Receipts › To review: 14 waiting, each «من البريد». She approves them one after another. Once, a forwarded Amazon "Shipped" mail doesn't appear; Recent emails says «ليس إيصالًا · تحديث شحن», so she doesn't wonder. On the 24th the Bezeq invoice she forwarded twice shows «موجود مسبقًا».
7. **Cap.** In a busy month she reaches 500. The line becomes «اكتمل حدّ هذا الشهر · يتجدّد 1 كانون الثاني», she gets one email saying the same, and later emails show «تجاوز حدّ الشهر» in Recent emails (what then happens to them is Q-B1).

**Her accountant, Samer** (accountant access to استوديو نور): on his desktop, in Client books › استوديو نور, he adds his own `samer@cpa-office.co.il` pointing to استوديو نور (a sender is always an address the forwarder controls, never a supplier's), confirms the link, and forwards the client's invoices that reach him directly. Rana sees that row in her list as «أضافه سامر». (Product question Q-B2: this widens the read-only grant.)

Phone vs desktop: the phone is for the one-off forward and the Gmail confirmation push; the desktop is for adding addresses (the verification link often lands on a desktop mailbox), auto-forward rules, and month-end review side by side with the original email.

---

## 3. Flows and edges

### 3.1 First run (paid plan)
1. The account email row exists, on, pointing to the **default profile** (Q-B3: recommended = the profile the person is in when they first open the feature; on the phone, the default capture profile; if the person has only a personal profile, that one).
2. A: the receipts empty state shows the address + Copy; the page is under You › Account. B: the strip shows expanded (card form) until the first email arrives, then collapses to one line «آخر رسالة 09:14 · 38 من 100». C: a one-time guided sheet (after upgrade, or the first time Receipts opens on a paid plan), steps *Copy → Forward one email now → (optional) Forward automatically*; step 2 shows "Waiting for your first email…" and turns into the arrival row. Skippable at every step ("Later"), never shown again once skipped or done.
3. `receipt_email_onboarding_seen` fires on the first render of the card/strip/sheet.

### 3.2 No plan / Starter → upgrade
- Starter has no strip, no menu item, no empty-state line.
- One row stays in You › Account (portal) and Settings › Account (phone): «الإيصالات بالبريد» with «في الخطط المدفوعة» and [اطّلع على برامج الاشتراك]. Reason: research avoid #3 (hidden gates). This differs from MUT-1006's "Starter sees nothing"; flagged in §6 decision 9.
- If a Starter account email forwards anyway: the sender is known, so it's logged «لم يُسجَّل · ليس في خطتك» in Recent emails and, once a month, one email with See plans. Nothing is stored.
- After upgrading: the upgrade-confirmed email carries the address; in C, the guided sheet opens on the next app/portal visit.

### 3.3 Add an address → pending → expired → resend
1. [أضف عنوانًا] → email field + profile picker (defaults to the current profile) → [أرسِل الرابط].
2. Inline validation on the field (not on submit): malformed → «تحقّق من العنوان.»; already on your list → «موجود في قائمتك.»; a plus-address (`name+x@gmail.com`) is accepted as written.
3. Row appears at once as «بانتظار التأكيد» with [أعِد إرسال الرابط]. Toast «أُرسل الرابط إلى {email}».
4. The link opens a portal page: one line «تم التوثيق · {email} ← {profile}» and an Open button. Works signed out (the token is the proof), so it works on whichever device the mailbox is on.
5. Expiry (technical, planner: 7 days recommended): row turns «انتهت صلاحية الرابط» with [أعِد إرسال الرابط]. Resend invalidates the old link. Resend is rate-limited; when limited, the button is disabled with «حاول بعد قليل».
6. Mail arriving from a pending address is **not filed** and shows in Recent emails «لم يُسجَّل · أكِّد {email} أولًا» (research: close Expensify's silent non-arrival). It is not stored; forwarding it again after confirming is the fix.

### 3.4 Address already used by another account
- The UI never says so (that would reveal another account exists). The row goes to pending as usual.
- The verification email to that address says, instead of the button: «هذا العنوان مضاف إلى حساب آخر في متابعة. أزِله من هناك أولًا.» That person is the only one who learns it, and they own the mailbox.
- Within one account, an address points to one profile; "moving" it = changing the profile on the row (no re-verification).

### 3.5 Remove / turn off
- Extra address: row menu → إزالة. It disappears at once with a toast «أُزيل {email}» [تراجع] (no "are you sure?"). After the toast, mail from it is dropped like any unknown sender.
- Account email: a switch, not removal. Off = mail from it is dropped. Row says «متوقّف».
- Removing an address doesn't touch receipts already in To review.

### 3.6 Profile lost write access
- Causes: a business profile goes read-only (plan lapsed, trial ended), the person was removed from a shared profile, an accountant's grant ended.
- The sender row turns «متوقّف · «{profile}» للقراءة فقط» with [اختر ملفًا] (personal profiles are always writable, so they're always offered).
- Mail meanwhile: Recent emails «لم يُسجَّل · الملف للقراءة فقط». Not stored.
- Removed from the profile entirely: the row's profile shows «لا وصول» and the same picker.

### 3.7 Over the cap
- The count line under the address: «38 من 100 هذا الشهر»; at ≥80%, butter colour, same text; at the cap: «اكتمل حدّ هذا الشهر · يتجدّد 1 كانون الثاني» + [اطّلع على برامج الاشتراك].
- One cap email per month (copy deck §5).
- Each later email: Recent emails «تجاوز حدّ الشهر». **Q-B1** decides what happens to it: (a) recommended, it waits and lands in To review on the 1st or right after an upgrade, kept up to 31 days; or (b) not filed, forward again next month.
- The cap is the **profile's plan** the sender points to (the books the receipt goes into), not the forwarder's; this mirrors MUT-1006 §3.14.
- An email with 3 attachments counts as 3 receipts; if only 1 fits under the cap, 1 lands and the row says «1 من 3 · تجاوز حدّ الشهر».

### 3.8 Duplicate
- Same Message-ID + content hash, or same shop + order number: nothing new is created. Recent emails «موجود مسبقًا» → opens the existing receipt (in To review or filed). Not counted against the cap.

### 3.9 Not a purchase
- Shipping, delivery, refund, cancellation: not created, not counted. Recent emails «ليس إيصالًا · تحديث شحن / استرداد / إلغاء» with [الرسالة الأصلية] so the person can check.
- Nothing recognisable at all (a newsletter, a reply chain with no receipt): «لا إيصال فيها».
- Refunds are not turned into income in v1 (out of scope; the row only tells).
- Classifier unsure → it **does** create the receipt (To review is the safety net; a wrong "skip" is invisible, a wrong "create" is one tap to delete).

### 3.10 Gmail forwarding confirmation
1. A Gmail filter sends `forwarding-noreply@google.com` mail to our address naming the requesting address.
2. If that address is a **verified** sender of this account: show the card «يطلب Gmail تأكيد إعادة التوجيه من {email}» [أكِّد في Gmail] where the feature lives (A/C: top of the page; B: the strip turns lavender), plus one push on the phone. Not in To review, not a receipt, not counted.
3. If the address is pending: the card waits until it's verified (the link is valid ~7 days on Google's side).
4. If unknown: dropped, like any unknown sender.
5. After the tap: «تمّ تأكيد إعادة التوجيه» for 24h, then gone. Outlook needs no confirmation.
6. If the spike can't prove auto-forward attribution (shape risk 1), the whole "Forward automatically" row and this card are hidden; nothing else changes.

### 3.11 Offline phone
- The screen/sheet renders from the last cached state with «أنت غير متصل.» at the top.
- Copy and Save as contact work. Add, Resend, Remove, the profile picker are disabled (not hidden).
- Recent emails shows the cached list with «آخر تحديث {time}».
- "Original email" on a receipt: the existing «اتصل بالإنترنت لفتح هذا الإيصال.»

### 3.12 Accountant on a client profile (needs Q-B2)
- In Client books › {client}: section «الإيصالات بالبريد» lists the senders that point to this client's profile, the address, Copy, [أضف عنوانًا] (the profile is fixed to this client), and Recent emails filtered to this profile.
- The accountant can remove only the addresses they added. The owner sees them with «أضافه {name}» and can remove them.
- Cap: the client profile's plan. A Starter client profile: the section shows «في الخطط المدفوعة» with no add button.
- When the grant ends, their senders for that profile are paused (§3.6).

### 3.13 Receipt in To review, and the original email
- Row: vendor, amount, date as today, plus the small label «من البريد» (lavender chip on portal, text on phone; text, not colour alone).
- Review (portal drawer / phone sheet): the preview is the attachment, or the rendered full-length PDF of the body for order emails. Above the fields: «من البريد · rana@gmail.com · 28 تشرين الثاني» and [الرسالة الأصلية].
- Several attachments from one email: «1 من 3 من هذه الرسالة» with prev/next.
- Portal: the original opens in the same drawer, replacing the preview pane, with a back control (spatial: comes from and returns to the preview). Phone: a full-screen viewer pushed from the sheet, closing back to it.
- Delete in review is the existing delete; deleting doesn't add the email to any block list.

### 3.14 Second device, multiple profiles
- Everything is server-side; phone and portal agree at the next load. The Gmail push goes to every signed-in phone of that account; the first tap clears it everywhere.

---

## 4. State inventory

| Screen | States |
|---|---|
| Email-in home (A: page/screen; B: drawer/sheet; C: page after setup) | Starter: one row + See plans. Loading: skeleton rows. Loaded: address, count line, Your addresses, Recent emails. Empty history: «لا رسائل بعد.». Gmail request: card on top. Near cap (≥80%): butter count line. At cap: cap line + See plans. Offline: banner, write actions disabled. Load failed: existing «تعذّر التحميل» pattern + Retry. |
| Address block | Normal. Copied (button reads «نُسخ» 2s, haptic light). Contact saved (phone). |
| Sender row | Account email on / off. Verified. Waiting for confirmation (+Resend). Link expired (+Resend). Resend limited. Paused (read-only profile / no access) (+Choose profile). Added by {name} (accountant). Removing (toast with Undo). |
| Add address form | Empty. Invalid (inline). Already on your list (inline). Sending (button busy). Sent (row appears, toast). Failed (toast «تعذّر الإرسال. حاول مرة أخرى.»). Offline (disabled). |
| Recent emails row | To review → receipt. Already here → receipt. Over this month's limit. Not a receipt · Shipping update / Refund / Cancellation. No receipt in it. Not filed · confirm {email} first. Not filed · profile is read-only. Not filed · not on your plan. File over 10 MB. Partial: «1 من 3 · …». |
| Receipts list (portal gallery / phone tab) | Existing states + «من البريد» label per email receipt. Empty with feature (A: line; B: expanded strip; C: Set up button). Empty, Starter: unchanged. |
| Review (drawer / sheet) | Existing + From email line + Original email. Several attachments (n of total). Original open (portal pane / phone viewer). Original offline. Original gone (existing «لم يعد هذا الإيصال متاحًا.»). |
| Verification landing page | Confirmed. Expired (+ «اطلب رابطًا جديدًا من التطبيق.»). Already confirmed. Address in use elsewhere (also in the email). |
| Guided setup (C only) | Step 1 address. Step 2 waiting → arrived (or "Later"). Step 3 auto-forward: provider buttons; Gmail request detected inline; done. Skipped. |
| Gmail card | Request. Confirmed (24h). Sender pending (hidden until verified). |

---

## 5. Decisions (each with principle + research)

1. **Status "To review", never a new name; the "filed" outcome is shown as To review.** *Says only what's needed* + *Familiarity* (Apple §16.4: same thing, same name). Research §3: housekeeper's glossary; Morning «לאישור», Wafeq مسودة prove the draft-to-approve state; ours already exists.
2. **The address is shown in full with Copy, plus Save as contact on the phone.** *Starts where they already are* (the person pastes it in their mail app). Research: Morning's copy button and "save as contact" tip, turned from a tip into a button (no explainer).
3. **A history with an outcome per email.** *Survives interruptions* / *Calm* (quiet, but answers "did it arrive?"). Research: Dext's submission history; avoid Expensify's silent non-arrival.
4. **Unknown senders leave no trace; pending senders leave one line.** Basel's rule + *Responsibility* (no backscatter). Research §5: closing the gap in-app, not by replying.
5. **"Address in use" is said only to the mailbox owner, in the verification email.** *Responsibility* (no account enumeration). Research: Ramp/Expensify verification by code to the address itself.
6. **Remove has Undo, not "are you sure?".** *Fewest decisions* / Apple *Agency* (§16.2).
7. **Gmail's confirmation is detected and shown only to the verified sender who asked, with one button and a push.** *Nothing to set up*. Research §5: SUMIT/Dext/QuickBooks/Concur all fail here; this is the gap to own.
8. **Unsure classification still creates a receipt.** *Agency*: a wrong skip is invisible, a wrong create is one delete. Research §4: several mails per order (Amazon/eBay), the classifier will be imperfect.
9. **Starter sees one row with See plans, nowhere else.** Research avoid #3/#5 (hidden gates, top-plan hiding). Trade-off vs MUT-1006 "Starter sees nothing": there the AI is an invisible enhancement; here the feature is an address people must know about, and upgrade emails mention it. Confirm with Basel if he wants "nothing" again (Q-B4).
10. **The cap belongs to the profile the receipt lands in.** Consistency with MUT-1006 §3.14. Count, never money (no-totals rule).
11. **No "valid tax document" wording anywhere.** *Responsibility*. Research §3 tax note.
12. **Original email opens where the preview was, and returns there.** Apple *Spatial consistency* (§7).
13. **Auto-forward is a row with provider buttons, not instructions in the UI.** *Says only what's needed*; the steps live in the help page (MUT-1079). Research avoid #6 (SUMIT pushing setup onto people).

### Alternatives (wireframes)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · Quiet setting** | Email-in is a setting: a page under You › Account and Settings › Account; receipts only gain a label and an empty-state line. | Calm; nothing new in daily screens; cheapest to build. | Discovery: people who never open settings never learn the address; history is two levels away from where they wonder "did it arrive?". | Ramp, Expensify, Concur (settings › email receipts). |
| **B · Where receipts land** (recommended) | The address and its history live on the Receipts screen itself: a strip that is a card until the first email, then one quiet line (last received · count); tapping it opens one sheet/drawer with Address · Your addresses · Recent emails. Capture's add menu gets «من البريد». | *Starts where they already are*: the person adding a receipt sees the address at that moment; "did it arrive?" is answered next to To review; cap and Gmail states have a natural home. | One permanent line on the receipts screen; a second door (Settings row) to the same sheet. | Morning (Expenses › + › «מהמייל» › copy), Wafeq (smart address beside the inbox), Dext's history. |
| **C · Guided first forward** | A one-time proactive moment after upgrade: Copy → forward one email now and watch it arrive live → optionally set up auto-forward (Gmail confirmation handled inline). Afterward it lives in settings like A. | Activation: proves it works in the first minute; the best place for auto-forward and Gmail confirmation. | One more moment after the upgrade; live waiting needs polling/push; afterward has A's discovery cost; if skipped, it's gone. | Dext/Hubdoc onboarding, the Gmail-confirmation gap (research §5). |

**Recommendation: B.** It is the only one where the address, the "did it arrive?" answer and the cap all sit where receipts are reviewed, which serves the two jobs that matter most after setup (forward in one tap; know what happened). It keeps calm by collapsing to one line after the first email. If Basel likes C's live "waiting for your first email" moment, it fits inside B's sheet as the empty Recent-emails state without changing B's shape.

---

## 6. Product questions for Basel (beyond the pick)

- **Q-B1 Over-cap emails:** (a) held up to 31 days and land on the 1st / after upgrade (recommended), or (b) not filed. Affects storage and copy.
- **Q-B2 Accountant adds senders for a client profile:** the planner's brief allows it, but accountant access is view/download only (MUT-558 decision). Recommended: allow, limited to their own addresses and that client's profile, visible to the owner as «أضافه {name}».
- **Q-B3 Which profile the account email points to by default:** recommended: the profile they're in when they first open the feature (phone: default capture profile); changeable on the row.
- **Q-B4 Starter:** one row with See plans (recommended) vs nothing at all (MUT-1006 precedent).
- From shape (already listed by the planner): Q2 cap defaults, Q3 whether email receipts also count on the scan meter.

---

## 7. QA scenarios (catalog-ready: steps as the person says them → promised outcome)

### Phone (`qa/features/ios/receipts.yaml`, `settings.yaml`)
1. **Copy the address.** "I open Receipts, tap the email strip (B) / Settings › Receipts by email (A/C), tap Copy." → the button reads «نُسخ» and the clipboard holds `receipts@mtb3a.com`.
2. **A forwarded order waits in To review.** (Seeded inbound email via the QA intake endpoint, from the account email.) "I open Receipts › To review." → the AliExpress row shows US$23.40, «من البريد»; opening it shows the From line and Original email.
3. **Open the original email.** "I open the receipt and tap Original email." → a viewer shows the rendered email; closing returns to the review sheet.
4. **Add a second address.** "I add office@nour-studio.co.il for استوديو نور and send the link." → the row shows «بانتظار التأكيد» and a toast «أُرسل الرابط إلى …».
5. **Expired link, resend.** (Seed an expired pending row.) "I tap Resend link." → the row returns to waiting and the toast shows.
6. **Remove and undo.** "I remove an address, then tap Undo." → the row is back as it was.
7. **What happened to my email.** (Seed history: shipping, duplicate, over limit.) "I open Recent emails." → each row shows its outcome text; Already here opens the existing receipt.
8. **Gmail confirmation.** (Seed a Gmail confirmation for a verified sender.) "I open the email strip/page." → the Gmail card shows with Confirm in Gmail; a pending sender's request does not show.
9. **Cap reached.** (Seed count = limit.) → the count line reads «اكتمل حدّ هذا الشهر · يتجدّد 1 كانون الثاني» with See plans.
10. **Starter.** → no strip, no add-menu item; Settings › Account shows the row with See plans.
11. **Offline.** (Airplane mode after load.) → «أنت غير متصل.», Copy still works, Add is disabled.
12. **Arabic RTL + largest text** on QA iPhone Small: the address never truncates (wraps or scales), buttons stay ≥44pt.

### Portal (`qa/features/portal/receipts.yaml`, `you.yaml` / new `email-receipts.yaml`, `paid-caps.yaml`)
1. **Address and Copy** on the receipts gallery strip (B) / You › Account page (A/C) → copied, «نُسخ».
2. **Seeded email receipt in To review** → row with «من البريد»; drawer shows From line; Original email replaces the preview and Back returns.
3. **Several attachments** → «1 من 3 من هذه الرسالة» with next/prev.
4. **Add address, confirm link in a second tab** → the landing page says confirmed; the row turns «موثَّق».
5. **Address in use by another account** → the UI shows waiting as usual; the captured verification email carries the in-use line and no confirm button.
6. **Profile read-only** (seed lapsed business profile) → the row shows «متوقّف» with Choose a profile; history shows «لم يُسجَّل · الملف للقراءة فقط».
7. **Accountant on a client** (if Q-B2 = allow) → Client books › client shows the section; the added row shows on the owner's side «أضافه …».
8. **Cap email** (paid-caps) → the cap notice email is captured once per month, not per email.
9. **Unknown sender** → nothing appears anywhere (no row, no email out).
10. **Hebrew** (`HEBREW_UI` on) → strings render RTL, «מהמייל» label, no English fallback.
