# MUT-1067 Receipts by email: UX, IA and flows

ux-architect (epic-ops, for "Plan · MUT-1067"), 2026-12-02.
**Status: B "Where receipts land" picked by Basel 2026-12-02; refined.** A and C are dropped (a collapsed "Not picked" note in the wireframes).
Wireframes: `wireframes.html` (B only; 50 states; عربي/English/עברית; light/dark; phone 390×844, small phone 375×667, iPad portrait, iPad landscape, portal; reduce-motion and largest-text toggles).
Copy: `copy-deck.md`. Art: `claude-design-brief.md` (final, B).
Inputs: `research.md`, `shape.md`, `plan.md`, `code-today.md`, memory `receipts-by-email-whatsapp-epics`, the Hebrew glossary (mini-crm `docs/i18n/he-glossary.md`), the app's arb files and the portal's `ar.json`/`en.json`, `MMotion` and `layout_breakpoints.dart`, `form_sheet.dart` (MUT-342).

**Basel's decisions folded in (his answers, 2026-12-02):**
- Layout **B**.
- Over cap **A**: emails over the monthly limit are **held** up to 31 days and file themselves into To review on the 1st or right after an upgrade.
- **Starter** gets one settings row with See plans and nothing else.
- **Caps**: Solo 50, Business 200, Firm 1000 emailed receipts a month, on their own meter (not the scan meter). An AI read of an emailed receipt still counts on the shared `aiReadsPerMonth`. Caps are plan-limit data (MUT-950), editable without code. The UI never hard-codes them: copy uses `{used}`/`{cap}`; the wireframes show example counts, labelled.

**Still pending Basel**, recommended answers used until he says otherwise:
- **Q-B2** An accountant may add their own sender addresses for a client profile. Recommended: allow; the owner sees «أضافه {name}». *pending Basel*
- **Q-B3** The account email's default profile is the profile they're in when they first open the feature. Technical default, taken by the planner (RULES §3); not asked.

Nothing below reopens an earlier decision: one shared `receipts@mtb3a.com`; verified senders; one profile per sender; DMARC fail files nothing; unknown senders dropped silently; everything lands in To review; per-shop rules for everyone, AI only if opted in; the brand and feature lines.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The feature | الإيصالات بالبريد | Receipts by email | קבלות במייל | Sheet title, Settings row. |
| The address | عنوان الإيصالات | Receipts address | הכתובת לקבלות | Always shown in full, LTR-isolated: `receipts@mtb3a.com`. |
| A sender | عنوان (في «عناوينك») | address (in "Your addresses") | כתובת (ב«הכתובות שלכם») | The status chip carries "verified". |
| Sender states | موثَّق · بانتظار التأكيد · انتهت صلاحية الرابط · متوقّف | Verified · Waiting for confirmation · Link expired · Paused | מאומתת · ממתינה לאישור · פג תוקף הקישור · מושהית | Paused = the profile can't take receipts. |
| The account email | بريد الحساب | Account email | המייל של החשבון | Exists from day one. It has a switch and is never removed. |
| The history | آخر الرسائل | Recent emails | מיילים אחרונים | One row per email from a verified or waiting sender. |
| Outcomes | للمراجعة · موجود مسبقًا · بالانتظار حتى {date} · ليس إيصالًا · لا إيصال فيها · لم يُضَف · … | To review · Already here · Held until {date} · Not a receipt · No receipt in it · Not added · … | לבדיקה · כבר קיימת · ממתין עד {date} · לא קבלה · לא נמצאה קבלה · לא נוסף · … | "Filed" is shown as **To review**: «مُسجَّل»/Filed already means *approved* (`receiptsStatusFiled`). For the same reason "not filed" is **«لم يُضَف» / Not added**, and held is **«بالانتظار حتى»**, never «يُسجَّل». |
| Auto-forwarded | تلقائي | Automatic | אוטומטי | A tag on a Recent-emails row whose mode was AUTO. |
| The source label | من البريد | From email | מהמייל | On a receipt row and in review. Text, not colour alone. |
| The original email | الرسالة الأصلية | Original email | המייל המקורי | Rendered PDF; never the .eml. |
| The cap | حدّ هذا الشهر | This month's limit | המכסה החודשית | A count, never money. |
| Plan (in copy) | برنامج الاشتراك | plan | מסלול | Glossary/ADR-379: never «خطة», «باقة» or «תוכנית». |

Names reused unchanged:
- **للمراجعة / To review / לבדיקה**
- «لا شيء للمراجعة.»
- الإيصالات / Receipts / קבלות
- الملف / Profile / פרופיל
- «أنت غير متصل.»
- «اطّلع على برامج الاشتراك» (See plans)
- Undo: «تراجع» / «ביטול פעולה»
- Try again: «حاول مجددًا» / «נסו שוב»

### Where B lives

| Surface | Anchor | What it is |
|---|---|---|
| Phone · Receipts (`receipts_tab.dart`) | **Strip** above All / To review | **The home.** A card until the first email, then one line: last received · count. It turns lavender for a Gmail request, butter at cap (with the held count), mint right after held emails file. Tap → the sheet. |
| Phone · Capture add menu | Third item «من البريد» (paid only) | Opens the same sheet at the medium detent. |
| Phone · Settings › Account | Row «الإيصالات بالبريد» | Paid: opens the same sheet. Starter: the row with See plans. |
| iPad (≥700 pt, `LayoutBreakpoints.tablet`) | Strip spans both columns above list + detail | Portrait: the sheet is a centred **form sheet**, dimmed behind. Landscape (≥1000): the **detail column becomes the panel**, no dim, the list stays usable. |
| Portal · Receipts gallery (`/p/:id/expenses/receipts`) | Strip above the tabs | Opens a **drawer** from the reading-end edge (right in en, left in ar/he), 560 px, no scrim, the gallery stays usable. |
| Portal · You › Account | Row | Paid: opens the same drawer over You. Starter: the row with See plans. |
| Client books › {client} › Receipts (accountant, *Q-B2 pending*) | Same strip, filtered to that client's profile | The sheet/drawer lists only addresses that feed that profile; Add has the profile fixed. |
| Verification link | `/verify-sender#t=…` on the portal origin | Works signed out. |
| Email | Upgrade-confirmed + welcome (paid trial) | One line + the address. |
| Push (phone) | Gmail confirmation only | One push per request. |

**Starter**: only the Settings/You row. No strip, no add-menu item, no empty-state line, no sheet.

**Never on**:
- the home screen;
- the receipts list rows (beyond the source label);
- signed-out local mode.

### What links to what
- Address → Copy (clipboard) · Save as contact (phone and iPad: vCard «إيصالات متابعة» / "MTB3A receipts").
- Sender row → profile picker · Resend link (waiting/expired) · Remove + Undo · switch (account email).
- Recent-emails row → the receipt (To review, Already here, Held → once filed) · the original email (Not a receipt / No receipt in it).
- A receipt «من البريد» → Original email.
- Strip at cap / cap block → See plans → after upgrade the held emails file at once.
- Gmail strip/card → Google's confirmation link (external browser).
- Auto-forward rows (Gmail, Outlook) → help page anchors (MUT-1079). No steps in the UI.

---

## 2. Journey (B)

**Rana Haddad, owner of استوديو نور (Business), phone first, Arabic.**

1. **First time.** The upgrade-confirmed email carries «أعِد توجيهها، والباقي علينا.» and the address. She opens Receipts, and the card is there: D1 art, the line, `receipts@mtb3a.com` [نسخ], «يصل إلى «للمراجعة».», and `rana.haddad@gmail.com ← شخصي`.
2. She taps Copy (button reads «✓ نُسخ», light haptic), goes to Gmail, forwards an AliExpress order. A minute later the card has collapsed into the line «آخر رسالة 2 كانون الأول · 1 من 200 هذا الشهر», and To review has AliExpress «من البريد».
3. She opens it. The From line reads «من البريد · rana.haddad@gmail.com · 28 تشرين الثاني». She taps «الرسالة الأصلية» to check it was the order, goes Back, and approves.
4. **Second address.** She taps the line, then «أضف عنوانًا», and enters `office@nour-studio.co.il` → استوديو نور. Back in the list the row says «بانتظار التأكيد». She confirms from the office desktop; the landing page says «تمّ التوثيق».
5. **Auto-forward.** She makes a Gmail filter for AWS and Bezeq. Gmail asks for confirmation: her Receipts strip turns lavender, «يطلب Gmail تأكيد إعادة التوجيه من office@…» [أكِّد في Gmail], and a push arrives. One tap; later rows carry «تلقائي».
6. **The hundredth time.** She forwards without opening MTB3A. At month-end on the portal: To review has 14 «من البريد». A shipping mail shows in Recent emails as «ليس إيصالًا · تحديث شحن», and a double forward as «موجود مسبقًا».
7. **Cap (late كانون الأول).**
   - At 160/200 the count goes butter.
   - At 200/200 she gets one email: «200 من 200. ما تُعيد توجيهه الآن ينتظر حتى 1 كانون الثاني.».
   - The strip turns butter: «اكتمل حدّ هذا الشهر · 5 بالانتظار حتى 1 كانون الثاني» [اطّلع على برامج الاشتراك].
   - Either she does nothing, and on 1 كانون الثاني the five land in To review; or she upgrades to Firm, the five file at once, and the strip turns mint «وصلت الرسائل المنتظرة إلى «للمراجعة» · 5».

**Samer, her accountant** (*Q-B2 pending*):
- In Client books › استوديو نور › Receipts, he adds `samer@cpa-office.co.il` for that client and confirms the link.
- He forwards the client's invoices that reach him.
- Rana sees the row «أضافه سامر».

**Device roles**:
- **Phone**: the one-off forward, Copy, the Gmail push.
- **iPad**: review with the original side by side in landscape.
- **Desktop**: adding addresses (the link lands in a desktop mailbox), mail rules, month-end review.

---

## 3. Flows and edges

### 3.1 First run (paid)
1. The account-email sender exists, on, pointing to the default profile (Q-B3, planner default: the profile in use when the feature is first seen; phone: the default capture profile; only a personal profile → that one).
2. Receipts shows the **card**. It stays until the first email arrives (`lastReceivedAt` set). Then it collapses to the line the next time Receipts appears, never under the person's eyes mid-read. × collapses it early (`receiptEmailIntroSeenAt`, server-side, once across devices).
3. The card's «عناوينك ›» opens the sheet. Before any email, Recent emails says «لا رسائل بعد.».
4. `receipt_email_onboarding_seen {surface}` on the card's first render; `…_dismissed` on ×.

### 3.2 Starter
- Settings › Account (phone/iPad) and You › Account (portal): one row, «الإيصالات بالبريد» · «في برامج الاشتراك المدفوعة» · [اطّلع على برامج الاشتراك]. Nothing else anywhere: no strip, no add-menu item, no empty-state line, no sheet.
- If a Starter account email forwards anyway:
  - nothing is stored and nothing appears in the app;
  - at most once a month, one email to the account says it wasn't added, with See plans (copy §8.5, plan D10).
  - This is mail, not UI, so it doesn't break "one row only". Flagged for Basel in §8.
- After upgrading: the strip appears as the card on the next visit; the upgrade-confirmed email carries the address.

### 3.3 Add an address → waiting → expired → resend
1. Sheet › «+ أضف عنوانًا» pushes the Add page **inside the same sheet/panel/drawer** (Back returns). It has an email field and a profile picker, which defaults to the profile in use.
2. While the field holds text, the sheet can't be swiped or tapped away (MUT-342 form rule). Empty, it dismisses normally.
3. Inline validation when the field loses focus or typing pauses:
   - malformed → «تحقّق من العنوان.»;
   - already on this account → «موجود في قائمتك.»;
   - plus-addresses accepted as written.
4. [أرسِل الرابط]: busy «جارٍ الإرسال…» (Idempotency-Key). The outcomes:
   - **Sent**: back to the list; the new row «بانتظار التأكيد»; toast «أُرسل الرابط إلى {email}».
   - **Failed**: stays on the form with what was typed; toast «تعذّر الإرسال.» [حاول مجددًا].
5. At the per-account limit (data constant, 10 today) Add is disabled with «{max} عناوين كحدّ أقصى».
6. The link is valid **72 hours** (plan MUT-1072). Expired → «انتهت صلاحية الرابط» + [أعِد إرسال الرابط]. Resend invalidates the old link. Rate-limited → disabled «حاول بعد قليل».
7. Mail from a waiting address: not stored. Recent emails shows «لم يُضَف · أكِّد {email} أولًا».

### 3.4 Address already on another account
- The app never says so. The row goes to waiting as usual.
- The verification email to that mailbox says it instead, with no button (copy §8.2).
- Within one account, moving an address between profiles = changing the row's profile (no re-verification).

### 3.5 Remove / turn off
- Extra address: swipe (phone, iPad) or [إزالة]. No dialog.
  - The row leaves; toast «أُزيل {email}» [تراجع] for 5 s. The toast stays while touched or VoiceOver-focused.
  - After the toast, the address is gone and its mail is dropped like any unknown sender.
- Account email: a switch. Off = its mail is dropped. It is never removed.
- Removing never touches receipts already in To review.

### 3.6 Profile lost write access (paused)
- Causes: plan lapsed / trial ended (business profile read-only), removed from a shared profile, an accountant's grant ended.
- Row: «متوقّف · «{profile}» للقراءة فقط» + [اختر ملفًا] (personal profiles are always writable, so always offered).
- Mail meanwhile: «لم يُضَف · الملف للقراءة فقط», not stored.

### 3.7 Over the cap: held (Basel A)
- **Count line** (sheet) and **strip line**: «{used} من {cap} هذا الشهر». At ≥80% the same words switch to butter ink.
- **At cap**, later emails are **held**:
  - Kept up to **31 days**: InboundEmail + .eml kept, outcome HELD. Not counted until filed.
  - Strip: butter, «اكتمل حدّ هذا الشهر · {n} بالانتظار حتى {date}» + [اطّلع على برامج الاشتراك].
  - Sheet cap block: the same + See plans.
  - Each held row: «بالانتظار حتى 1 كانون الثاني».
  - An email with several attachments where only some fit: «{n} من {total} · بالانتظار حتى {date}». The rest are in To review.
- **One cap email per month**, to the account email of the profile's payer (copy §8.4): «… ينتظر حتى {date}».
- **On the 1st**:
  - Held emails file in arrival order, up to the new month's cap. Rows flip to «للمراجعة».
  - The strip is the normal line again.
  - No push, no toast: calm; the To review count says it.
- **Right after an upgrade**:
  - Held emails file at once, within the new cap.
  - Rows flip to «للمراجعة».
  - The strip turns mint, «وصلت الرسائل المنتظرة إلى «للمراجعة» · {n}», until To review is opened or 24 h pass.
- **Hold ended**: a held email still without room 31 days after it arrived (more held than the next month's cap, or a downgrade to Starter). It shows «لم يُضَف · انتهت مدة الانتظار», and its .eml is deleted.
- The cap and the hold follow the **plan of the profile the sender points to** (its payer), as in MUT-1006 §3.14.
- Emailed receipts count on the email meter only, never the scan meter. An AI read of one counts on `aiReadsPerMonth` as usual.

### 3.8 Duplicate
- Same Message-ID + content hash, or same shop + order number: nothing new is created and nothing is counted.
- The row reads «موجود مسبقًا» and opens the existing receipt.

### 3.9 Not a purchase
- Shipping, refund, cancellation: not created, not counted. «ليس إيصالًا · تحديث شحن / استرداد / إلغاء». The row opens the original email.
- Nothing recognisable: «لا إيصال فيها».
- Classifier unsure → it **creates** the receipt (To review is the safety net).

### 3.10 Gmail forwarding confirmation
1. Shown only when the requesting address is a **verified** sender of this account. A waiting sender's request appears once it's verified, within Google's ~7-day window. Unknown → dropped.
2. Phone/iPad strip turns lavender with [أكِّد في Gmail]; the sheet shows the card on top; one push to each signed-in phone of the account.
3. After the tap (opens Google's page in the browser), the request is dismissed everywhere and the strip is the line again.
   - We **don't** show "Forwarding confirmed": we can't see whether Google confirmed it.
   - The proof is the first auto-forwarded email, which carries «تلقائي».
4. If the spike can't prove auto-forward attribution (shape risk 1), the "Forward automatically" rows, the card and the «تلقائي» tag are all hidden. Nothing else changes.

### 3.11 Offline (phone, iPad)
- Receipts shows the existing «أنت غير متصل.»; the strip shows cached values; tapping opens the cached sheet.
- Sheet: «آخر تحديث {time}» on Recent emails.
  - Copy and Save as contact work.
  - Add, Resend, Remove, the switch and the profile picker are disabled, not hidden.
- Original email offline: the existing «اتصل بالإنترنت لفتح هذا الإيصال.».

### 3.12 Loading and load failed
- The address is a constant, so it never waits.
  - While loading or after a failure, the strip shows `receipts@mtb3a.com` [نسخ] instead of the line.
  - The sheet shows the address block at once, with skeleton rows (loading) or «تعذّر التحميل.» [حاول مجددًا] (failed).

### 3.13 Accountant on a client profile (*Q-B2 pending Basel*; recommended: allow)
- Client books › {client} › Receipts: the same strip, scoped to that client's profile.
  - The sheet/drawer title is «الإيصالات بالبريد · {client}».
  - The list heading is «عناوين «{client}»».
  - Add has the profile fixed.
  - Recent emails is filtered to that profile.
- The accountant removes only the addresses they added. The owner sees them as «أضافه {name}» and can remove them.
- The cap and hold are the client profile's plan. A Starter client: no strip (as §3.2).
- Grant ends → their rows pause (§3.6).

### 3.14 Receipt «من البريد», review, original email, attachments
- Receipt row: vendor, amount, date + «من البريد» (phone: text after the date; portal: lavender chip with text).
- Review:
  - Phone: the existing sheet.
  - iPad: the detail column.
  - Portal: the wide drawer.
  - The From line «من البريد · {sender} · {date}» and [الرسالة الأصلية] sit above the fields.
- Original email:
  - **Phone**: a full-screen viewer pushed from the review sheet; Back returns to the same sheet, same scroll.
  - **iPad and portal**: the original **replaces the preview pane in place**, sliding in from the reading-end side; Back slides it out the same way.
- Several attachments from one email (one receipt each):
  - «1 من 3 من هذه الرسالة» with previous/next (44 pt) and swipe on the preview.
  - Approving one moves to the next of the same email.
- Delete in review is the existing delete. Deleting never blocks the sender.

### 3.15 Second device, several profiles
- Everything is server-side. Card dismissal, Gmail dismissal and the hold are shared across devices.
- The Gmail push goes to every signed-in phone; the first tap clears it everywhere.

---

## 4. State inventory

### Phone (390×844 and 375×667)
| Screen | States |
|---|---|
| Receipts strip | Card (first run) · Line · Line, near cap (butter count) · At cap + held (butter strip, See plans) · Held filed (mint, 24 h) · Gmail request (lavender, Confirm) · Loading (address + Copy) · Failed (address + Copy) · Offline (cached line under the existing banner) · Starter (absent) · Accountant on a client (scoped). Small phone: card art 343×115, line wraps to two lines at larger text. |
| Email sheet (medium / large detent) | Loaded · No emails yet · Loading (address + skeletons) · Failed (address + Try again) · Offline (cached, writes disabled) · Gmail card · Near cap · At cap + held + hold ended · Held → To review flip · Toast (link sent / removed + Undo / send failed + Try again). |
| Add page (in the sheet) | Empty (Send disabled) · Valid · Invalid (inline) · Already listed (inline) · Sending · Sent (back to list + toast) · Failed (form kept + toast) · At limit (Add disabled + {max}) · Offline (Add disabled). |
| Sender row | Account email (switch on/off) · Verified · Waiting (+Resend) · Expired (+Resend) · Resend limited (disabled) · Paused read-only / no access (+Choose a profile) · Added by {name} · Swiped (Remove revealed) · Removed (toast + Undo). |
| Recent-emails row | To review › · Already here › · Held until {date} › · {n} of {total} · Held until {date} · Not added · Hold ended · Not a receipt · {reason} › · No receipt in it › · Not added · Confirm {email} first · Not added · Profile read-only · Automatic tag · File over {mb} MB. |
| Receipts list | Existing + «من البريد». Empty To review with card above. |
| Review sheet | Existing + From line + Original email · n of total + prev/next. |
| Original viewer (pushed) | Loaded · Offline (existing) · Gone (existing «لم يعد هذا الإيصال متاحًا.»). |
| Capture add menu | Paid: 3 items incl. «من البريد». Starter: unchanged (2). |
| Settings › Account | Paid: row + count line → sheet. Starter: row + See plans. |

### iPad (Air 11", portrait 820×1180, landscape 1180×820)
| Screen | States |
|---|---|
| Receipts | Strip spans list + detail; same strip states as the phone. List 300 pt (portrait) / 380 pt (landscape). |
| Email UI | Portrait: centred **form sheet** 540 pt over a dim. Landscape: the **detail column** becomes the panel (no dim; tapping a receipt in the list replaces it with that receipt's review). Same states as the phone sheet. |
| Review / original | In the detail column; Original email replaces the preview in place with Back. |
| Capture add menu | Popover anchored to the add button. |
| Settings › Account | Split settings; row → form sheet. |

### Portal (desktop)
| Screen | States |
|---|---|
| Receipts gallery strip | Same states as the phone strip (Card with D1 at 160×140). |
| Drawer (560 px, no scrim) | Same states as the phone sheet; Add page inside the drawer with Back. Buttons 36 px (pointer). |
| Review drawer (wide, 880 px) | Preview + fields; From line + Original email; Original replaces the preview pane with Back; n of total. |
| You › Account | Paid: row → the same drawer. Starter: row + See plans. |
| Client books › client › Receipts | Strip + drawer scoped to the client (*Q-B2*). |

### Verification landing page (phone browser, iPad, desktop)
Confirming (spinner) · Confirmed («تمّ التوثيق» + `{email} ← {profile}` + Open) · Expired (ask in the app) · Already confirmed · Link not active (existing wording) · Failed + Try again. Art: existing `link-ready` / `link-expired` / `link-closed` illustrations.

---

## 5. Decisions (principle + research)

1. **To review, never a new state name; Not added and Held instead of any form of «سُجِّل».** *Says only what's needed* + Apple *Familiarity*. Research §3 glossary; `receiptsStatusFiled` = approved.
2. **Address in full with Copy; Save as contact on phone/iPad.** *Starts where they already are*. Research: Morning's copy button.
3. **History with an outcome per email, including Held.** *Survives interruptions*, *Calm*. Research: Dext history; avoid Expensify's silent non-arrival.
4. **Held, not refused, over the cap (Basel A).** *Survives interruptions*: nothing forwarded is lost, and the person doesn't have to forward again. Research avoid #3 (hidden gates).
5. **Unknown senders leave no trace; waiting senders leave one line.** Basel's rule + *Responsibility*.
6. **"Address in use" told only to the mailbox owner.** *Responsibility* (no account enumeration).
7. **Remove has Undo, not a dialog.** *Fewest decisions*; Apple *Agency*.
8. **Gmail request: one button where receipts are, plus one push; no false "confirmed".** *Nothing to set up* + Apple *Responsibility*. Research §5: the gap SUMIT/Dext/QuickBooks leave.
9. **Unsure classification still creates.** *Agency*: a wrong skip is invisible, a wrong create is one delete.
10. **Starter: one row with See plans (Basel).** Research avoid #3/#5.
11. **Cap and hold follow the profile's plan.** Consistency with MUT-1006 §3.14. Count, never money.
12. **No "valid tax document" wording.** *Responsibility*. Research §3.
13. **Original opens where the preview was and returns there.** Apple *Spatial consistency*.
14. **Auto-forward is two rows that open help, not instructions.** *Says only what's needed*. Research avoid #6.
15. **One door per screen.** The strip is the door on Receipts, «من البريد» in Capture, the row in Settings; the phone header envelope button is gone. Apple *Simplicity*.
16. **The address never waits for the network.** Apple *Response*: the one thing people come for (Copy) works while loading, failed or offline.

---

## 6. Apple-design pass (B)

Each finding: principle → what it found → the change.

1. **Feedback on press.** The strip, rows and buttons highlight on touch-down, not on release.
   - *Change*: the strip is **one** 48 pt target (no inner chevron button), scale 0.98 on press (MMotion.press 120 ms).
   - Copy changes its label on the press frame.
2. **Sheets come from and return to their trigger.** A bottom sheet opened from a strip near the top breaks the link.
   - *Change*: the sheet header repeats the strip (D7 icon + title) as a matched element that moves from the strip into the sheet header, and back on dismiss.
   - From Capture the sheet rises from the menu.
   - The portal drawer enters and leaves by the reading-end edge (RTL from the left).
   - iPad portrait: the form sheet scales from the strip's position.
3. **Spatial consistency.** The original email used a different container per surface.
   - *Change*: iPad and portal replace the preview pane in place, sliding in from the reading-end side; Back reverses the same path.
   - Phone uses the standard push/pop.
4. **Interruptible springs.**
   - *Change*: the sheet drag tracks 1:1 and can be caught mid-flight.
   - Card collapse, row removal and Undo animate from the **current** value: Undo during the collapse reverses it without a jump.
   - No input is locked during any of them.
5. **Reduced-motion equivalents.**
   - *Change*: every movement above has a 200 ms cross-fade (MMotion.reduceMotionFade).
   - The held→filed flip becomes a colour cross-fade; the copy ✓ has no scale.
   - The spinner stops spinning (static ring).
6. **Haptics on the same frame.**
   - *Change*: Copy → light impact, fired with the label swap.
   - Swipe-to-remove → selection tick at the commit threshold.
   - Nothing else buzzes: Undo, link sent, Gmail and held→filed are visual only (*Calm*; Apple *Utility*).
7. **Dynamic Type to the largest sizes.** The address must never truncate.
   - *Change*: at accessibility sizes the address box stacks (address on its own line, wrapping at "@" if needed; Copy full-width below).
   - The strip wraps to two lines (count on the second).
   - Sender rows put the action under the text.
   - The sheet opens at the large detent.
   - Shown with the "Aa+" toggle.
8. **VoiceOver order and labels.**
   - *Change*: the strip is one element, "الإيصالات بالبريد، آخر رسالة 2 كانون الأول، 118 من 200 هذا الشهر، زر" (copy `emailInStripA11y`).
   - Sheet order: title → Gmail card → address → Copy → Save as contact → count/cap → addresses → Recent emails → automatic.
   - Status chips are read as text.
   - The account-email switch is labelled with the address.
   - The toast is announced, and Undo is the next focus.
   - Held rows read "Held until 1 January".
9. **44 pt targets.**
   - *Change*: the card's ×, the pager arrows, Resend, Remove and Copy are all ≥44 pt.
   - Chips are not targets; the whole row is.
   - Portal uses 36 px with a pointer (existing portal size).
10. **One-handed reach.**
    - *Change*: the strip and Capture open the sheet at the **medium detent**, so the address and Copy sit in the lower half.
    - The Undo toast sits at the bottom.
    - The Add page's Send button sits under the fields (keyboard-adjacent).
    - «من البريد» in Capture is the thumb door.
11. **Materials and depth, with restraint.**
    - *Change*: the strip is a solid surface, not glass.
    - The phone medium detent leaves Receipts **undimmed** (a parallel peek: keep flow); the large detent dims.
    - iPad portrait form sheet dims (modal). iPad landscape panel and portal drawer: no scrim, no blur.
    - No translucent layer on another.
12. **Feedback kinds.**
    - *Change*: inline validation (not on submit).
    - Status chips for every sender and email.
    - A warning before the problem (butter at ≥80%).
    - A loud state only for real problems (cap, Gmail).
13. **Wayfinding.**
    - *Change*: the Add page has Back + title.
    - The accountant's sheet names the client in its title.
    - Original has Back + title on every surface.
14. **Agency.**
    - *Change*: the card gets × (collapses to the line early).
    - Remove has Undo.
    - Account email has a switch.
15. **Calm.**
    - *Change*: the card collapses on the next visit, not while being read.
    - Held→filed on the 1st makes no push and no toast.
    - The mint strip after an upgrade disappears by itself.
    - The Gmail state never loops or pulses.
16. **Response.**
    - *Change*: the address (a constant) renders before data arrives; loading and failed states keep Copy usable.

### Motion spec (MMotion tokens, `mutaba3a_theme.dart`)

| Moment | Trigger | Motion | Duration · curve | Reduced motion | Haptic |
|---|---|---|---|---|---|
| Strip press | touch-down | scale 1 → 0.98, surface darkens | 120 ms (`press`) · ease-out | opacity 1 → 0.85 | none |
| Strip → sheet (phone) | tap strip | sheet rises; strip's D7 icon + title move into the sheet header (matched element), the rest cross-fades in | 420 ms (`nav`) · spring `Cubic(0.32,0.72,0,1)`; interactive drag 1:1, release hands velocity to the sheet spring | 200 ms cross-fade, no movement | none |
| Sheet → strip (dismiss) | swipe down, ×, scrim | reverse of the above, from the current position | 420 ms · spring | 200 ms cross-fade | none |
| Strip → form sheet (iPad portrait) | tap strip | form sheet scales 0.94 → 1 from the strip's position + fade; dim 0 → 1 | 420 ms · spring; dim 350 ms ease | cross-fade 200 ms | none |
| Strip → panel / drawer (iPad landscape, portal) | tap strip | panel slides from the reading-end edge (en right, ar/he left) | 420 ms · spring; exit the same edge | cross-fade 200 ms | none |
| Card collapse after first email | next appearance of Receipts with `lastReceivedAt` set (or ×) | D1 art fades out first, then card height → line height; text cross-fades into the line; list below follows with 50 ms stagger | art fade 150 ms ease; height 420 ms · spring | 200 ms cross-fade from card to line in place | none |
| Copy feedback | press Copy | label swap Copy → «✓ نُسخ»; ✓ scales 0.6 → 1; reverts after 2 s | swap on the press frame; ✓ 350 ms (`toggle`) · overshoot `Cubic(0.34,1.56,0.64,1)`; revert 200 ms fade | label swap, no scale | light impact, same frame as the swap |
| Remove row | swipe past threshold / Remove | row height → 0, neighbours move up | 350 ms · spring | 200 ms fade | selection at swipe threshold |
| Undo toast in | after remove / link sent / send failed | slides up from the bottom edge | 350 ms · spring | 200 ms fade | none |
| Undo toast out | 5 s (paused while touched/focused) or Undo | slides down the same path; on Undo the row re-expands from its current height | 350 ms · spring | 200 ms fade | none |
| Held → To review flip | sheet opens after held emails filed (1st or upgrade) | chip colour butter → mint and text cross-fade, 4 px rise; rows one after another; at most 5 rows animated, the rest already flipped | 350 ms · spring, 50 ms (`stagger`) between rows | 200 ms colour cross-fade, all at once | none |
| Strip colour change (Gmail / cap / filed / back) | state change on load | background + ink tween | 350 ms · spring | 200 ms fade | none |
| Original email in / out (iPad, portal) | Original email / Back | pane slides in from the reading-end side over the preview; Back reverses | 420 ms · spring | 200 ms cross-fade | none |
| Add page push (in sheet) | + Add / Back | push from the reading-end side within the sheet | 420 ms · spring | cross-fade 200 ms | none |

No motion loops. Card art D1 is a still (D5 motion is landing-only).

---

## 7. What the refinement changed from what Basel saw

Changes marked ⚑ alter a detail he saw; none changes the pick (B's strip → one sheet/drawer, Capture «من البريد», Settings row).

1. ⚑ **The phone Receipts header envelope button is removed.** The strip (and Capture's «من البريد», and Settings) are the doors; two doors on one screen added nothing.
2. ⚑ **Over cap is now "held" everywhere** (his A).
   - The "Over this month's limit" outcome is gone.
   - The strip turns butter with the held count + See plans.
   - It turns mint after an upgrade.
   - A "hold ended" row covers the 31-day limit.
3. ⚑ **Held wording is «بالانتظار حتى 1 كانون الثاني»**, not «يُسجَّل في …» as in his example. «مُسجَّل» already means *approved* in Receipts. Same reason: "not filed" became «لم يُضَف» / "Not added".
4. ⚑ **No "Forwarding confirmed" message after the Gmail tap.** We can't know whether Google confirmed it. The card goes away, and auto-forwarded rows carry «تلقائي».
5. ⚑ **The first-run card gets ×** (collapses to the line early). It still collapses by itself after the first email, on the next visit.
6. **Starter**: no strip, no add-menu item, no empty-state line, no "not on your plan" row (Starter has no sheet). One settings row only. The monthly "wasn't added" email stays (mail, not UI); see §8.
7. **Loading/failed strip shows the address + Copy** (new state).
8. **iPad**: portrait = form sheet; landscape = the detail column becomes the panel.
9. **Add address** is a page pushed inside the sheet/drawer. It won't swipe away while it holds text.
10. **Plan wording** per the Hebrew glossary and ADR-379: «برنامج الاشتراك», «מסלול».
11. **Counts** in the wireframes use his caps (Business 200: 118 normal, 164 near, 200 at cap; Firm 1000 after upgrade), labelled "example".
12. **Verification link** valid 72 h (planner's MUT-1072), not 7 days.

---

## 8. Open items and rule conflicts (for the planner)

- **plan.md D7 / MUT-1073** say over-cap mail "can be filed later with one action". Basel chose **automatic** filing on the 1st or right after an upgrade.
  - Needs a job on the 1st, plus a hook on plan change.
  - Outcome HELD → TO_REVIEW, or HOLD_ENDED after 31 days.
- **plan.md D5 retention**: outcome-only rows keep no .eml after **30** days, but held mail must keep its .eml for **31** days. Make it ≥31 for HELD.
- **plan.md D7 caps** are still marked pending. They are now Solo 50 / Business 200 / Firm 1000 (`emailReceiptsPerMonth`), separate meter, AI reads on `aiReadsPerMonth`.
- **Starter "nothing else" vs the NO_PLAN monthly email** (plan D10). It's kept as mail; if Basel meant no mail either, drop copy §8.5.
- **Q-B2** (accountant adds senders) widens MUT-559's read-only grant. It stays *pending Basel*; the wireframe state is marked.
- **QA file name**: plan.md says `qa/features/portal/receipts-email.yaml`; this brief uses `email-receipts.yaml` as the planner asked. Pick one before the build.
- **Glossary vs shipped arb**: the phone's billing strings still say «خطة» (e.g. `planTitle`); the new strings follow the glossary («برنامج»). That is not this epic's to fix.

---

## 9. QA scenarios (B; catalog-ready: steps as the person says them → promised outcome)

### Phone: `qa/features/ios/receipts.yaml` (feature: receipts by email on the Receipts screen) + `qa/features/ios/settings.yaml`
QA drives inbound mail through the dev-only `POST /admin/v1/dev-inbound` fixture endpoint (plan). Seed Business with an example cap.

1. **First-run card, copy the address.** (Paid, no emails yet.) "I open Receipts and tap Copy on the card." → The card shows the feature line, the address and «يصل إلى «للمراجعة».»; the button reads «نُسخ»; the clipboard holds `receipts@mtb3a.com`.
2. **Card becomes the line.** (Seed one inbound email from the account email.) "I leave Receipts and come back." → The card is gone; the line shows «آخر رسالة …» and «1 من {cap} هذا الشهر».
3. **Dismiss the card.** "I tap × on the card." → The line shows instead; after a relaunch the card stays gone.
4. **An emailed order waits in To review.** (AliExpress fixture.) "I open To review and the AliExpress receipt." → The row shows US$23.40 and «من البريد». The review shows «من البريد · rana… · 28 تشرين الثاني» and Original email.
5. **Open the original email.** "I tap Original email, then Back." → The viewer shows the rendered email; Back returns to the review sheet.
6. **Three attachments.** (Fixture with 3 PDFs.) "I open the first one and tap next." → «1 من 3 من هذه الرسالة», then «2 من 3».
7. **Add an address.** "I tap the strip, Add address, type office@…, choose استوديو نور, Send link." → Back in the list the row shows «بانتظار التأكيد»; toast «أُرسل الرابط إلى …».
8. **Invalid and duplicate, inline.** "I type `billing@nour-studio`, then an address already on my list." → «تحقّق من العنوان.» then «موجود في قائمتك.»; Send stays disabled.
9. **Expired link, resend.** (Seed an expired sender.) "I tap Resend link." → The row returns to waiting; toast.
10. **Remove and undo.** "I swipe an address, tap Remove, then Undo." → The row leaves, the toast shows Undo, and the row is back.
11. **What happened to my email.** (Seed shipping, duplicate, waiting-sender.) "I open the sheet." → Rows read «ليس إيصالًا · تحديث شحن», «موجود مسبقًا», «لم يُضَف · أكِّد … أولًا». Already here opens the existing receipt.
12. **Near cap.** (Seed used = 80% of cap.) → The strip count is in butter ink with the same words.
13. **At cap, held.** (Seed used = cap, then 2 more inbound.) → The strip reads «اكتمل حدّ هذا الشهر · 2 بالانتظار حتى 1 كانون الثاني» with See plans; in the sheet both rows read «بالانتظار حتى 1 كانون الثاني»; To review did not grow.
14. **Held files after upgrade.** (From 13, seed a plan upgrade.) "I come back to Receipts." → The strip is mint «وصلت الرسائل المنتظرة إلى «للمراجعة» · 2»; To review grew by 2; the rows read «للمراجعة».
15. **Held files on the 1st.** (From 13, run the month job with a clock override.) → The rows read «للمراجعة»; the strip is the normal line.
16. **Hold ended.** (Seed a held email 32 days old.) → The row reads «لم يُضَف · انتهت مدة الانتظار».
17. **Gmail confirmation.** (Gmail fixture for a verified sender.) → The strip is lavender with «أكِّد في Gmail». A fixture for a waiting sender shows nothing.
18. **Paused sender.** (Seed a read-only business profile.) → The row reads «متوقّف · «استوديو نور» للقراءة فقط» with Choose a profile.
19. **Capture door.** "I open Capture's add menu and tap «من البريد»." → The sheet opens with the address and Copy.
20. **Offline.** (Airplane mode after load.) → «أنت غير متصل.»; Copy works; Add and Remove are disabled.
21. **Starter.** (`settings.yaml`.) → Receipts has no strip; Capture's menu has 2 items; Settings › Account shows «الإيصالات بالبريد» with «في برامج الاشتراك المدفوعة» and See plans.
22. **Settings door, paid.** (`settings.yaml`.) "I open Settings › Account › Receipts by email." → The same sheet opens.
23. **Arabic RTL at the largest text on QA iPhone Small.** → The address wraps, never truncates; Copy is full-width; every button ≥44 pt.
24. **Hebrew** (`he` locale). → «קבלות במייל», «מהמייל», «צפייה במסלולים»; no English fallback.
25. **iPad** (QA iPad, portrait and landscape). → Portrait opens a form sheet; landscape shows the panel in the detail column; Original email replaces the preview with Back.

### Portal: `qa/features/portal/receipts.yaml` + new `qa/features/portal/email-receipts.yaml` (and `paid-caps.yaml` for the cap email)
1. **Strip and drawer.** (`email-receipts.yaml`.) "I click the strip on Receipts." → The drawer opens from the reading-end edge; the gallery stays clickable; Copy reads «نُسخ».
2. **Emailed receipt in To review.** (`receipts.yaml`.) → The gallery row has the «من البريد» chip; the review drawer shows the From line; Original email replaces the preview pane and Back returns.
3. **Three attachments** (`receipts.yaml`) → «1 من 3 من هذه الرسالة» with next/prev.
4. **Add address and confirm in a second tab.** → The landing page says «تمّ التوثيق» with the address and profile; the row turns «موثَّق».
5. **Landing page states.** → Expired, Already confirmed, Link not active, each with its line.
6. **Address in use elsewhere.** → The UI shows waiting; the captured email carries the in-use line and no button.
7. **Held over the cap, then upgrade.** (`email-receipts.yaml`.) → Held rows and the butter strip; after upgrade the mint strip and the rows in To review.
8. **Cap email once a month.** (`paid-caps.yaml`.) → Exactly one cap notice is captured for 3 over-cap emails, with the hold line.
9. **Starter.** (`email-receipts.yaml`.) → No strip on Receipts; You › Account shows the row with See plans.
10. **Accountant on a client** (only if Q-B2 = allow). → Client books › client › Receipts shows the scoped strip; the drawer lists only that client's addresses; the owner sees «أضافه …».
11. **Unknown sender.** → Nothing appears anywhere; no email goes out.
12. **Hebrew** (`HEBREW_UI` on). → RTL, «מהמייל», «צפייה במסלולים», «ביטול פעולה» on the toast.
