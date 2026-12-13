# MUT-1884 · MUT-1887 electronic Form 101: UX, IA, flows and copy (post-pick)

By the epic-ops ux-architect for planner plan-mut-1884, 2026-12-13. **Basel picked alternative B on 2026-12-13** (a stepper with one part per screen). This document refines B. It does not reopen the pick. Inputs: `.claude/designs/mut-1887-electronic-form-101.md` (the brief), `.claude/designs/mut-1887/wireframes.{html,md}`, `research.md` (this folder), DESIGN.md, COMPONENT_REGISTRY.md, PATTERNS.md, the portal code (`src/hosted/pages/upload-link`, `employees`, `auth/SignInCodeStep`, `components/PinBoxes`), and the Flutter app (`lib/presentation/screens/settings/employees/*`, `lib/domain/services/app_link_listener.dart`), which I read but did not change.

Decisions the planner has already taken, and that I build on without reopening them: identity is a payroll-scoped password plus a 6-digit code; the password is entered again before the lock; signing goes through the `Form101Signer` port; the `FORM_101` flag sits under `PAYROLL`; the ten analytics events carry only `{taxYear, carryOver, part}`. The planner's update of 2026-12-13 adds two variants of the review drawer: **S15-U** (the employer downloads the PDF, signs it with their own approved certificate and uploads it; recommended to ship first) and **S15-A** (accept and sign in the app with Narabnd's certificate, which waits on Q1).

All Arabic and English text below is draft. It still needs `arabic-copy-pass`, `/slopmonster` and Basel's approval. Two Hebrew texts are verbatim Tax Authority wording and nobody edits them: the declaration and the line «מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק». The other Hebrew UI strings are drafts.

---

## Changes to B for Basel

These are the refinements Basel would notice. Send them to him once. Everything else in this document keeps B as he saw it.

1. **Sign-in order, first visit:** the code comes first and the password is set after it. The first visit becomes link, then *code*, then *set password* (B had set password, then code). Return visits use two short screens, password then code, where B put both fields on one screen. This way the phone is proved before a password gets bound to the employee.
2. **No tick box on parts ב, ג and ו.** The button «تأكيد ومتابعة» is the active confirmation, and the server stores it for each part. The declaration's tick (part י) stays, because the rule names that one.
3. **The number of steps follows the employee.** Part ג and part ח are hidden for someone without an Israeli ID, and part ו is hidden unless they are married. A married ID holder sees 7 steps. A single passport holder sees 4 (ב, ד·ה, ט, י). The counter reads «3 من 5», not always «من 7».
4. **S10 shows the whole form inline** (the same render as the PDF, page by page) above the declaration. B had a "view the whole form" link. The rule requires the form to be shown visually before the employee confirms, and a link can be skipped.
5. **S12 (accepted) gains «تحديث بياناتي».** It starts a new version in the middle of the year (rule ב.2.י). B had no way into a mid-year change.
6. **S13 (rejected):** «نسخة جديدة» starts from the *rejected* version's data, so the employee fixes only what was wrong. Parts ב, ג and ו still need confirming again.
7. **There is no separate queue drawer (S14).** "Waiting for review · 3" becomes a group at the top of the Employees list (portal and phone), plus one to-do on Home. The rows stay bare (no-clutter rule).
8. **The invitation (S1) is a pane inside the employee's drawer,** under a new «نموذج 101» part beside Details, Documents and Payslips. It is not a drawer of its own. It has one contact field ("mobile or email for the code"). Its primary action shares the link, the way the upload link already does.
9. **Employer signature, two variants (planner's update): S15-U ships first.** Download, sign with your own certificate, upload the signed file. The server checks the signature and that the file is the one the employee locked. S15-A ("Accept and sign" in the app) waits on Q1. On the phone, U is review and reject only: signing with a certificate is done from a computer.
10. **On the phone, the employee fills the form in the browser, not in the MTB3A app** (section 9). The phone app carries the employer's side natively. MUT-1887's acceptance line "completes and signs in the portal and phone app" should read "on any phone (browser) and in the portal; the employer's side in the phone app".
11. **Two text lines become icons or go.** «منقول من 2026» becomes a small *carried-over* icon with that label as its tooltip and accessible name (status notes go behind an icon). «لم يُنقل: طفل واحد بلغ 19» is removed, because nobody needs it to act.

---

## 1. Corrections to the wireframe (no product change; the builder must not copy the old text)

| Where | Wireframe said | Correct |
|---|---|---|
| S1 | «رمز الضريبة» for the tax year | «السنة الضريبية» (it is a year, not a code) |
| S7 note | "Choosing *no other income* sends the employee to part ט" | The reverse. **Not** choosing "no other income" (having other income) leads to tax coordination in part ט (brief §7, part ה). |
| S2/S3 | «رمز الدخول» for the password and «رمز التحقق» for the code: two kinds of «رمز» | Password = «كلمة السر» (סיסמה, the rule's word), code = «الرمز» (קוד אימות) |
| Rail | Hebrew part letters in the Arabic UI on the portal, Arabic-letter transliterations (ب ج و) on the phone | Each part is named in the UI language, with the **Hebrew letter** as a muted reference on every surface and in every language. It is the form's official reference, the one the employer, the accountant and the PDF use. Transliterating ה to ه misleads. |
| §9 icons | attach, download, show password and whole-form document "need Claude Design" | `attach.svg`, `download.svg`, `visibility.svg`/`visibility-off.svg`, `file.svg` and `upload.svg` **exist** in both sets (section 11) |
| S3 lockout | «حاول بعد 15 دقيقة» | Give the clock time, 24-hour: «حاول بعد 14:47» (no countdown, no maths for the reader) |

---

## 2. Information architecture

### Objects and their names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The form, one tax year | نموذج 101 | Form 101 | טופס 101 | Never «استمارة», which is a rarer word (common-words rule) |
| A version | النسخة {n} | Version {n} | גרסה {n} | One per send. Never deleted. |
| Current version | الحالية | Current | נוכחית | The latest accepted one. Derived, not stored. |
| Earlier version | سابقة | Earlier | קודמת | Derived (*superseded*) |
| Invitation (the link) | الدعوة | Invitation | הזמנה | One live invitation per employee and tax year |
| Password | كلمة السر | Password | סיסמה אישית | Bound to this employee at this business |
| Code | الرمز | Code | קוד אימות | 6 digits by SMS or email |
| Part ב | بياناتك | Your details | פרטי העובד/ת | |
| Part ג | الأولاد | Children | ילדים | Under 19 in the tax year |
| Part ו | الزوج/الزوجة | Spouse | בן/בת זוג | |
| Parts ד·ה | الدخل | Income | הכנסות | ה is a block on ד's screen |
| Part ח | الإعفاءات والتخفيضات | Tax credits | פטור או זיכוי ממס | Arabic name to be checked with arabic-copy-pass |
| Part ט | تنسيق الضريبة | Tax coordination | תיאום מס | |
| Part י | التصريح | Declaration | הצהרה | |
| States the employee sees | أُرسل · مقبول · مرفوض · معيب | Sent · Accepted · Rejected · Defective | נשלח · התקבל · נדחה · פגום | Check «פגום» against the rules' own term (ב.3.א) |

Part א (the employer's details) is never a screen. It is filled from the profile and printed on the form.

### Where it lives

| Surface | Place | Entry points |
|---|---|---|
| **Employee, any phone or computer** | Public portal route **`/101#<token>`**, beside `/u` and `/share`. The token is in the fragment and stripped at once, as `/u` does. The page uses the `hp-guest` shell (420 px card) and opens in Arabic. | The invitation link (shared by the employer on WhatsApp or SMS). The accepted or rejected SMS or email carries the same link. |
| **Employer, portal** | The profile's settings › Employees (`EmployeesPage`, embedded, MUT-1657). The employee drawer gains a fourth part, «نموذج 101», which holds the invitation pane (S1), the year's state, and the versions (S16). Review opens as a wide drawer (`?form101=<versionId>`, `Drawer size="wide"`, the review-beside-an-original pattern). | (a) A group at the top of the Employees list, «بانتظار المراجعة · 3». (b) One Home to-do in Receipts & to-dos, «نماذج 101 بانتظار المراجعة · 3», which opens the list filtered to that group. (c) Books check: a missing or defective form. (d) Push or email "{first name} sent Form 101", which opens the review drawer. |
| **Accountant, portal** | The client's payroll on the accountant's desk (`ClientPayroll.tsx`). Same parts and same drawers, and the audit row carries the accountant's id. | The client-books row counts and the same Books-check item |
| **Employer, phone app** | Settings › profile › Employees (`employees_screen.dart`). The employee screen gains the «نموذج 101» segment. Review opens as a full-screen route. | The Employees list group, the push notification (it carries an app route; no universal-link path is claimed), and Books check |

### What links to what

Invitation → `/101` → sign-in → stepper → send → Sent screen. The employer gets a push or email and the queue group shows it. Review drawer → accept (U or A) or reject → SMS or email to the employee → `/101` → Accepted or Rejected screen → versions list → PDF (a signed link valid for 60 seconds).

---

## 3. Journey

**Employer, once a year (late December or the first days of January) and on each new hire.** Payroll › an employee › «نموذج 101» › «إرسال الدعوة». The number for the code is prefilled if it is known. Then the share sheet opens and the employer sends the link on WhatsApp, which is where they already talk to the employee (principle 1, *starts where they already are*). For a whole staff at the start of the year, the list also offers «دعوة الجميع لسنة 2027»: one action, and the share step turns into one SMS per employee (section 5, S1b). After that, nothing to do until a push says a form arrived. Reviewing takes about a minute per employee: open the drawer, tick the attachments, accept or reject.

**Employee, first time (about 6 to 12 minutes, on a phone, often in the evening).** They tap the WhatsApp link, see the employer's name and their own first name, send the code to their mobile, type it (the SMS autofills on iOS and Android), set a password, then go through 4 to 7 parts. Interruptions are normal: a child's ID number is in a drawer at home, or an attachment has to be photographed. Every field is saved on the server as they go. When they come back through the same link and sign in, they land on the first part they have not confirmed (principle 4, *survives interruptions*). At the end they read the form, tick the declaration, type the password again and send. They get the employee copy immediately.

**Employee, the hundredth time (the next January, or after a move).** Same link or a new one, then password, then code. Parts ב, ג and ו arrive filled. Three presses of «تأكيد ومتابعة» if nothing changed. The other parts are filled fresh, as the rule requires. Then send. About 3 minutes.

**Employer, the hundredth time.** The group at the top of Employees shows only when something waits. The rows carry chips only for problems: missing form, defective, rejected, an attachment missing. A whole year with every form accepted shows nothing at all (principle 5, *calm*).

---

## 4. Flows (B, refined)

### E1 · Employee signs in

**First visit**
1. `/101#token`: the page boots with `BrandLoader`, then the **Hello** screen: employer name, «نموذج 101 · 2027», the employee's first name, the masked contact («•• ••• 1234»), and the button «أرسل الرمز». The code is sent only on this press. That way link-preview bots and an accidental open cost no SMS, and the person sees where the code goes before it is sent (*agency*).
2. **Code**: six `PinBoxes` (`autocomplete="one-time-code"`, `inputmode="numeric"`, LTR, grouped 3 and 3). The SMS ends with the WebOTP line `@app.mtb3a.com #123456`, so Android Chrome offers the code and iOS fills it from Messages. Sign-in continues automatically on the sixth digit; there is no separate button to press. «إعادة الإرسال» is available after 30 seconds and shows its time.
3. **Set password**: «كلمة السر» and «تأكيدها», with a show/hide toggle (`VisibilityIcon`), `autocomplete="new-password"`, at least 8 characters, and the product's breached-password check. Then «متابعة». After that the employee goes to step 1, or to the first part not yet confirmed.

**Return visit**
1. Hello screen with «كلمة السر» (`autocomplete="current-password"`), then «دخول».
2. Code screen as above, then the form opens where they left it.

**Edges**

| Case | What happens |
|---|---|
| Wrong code | Field error «الرمز غير صحيح». After 3 wrong codes: «تم إيقاف الدخول حتى 14:47». |
| Wrong password | «كلمة السر غير صحيحة». After 5 wrong tries: the same lockout line. |
| Repeated lockouts (MUT-710 thresholds) | The invitation is revoked. The page shows the dead-link line, and the employer's row shows the problem chip «الدعوة أُلغيت». |
| Forgot password | Link «نسيت كلمة السر؟» opens an inline line «اطلب دعوة جديدة من صاحب العمل.» Recovery goes only through the employer (brief §13). |
| Expired, revoked, replaced or unknown link, or the employee has left | One line, «هذا الرابط لا يعمل. اطلب رابطًا جديدًا من صاحب العمل.» No detail, so nothing leaks (as on `/u`). |
| Session ends (30 minutes idle) | Back to the return-visit screens. The draft is kept, and the employee returns to the same step. |
| Offline at sign-in | The button shows «لا يوجد اتصال» with «إعادة المحاولة» |

### E2 · The stepper (parts ב → י)

- **Layout.** On the portal at 760 px or wider: a rail at the inline start (150 px, `nav aria-label`), then the part. A finished step shows a check and can be clicked to go back (*agency*). Later steps are muted and cannot be clicked. The current step has `aria-current="step"`. On a phone: a 4 px segmented progress bar plus «3 من 5», and the primary button pinned at the bottom above the keyboard. The step's heading is the part's name with its Hebrew letter muted beside it.
- **Which steps.** ב always. ג only with an Israeli ID. ו only when marital status is "married". ד·ה always. ח only with an Israeli ID. ט always (choosing none of its three options is valid). י always. If a change in ב (ID, or marital status) adds or removes a step, the rail updates in place, without jumping.
- **Carried parts (ב, ג, ו).** The fields arrive filled, with the *carried-over* icon in the heading (label «منقول من 2026»). Everything can be edited. «تأكيد ومتابعة» confirms the part and stores `confirmedParts[part]` with the time. Going back and editing a confirmed carried part turns its confirmation off, and the button asks for it again. Part ג with no children is valid: the list is empty with «إضافة طفل», and confirming it is still required.
- **Parts that are not carried (ד·ה, ח, ט).** The button reads «متابعة».
- **Validation (inline, *feedback*).** The button is never greyed out. Pressing it with gaps moves focus and scroll to the first problem, and each problem field shows its message under it (`aria-describedby`). A single banner `hp-banner-error` (`AlertIcon`, `role="alert"`) appears only after the press: «أكمل الحقول المطلوبة» or «أرفق المستندات المطلوبة». Fields the rule forbids are not drawn at all; they are not drawn and then disabled.
- **Attachments (ח, ט, and ב for a passport holder).** One row per required document: name, state, and actions «التقاط صورة» and «اختيار ملف» (as on `/u`, MUT-1321 path, the same type and size errors). When an earlier file is on record and the rule allows "attach once unless changed": «لم يتغيّر» / «استبدال». Upload states: progress (`hp-progress`, 4 px), «قيد الفحص» (virus scan), refused (the reason in a short line, with a new action), done (the file name, which opens a preview).
- **Saving.** Each field is saved to the draft on blur (debounced, sealed on the server). Nothing is kept in browser storage, because this is personal data (ADR-396). If a save fails, the field shows the `pending` icon, the next action retries the save, and the button cannot move on while saves are unsent.
- **Motion.** The next part enters from the reading direction's end and Back reverses the same path (*spatial consistency*; in RTL "next" comes from the left). Critically damped spring, about 0.3 s response (`--ease-spring`), opacity only under reduced motion. Focus goes to the new part's heading and screen readers announce «الخطوة 4 من 7، الدخل».

### E3 · Declaration and send (part י)

1. «تاريخ الإنتاج: 13 كانون الأول 2026، 14:32» (24-hour, Levantine months).
2. **The form, inline**: the rendered pages (the same template as the PDF), one per screen width, which can be zoomed (the `file` icon opens it full screen). Each part's block has «تعديل», which jumps to that step.
3. The declaration in Hebrew as worded, with the employer's name in place of «שם המעסיק». Below it, in the Arabic or English UI, the aid translation in muted smaller text, labelled «ترجمة للمساعدة». The Hebrew UI shows no aid.
4. Tick: «أوافق على التصريح أعلاه».
5. «كلمة السر» again (`current-password`), then **«إرسال»**. Pressing it with the tick or the password missing gives an inline error, not a disabled button.
6. On success: the server locks the version (`EMPLOYEE_SIGNED`), stores the text, its hash and the time, and the screen moves to Sent. The lock is the moment for a motion (section 11).

Edges: a wrong password counts toward the lockout. Offline: «لا يوجد اتصال» on the button, and nothing is locked. A second tab sends first: this tab shows the Sent screen on its next save attempt.

### E4 · After sending (employee)

- **Sent (S11):** «أُرسل في 13 كانون الأول 2026، 14:32» · «بانتظار صاحب العمل» (plain text, no chip) · the rule's Hebrew line verbatim, with the Arabic or English aid beneath it in the Arabic or English UI · «تنزيل النسخة» (`download`).
- **Accepted (S12):** «مقبول» (plain text) · «وُقّع في 20 كانون الأول 2026، 09:15» · «تنزيل PDF» · the versions list (current first) · **«تحديث بياناتي»**, which starts a new version, carried over from this accepted one.
- **Rejected (S13):** chip «مرفوض» (a problem state) · «السبب: …» (the employer's text, `dir="auto"`) · **«نسخة جديدة»**, which starts from the rejected data · «تنزيل النسخة المرفوضة».
- **Defective:** when the tax year has started and has no accepted version, the year heading carries the chip «معيب» and nothing else. It shows next to Sent and Rejected while either applies.
- **Superseded:** in the versions list only («سابقة»).

### E5 · Employer invites (S1, pane in the employee drawer)

The employee drawer › «نموذج 101» part shows:
- **The year header** («2027»), and only if needed one chip: «بدون نموذج», «معيب», «مرفوض» or «الدعوة أُلغيت».
- **No live invitation:** «إرسال الدعوة» swaps the drawer body to the S1 pane (panes, not a drawer on a drawer). The pane has: «السنة الضريبية» (defaults to next year in December, otherwise this year), «جوال أو بريد للرمز» (one field that accepts either; stored sealed), and «يحلّ محل الرابط السابق» only when a link exists. Footer: Cancel, «إنشاء الرابط». Then the pane shows the link with «مشاركة» (the share sheet; on a desktop, Copy with the `copy` icon and «تم النسخ»). This matches the employee upload link the owner already uses (*familiarity*).
- **Live invitation:** a row «دعوة · 10 كانون الأول» with text buttons «مشاركة», «رابط جديد» and «إلغاء» (`InPlaceConfirm`, row appearance).
- **S1b · Invite all** (on the list, at the year boundary or when 2 or more employees have no form): «دعوة الجميع لسنة 2027 · 6». An in-place confirm names the count, then one SMS per employee who has a number. Employees without a number are listed with «أضف رقمًا». *This is a small addition of my own. The builder may defer it to a follow-up ticket if the planner prefers, and it is not on Basel's list.*

### E6 · Employer reviews (S15) and the archive (S16)

The wide drawer (desktop): the form render on one side, and the review pane on the other. On a phone: full screen, with the render on top.

**The review pane, shared by both variants:**
- Heading «[name] · 2027 · النسخة 2». The `needs-review` icon appears only in the list row.
- **«المرفقات»**: one row per file. Tapping a row opens it (the opening is audited). A tick box per row reads «تم الفحص» (rule ב.2.ז, the attachment check). A required file that is missing shows the chip «مطلوب»; it cannot happen after a send, but older data might show it.
- Sensitive fields use payroll's existing reveal for the ID number.
- **Reject**: the footer's «رفض» turns the footer into an `InPlaceConfirm` with «سبب الرفض» (required, one line, `dir="auto"`). Cancel or «رفض». The drawer closes, the row leaves the group, and an undo toast is *not* offered, because the employee is notified immediately and that cannot be taken back. That is the one place an in-place confirm is right (*agency*: confirm only the irreversible).

**S15-U · sign with your own certificate (ships first)**
1. Attachments ticked. The footer's primary action is **«تنزيل للتوقيع»**. It gives the locked PDF with an empty signature field placed on the employer's signature box, so Adobe, Foxit or ComsignTrust put their visible stamp (with its date) where the rule expects the signing date (ב.2.ח). *For the planner: confirm that the tools' visible stamp carries the date. If it does not, the server needs a way to show the date without breaking the signature. Engineering decides.*
2. The pane then shows a drop zone **«رفع الملف الموقّع»** (`upload`; Choose file stays on a phone, drag-and-drop on a desktop).
3. **Checking:** the row shows a spinner and «جارٍ الفحص…»
4. **Accepted:** the pane shows «مقبول · وُقّع في 20 كانون الأول 2026، 09:15» (the date is read from the signature). The drawer closes on the next press or after 1.5 s, the row flashes in the list (existing `row-flash`), and the employee is notified.
5. **Errors** (a banner at the top of the pane, `role="alert"`, the drop zone stays):
   - «هذا ليس الملف الذي أرسله الموظف» (the hash of the content before signing does not match the locked file)
   - «الملف غير موقّع بتوقيع إلكتروني معتمد» (no signature, or not an approved one)
   - «شهادة التوقيع منتهية» (expired or revoked certificate)
   - «تم تعديل الملف بعد التوقيع» (a broken byte range)
   - «ارفع ملف PDF» (wrong type) / the existing too-large line
   - offline: «لا يوجد اتصال» + «إعادة المحاولة»
6. **On the phone:** «تنزيل للتوقيع» and the drop zone are replaced by one muted row with the `lock` icon: «التوقيع من الحاسوب». Review and Reject work.

**S15-A · accept and sign in the app (after Q1)**
- The footer's primary action is **«قبول وتوقيع»**. Pressing it shows the button spinner, «جارٍ التوقيع…». Success is as in U step 4.
- **The timestamp authority is down:** the version stays waiting, never accepted. The row in the list gets the chip «لم يُوقَّع بعد», and the drawer shows «لم يكتمل التوقيع» + «إعادة المحاولة». The server retries with backoff; the button is for impatience.
- It works the same on the phone.
- *Only one variant is live per deployment. The port chooses it, and the screens differ only in the footer and the pane's lower half.*

**S16 · versions** (in the employee drawer's «نموذج 101» part, and on the phone's segment): one row per version, newest first. «النسخة 3 · الحالية · 20 كانون الأول 2026» + «تنزيل PDF». «النسخة 2 · سابقة». «النسخة 1» with the chip «مرفوض» and the reason under it. Tapping a row opens the read-only review drawer (`readOnly`). A year selector (`SegmentedTabs`) appears only when there is more than one tax year.

---

## 5. State inventory

| Screen | Empty | Loading | Error | Offline | Locked out | Expired link | Rejected | Defective | Superseded |
|---|---|---|---|---|---|---|---|---|---|
| E-Hello / code / password | — | `BrandLoader` at boot, button spinner on send and sign-in | Field errors (wrong code or password), send failed: «تعذّر إرسال الرمز» + retry | Button line «لا يوجد اتصال» + «إعادة المحاولة» | «تم إيقاف الدخول حتى 14:47», inputs disabled, nothing else | One dead-link line (the same for revoked, replaced, unknown, or the employee has left) | — | — | — |
| E-Step (each part) | ג: no children, an empty list + «إضافة طفل» (valid). ט: no option (valid). | `Skeleton` for the fields on the first load; save state per field (`pending` icon) | Inline field errors + one banner after the press; upload refused (reason) | Edits stay on the page; unsaved fields show `pending`; the button says «لا يوجد اتصال» | Session ended → return sign-in, the same step | Dead-link line | — | — | — |
| E-Declaration | — | Render skeleton; the «إرسال» spinner | Wrong password; the send failed | As above; nothing is locked | Counts toward the lockout | — | — | — | — |
| E-Result | — | `BrandLoader` | Download failed: «تعذّر التنزيل» + retry | The list shows the last loaded data; download shows «لا يوجد اتصال» | — | Dead-link line | Chip «مرفوض» + reason + «نسخة جديدة» | Chip «معيب» on the year | Row label «سابقة» |
| P-Employees list (group) | The group is hidden when nothing waits | The list `Skeleton` (existing) | `QueryView` error (existing) | The portal's offline banner (existing) | — | Row chip «الدعوة أُلغيت» | Row chip «مرفوض» | Row chip «معيب» | — |
| P-Employee drawer › نموذج 101 | No invitation and no form: «إرسال الدعوة» only | `Skeleton` | `QueryView` error | Existing | — | «رابط جديد» is the only action | As S16 | Chip on the year header | As S16 |
| P-S1 pane | — | «إنشاء الرابط» spinner | Invalid contact: «أدخل رقم جوال أو بريدًا صحيحًا» | The button is disabled with the offline banner | — | — | — | — | — |
| P-S15 (U / A) | — | Render skeleton; U «جارٍ الفحص…»; A «جارٍ التوقيع…» | U's five upload errors; A «لم يكتمل التوقيع» + retry; reject without a reason: «اكتب السبب» | Banner + retry; no state change | — | — | Read-only view (`readOnly`) | — | Read-only + «سابقة» |
| Phone (Flutter) employer screens | As the portal | `Skeleton`-style placeholders (existing) | The existing `employeeUnreachable` / `employeeNotSaved` lines | The app's offline line (existing) | — | Chip | Chip | Chip | Label |

---

## 6. Copy deck (draft; ar first, en, he)

Only strings a person reads. Keys are under `hosted.form101.*` (portal) and `form101*` (Flutter ARB). `{}` are placeholders. Dates use `getLocale` (Levantine months, Latin digits); times use `CLOCK_24H` / `HH:mm`.

### Verbatim Tax Authority text (never edited, every UI language)
- **Declaration (he):** «אני מצהיר/ה בזאת כי הפרטים שמסרתי בטופס זה הינם מלאים ונכונים. ידוע לי כי נכונות ואמיתות המידע שמולא בטופס הינן באחריותי האישית והמלאה בלבד. ידוע לי שהשמטה או מסירת פרטים לא נכונים הינה עבירה על פקודת מס הכנסה, ואני מתחייב/ת להודיע ל‑{שם המעסיק} על כל שינוי שיחול בפרטי האישיים ובפרטים שמולאו על ידי בטופס לא יאוחר משבוע ימים מתאריך השינוי»
- **Employee copy line (he):** «מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק»
- The aids (ar, en) are drafts, shown beside the Hebrew and never instead of it. Their text is as in the wireframe's S10 and S11, after arabic-copy-pass.

### Employee

| Key | ar | en | he |
|---|---|---|---|
| title | نموذج 101 · {year} | Form 101 · {year} | טופס 101 · {year} |
| sendCode | أرسل الرمز | Send code | שליחת קוד |
| codeSentTo | أُرسل إلى {masked} | Sent to {masked} | נשלח אל {masked} |
| codeLabel | الرمز | Code | קוד אימות |
| resend | إعادة الإرسال | Resend | שליחה חוזרת |
| resendAt | إعادة الإرسال {time} | Resend at {time} | שליחה חוזרת ב-{time} |
| password | كلمة السر | Password | סיסמה אישית |
| passwordConfirm | تأكيد كلمة السر | Confirm password | אימות סיסמה |
| passwordMin | 8 أحرف على الأقل | At least 8 characters | לפחות 8 תווים |
| passwordWeak | كلمة السر هذه مكشوفة. اختر غيرها. | This password is known to attackers. Choose another. | הסיסמה הזו חשופה. יש לבחור אחרת. |
| show / hide (a11y) | إظهار / إخفاء كلمة السر | Show / hide password | הצגה / הסתרה של הסיסמה |
| signIn | دخول | Sign in | כניסה |
| continue | متابعة | Continue | המשך |
| confirmContinue | تأكيد ومتابعة | Confirm and continue | אישור והמשך |
| back | رجوع | Back | חזרה |
| wrongCode | الرمز غير صحيح | Wrong code | הקוד שגוי |
| wrongPassword | كلمة السر غير صحيحة | Wrong password | הסיסמה שגויה |
| lockedUntil | تم إيقاف الدخول حتى {time} | Sign-in paused until {time} | הכניסה נחסמה עד {time} |
| forgot | نسيت كلمة السر؟ | Forgot password? | שכחתי סיסמה |
| forgotAnswer | اطلب دعوة جديدة من صاحب العمل. | Ask your employer for a new invitation. | יש לבקש הזמנה חדשה מהמעסיק. |
| deadLink | هذا الرابط لا يعمل. اطلب رابطًا جديدًا من صاحب العمل. | This link doesn't work. Ask your employer for a new one. | הקישור אינו פעיל. יש לבקש קישור חדש מהמעסיק. |
| sendCodeFailed | تعذّر إرسال الرمز | Couldn't send the code | לא ניתן לשלוח את הקוד |
| offline | لا يوجد اتصال | No connection | אין חיבור |
| retry | إعادة المحاولة | Try again | ניסיון חוזר |
| stepOf | {n} من {total} | {n} of {total} | {n} מתוך {total} |
| carriedFrom (icon label) | منقول من {year} | Carried from {year} | הועבר מ-{year} |
| required (a11y and error) | مطلوب | Required | שדה חובה |
| fillRequired | أكمل الحقول المطلوبة | Fill in the required fields | יש למלא את שדות החובה |
| attachRequired | أرفق المستندات المطلوبة | Attach the required documents | יש לצרף את המסמכים הנדרשים |
| takePhoto | التقاط صورة | Take a photo | צילום |
| chooseFile | اختيار ملف | Choose file | בחירת קובץ |
| unchanged | لم يتغيّر | Unchanged | לא השתנה |
| replace | استبدال | Replace | החלפה |
| scanning | قيد الفحص | Checking | בבדיקה |
| addChild | إضافة طفل | Add a child | הוספת ילד/ה |
| addIncome | إضافة دخل آخر | Add other income | הוספת הכנסה נוספת |
| edit | تعديل | Edit | עריכה |
| producedAt | تاريخ الإنتاج: {date}، {time} | Produced {date}, {time} | הופק ב-{date}, {time} |
| aidLabel | ترجمة للمساعدة | Translation, for help | — |
| declarationTick | أوافق على التصريح أعلاه | I agree to the declaration above | אני מאשר/ת את ההצהרה |
| tickMissing | ضع علامة على التصريح | Tick the declaration | יש לסמן את ההצהרה |
| passwordAgain | كلمة السر | Password | סיסמה אישית |
| send | إرسال | Send | שליחה |
| sentAt | أُرسل في {date}، {time} | Sent {date}, {time} | נשלח ב-{date}, {time} |
| waiting | بانتظار صاحب العمل | Waiting for your employer | ממתין למעסיק |
| downloadCopy | تنزيل النسخة | Download copy | הורדת עותק |
| accepted | مقبول | Accepted | התקבל |
| signedAt | وُقّع في {date}، {time} | Signed {date}, {time} | נחתם ב-{date}, {time} |
| downloadPdf | تنزيل PDF | Download PDF | הורדת PDF |
| updateMine | تحديث بياناتي | Update my details | עדכון הפרטים שלי |
| rejected | مرفوض | Rejected | נדחה |
| reason | السبب: {reason} | Reason: {reason} | סיבה: {reason} |
| newVersion | نسخة جديدة | New version | גרסה חדשה |
| downloadRejected | تنزيل النسخة المرفوضة | Download rejected version | הורדת הגרסה שנדחתה |
| defective | معيب | Defective | פגום |
| version | النسخة {n} | Version {n} | גרסה {n} |
| current | الحالية | Current | נוכחית |
| earlier | سابقة | Earlier | קודמת |
| downloadFailed | تعذّر التنزيل | Couldn't download | ההורדה נכשלה |

Field labels for parts ב to ט follow the brief's §7 field table, one key per field, in all three languages, generated from the same table as the rules engine. The Hebrew labels are the Tax Authority's own field names. The Arabic and English go through arabic-copy-pass and /slopmonster, and the table is the single source.

### Employer (portal and phone)

| Key | ar | en | he |
|---|---|---|---|
| partTab | نموذج 101 | Form 101 | טופס 101 |
| invite | إرسال الدعوة | Send invitation | שליחת הזמנה |
| inviteAll | دعوة الجميع لسنة {year} · {n} | Invite everyone for {year} · {n} | הזמנת כולם לשנת {year} · {n} |
| inviteAllConfirm | سيصل رابط إلى {n} موظفين | A link will go to {n} employees | קישור יישלח אל {n} עובדים |
| addNumber | أضف رقمًا | Add a number | הוספת מספר |
| taxYear | السنة الضريبية | Tax year | שנת מס |
| contact | جوال أو بريد للرمز | Mobile or email for the code | נייד או דוא״ל לקוד |
| contactInvalid | أدخل رقم جوال أو بريدًا صحيحًا | Enter a valid mobile or email | יש להזין נייד או דוא״ל תקינים |
| replacesLink | يحلّ محل الرابط السابق | Replaces the earlier link | מחליף את הקישור הקודם |
| createLink | إنشاء الرابط | Create link | יצירת קישור |
| share | مشاركة | Share | שיתוף |
| copy / copied | نسخ / تم النسخ | Copy / Copied | העתקה / הועתק |
| inviteRow | دعوة · {date} | Invited · {date} | הוזמן/ה · {date} |
| newLink | رابط جديد | New link | קישור חדש |
| cancelInvite | إلغاء | Cancel | ביטול |
| cancelInviteConfirm | سيتوقف الرابط عن العمل | The link will stop working | הקישור יפסיק לעבוד |
| waitingGroup | بانتظار المراجعة · {n} | Waiting for review · {n} | ממתינים לבדיקה · {n} |
| homeTodo | نماذج 101 بانتظار المراجعة · {n} | Form 101s to review · {n} | טפסי 101 לבדיקה · {n} |
| review | مراجعة | Review | בדיקה |
| missingForm | بدون نموذج | No form | אין טופס |
| inviteRevoked | الدعوة أُلغيت | Invitation stopped | ההזמנה בוטלה |
| reviewTitle | {name} · {year} · النسخة {n} | {name} · {year} · Version {n} | {name} · {year} · גרסה {n} |
| attachments | المرفقات | Attachments | קבצים מצורפים |
| checked | تم الفحص | Checked | נבדק |
| neededChip | مطلوب | Needed | נדרש |
| reject | رفض | Reject | דחייה |
| rejectReason | سبب الرفض | Reason | סיבת הדחייה |
| rejectReasonMissing | اكتب السبب | Write the reason | יש לכתוב סיבה |
| **U** downloadToSign | تنزيل للتوقيع | Download to sign | הורדה לחתימה |
| **U** uploadSigned | رفع الملف الموقّع | Upload the signed file | העלאת הקובץ החתום |
| **U** checking | جارٍ الفحص… | Checking… | בבדיקה… |
| **U** errWrongFile | هذا ليس الملف الذي أرسله الموظف | This isn't the file the employee sent | זה לא הקובץ שהעובד/ת שלח/ה |
| **U** errNoSignature | الملف غير موقّع بتوقيع إلكتروني معتمد | The file has no approved electronic signature | הקובץ אינו חתום בחתימה אלקטרונית מאושרת |
| **U** errExpired | شهادة التوقيع منتهية | The signing certificate has expired | תוקף תעודת החתימה פג |
| **U** errAltered | تم تعديل الملف بعد التوقيع | The file was changed after signing | הקובץ שונה לאחר החתימה |
| **U** errNotPdf | ارفع ملف PDF | Upload a PDF | יש להעלות קובץ PDF |
| **U** phoneOnly | التوقيع من الحاسوب | Sign from a computer | החתימה מהמחשב |
| **A** acceptSign | قبول وتوقيع | Accept and sign | אישור וחתימה |
| **A** signing | جارٍ التوقيع… | Signing… | בחתימה… |
| **A** notSigned (chip) | لم يُوقَّع بعد | Not signed yet | טרם נחתם |
| **A** signIncomplete | لم يكتمل التوقيع | Signing didn't finish | החתימה לא הושלמה |
| acceptedAt | مقبول · وُقّع في {date}، {time} | Accepted · signed {date}, {time} | התקבל · נחתם ב-{date}, {time} |

### Messages (SMS, email subject; push to the employer)

| Message | ar | en | he |
|---|---|---|---|
| Share text (the employer's language) | {employer}: نموذج 101 لسنة {year}: {link} | {employer}: Form 101 for {year}: {link} | {employer}: טופס 101 לשנת {year}: {link} |
| Code SMS (the employee's last language, Arabic by default) | رمز نموذج 101: {code}\n\n@app.mtb3a.com #{code} | Form 101 code: {code}\n\n@app.mtb3a.com #{code} | קוד לטופס 101: {code}\n\n@app.mtb3a.com #{code} |
| Accepted | {employer}: نموذج 101 لسنة {year} قُبل. {link} | {employer}: your Form 101 for {year} was accepted. {link} | {employer}: טופס 101 לשנת {year} התקבל. {link} |
| Rejected | {employer}: نموذج 101 لسنة {year} رُفض. {link} | {employer}: your Form 101 for {year} was rejected. {link} | {employer}: טופס 101 לשנת {year} נדחה. {link} |
| Push to the employer | {first name} أرسل نموذج 101 | {first name} sent Form 101 | {first name} שלח/ה טופס 101 |

No reason, ID or other content goes in any message. The name in the push follows the reversed lock-screen rule for senders (MUT-1814/1815). The employee's notifications carry only the employer's name.

---

## 7. /apple-design pass (each finding names its principle)

| # | Finding | Change | Principle |
|---|---|---|---|
| D1 | Greyed-out "Continue" with a top banner told people *that* something was wrong but not *where* | The button is always live. A press goes to the first gap, shows inline errors, then one banner | Feedback (validate inline); Wayfinding |
| D2 | A tick box plus a confirm button on each carried part meant two actions for one decision | The button is the confirmation | Simplicity; Purpose |
| D3 | A "view whole form" link before the declaration could be skipped, against the rule | The form is shown inline with «تعديل» per part | Responsibility; Simplicity (adding context simplifies) |
| D4 | The code was sent on open, before the person saw where it goes | «أرسل الرمز» shows the masked destination first | Agency; Responsibility (privacy at the right moment) |
| D5 | Code and password on one screen on return visits | Two short screens, each with one input and its own keyboard (numeric, then text) | Simplicity; Flexibility (platform: the phone's keyboards) |
| D6 | The step transition was unspecified | Enter from the reading direction's end and return the same way; critically damped spring; opacity-only under reduced motion; a step change never blocks input | Spatial consistency; Interruptibility; Reduced motion |
| D7 | The lockout said "after 15 minutes" | The clock time, 24-hour | Simplicity; Craft |
| D8 | «منقول من 2026» and «لم يُنقل…» lines crowded the carried parts | Icon with a label; the line removed | Simplicity; Basel's minimal-copy rule |
| D9 | A separate queue drawer was a place to go | The waiting forms group at the top of the place the employer already uses, plus a Home to-do | Familiarity; Grouping and mapping |
| D10 | The reject confirm and "Accept and sign" sat side by side with equal weight | Reject is secondary and confirms in place (it notifies the employee and cannot be undone). Accept is primary and has no confirm (it is the intended path and the employee waits on it). | Agency (confirm only the irreversible); Clarity |
| D11 | "Sign from a computer" for U on a phone could look like a broken button | A muted row with the `lock` icon, not a disabled button | Wayfinding; Familiarity |
| D12 | Rail labels mixed Hebrew and transliterated letters | The part name in the UI language plus the Hebrew letter as a muted reference | Familiarity (the reference people already use); Consistency |
| D13 | Press feedback | Every control on `/101` uses `Button` or `press` (DESIGN.md "Press feedback"); the PinBoxes respond on input, not on blur | Response |
| D14 | Dynamic text and reach | Sizes in `rem`, the primary button pinned at the bottom on a phone (reachable one-handed), 44 px targets, VoiceOver order: heading, fields, button; errors read through `aria-describedby` | Flexibility; Accessibility |
| D15 | The "sent" moment | One quiet, physical moment (the form locks), with a still under reduced motion. No confetti: the form is not finished until the employer signs. | Delight (as the result of the rest); Utility of feedback |

---

## 8. Per-surface contract

### 8.1 Portal · public employee route `/101`
- Route `/101`, public, `getParentRoute: rootRoute`, as `/u`. Token in the fragment, stripped with `replace`, kept for this tab only (as `rememberToken` on `/u`). `usePrivatePageMeta()` (noindex, no referrer) and `useNoReporterUser()`.
- Shell `hp-guest` / `hp-guest-card` (420 px). It opens in Arabic. A three-language switch («عربي · עברית · English») sits in the card header, because the employee is not a user with a saved language. The last choice is sent with the session, so SMS go out in it.
- **No client-side analytics on this page** (the `/u` precedent, ADR-396). `form101_started`, `form101_part_confirmed{part}`, `form101_sent`, `form101_signin_locked` and `form101_pdf_downloaded` are emitted **server-side** at the matching API calls, through the analytics contract guard, with only `{taxYear, carryOver, part}`.
- The rules engine (shared pure module) runs in the page for instant feedback. The server is authoritative.
- Reuses `PinBoxes`, `SignInCodeStep`'s autofill and resend timing, the `/u` upload controls, `DateField` (Levantine months), `Button isLoading`, `BrandLoader`, `Skeleton`, `hp-banner-error`, `AlertIcon`, `LockIcon`, `InfoIcon`, and the generated `AttachIcon`, `DownloadIcon`, `UploadIcon`, `VisibilityIcon`, `VisibilityOffIcon`, `FileIcon`, `PendingIcon`, `SuccessIcon`, `ErrorIcon`. New: a `Stepper` (rail plus progress bar) to register in COMPONENT_REGISTRY. Check `StatusSegment` first: it is a segment control, not a stepper, so it is not a 70% overlap.
- It works at 375 px with no horizontal scroll. The form render zooms on its own layer.

### 8.2 Portal · employer drawers
- **The employee drawer** (`EmployeeDrawer.tsx`) adds the part `form101` beside details, documents and payslips. The URL key is `?employee=<id>&part=form101`. S1 and S1b are panes in that drawer (`go()` merges keys). S16 is the part's body.
- **The Employees list** (`EmployeesPage.tsx`) adds the «بانتظار المراجعة · n» group above the table, rows sorted oldest first, the action «مراجعة» as a `.hp-link-button` (not a chip). Problem chips are `Badge` `-error`/`-warning`: missing form = warning, defective = error, rejected = warning, invitation stopped = neutral.
- **The review drawer** opens on `?form101=<versionId>`, `Drawer size="wide"` with the `hp-receipt-review` grid (render | pane); under 760 px the render stacks on top. U or A is chosen by `/v1/me` features (whichever `Form101Signer` adapter is live). Reject uses `InPlaceConfirm` in the footer. `readOnly` for earlier and rejected versions.
- **Home to-do:** one row in Receipts & to-dos when n > 0. It is not a total and not a money figure (the no-totals-on-home rule holds).
- **Books check:** "missing" and "defective" items, as MUT-1429 asked.
- Events (client, through the contract guard): `form101_invited` (link created), `form101_review_opened`, `form101_defective_seen` (the first time per year the chip is drawn for this profile). `form101_accepted` and `form101_rejected` are server-side, after the signature is verified (U) or the timestamp (A).
- The accountant's view (`ClientPayroll.tsx`) mounts the same drawers. The audit row carries the actor's own id.

### 8.3 Phone app (Flutter) · employer
- **The employee screen** (`employee_screen.dart`) adds a fourth segment, «نموذج 101», beside details, documents and payslips. Its body: the year header with a problem chip (if any), the invitation row (share through the existing `shareText` path, the same as the upload link), «إرسال الدعوة» (full-screen sheet: year, contact, «إنشاء الرابط», then the share sheet), and the versions list (S16).
- **The employees list** (`employees_screen.dart`): the «بانتظار المراجعة · n» section at the top when n > 0, and problem chips on rows.
- **Review** is a full-screen route: the render on top (pinch zoom), then the attachments (tap opens the existing image or PDF viewer) with tick boxes, then the actions. **U:** Reject only, plus the «التوقيع من الحاسوب» row with `lock`. **A:** «قبول وتوقيع» and «رفض». Haptics: light impact on a successful accept, on the same frame as the success state; none on reject.
- **Push** "{first name} sent Form 101" carries an in-app route to the review. Lock-screen naming follows MUT-1814/1815.
- **App links:** the app must **not** claim `/101` (neither `app_link_listener.dart` nor the associated-domains and Android intent filters), so the employee link always opens the browser, even on an owner's phone.
- Times are `HH:mm`; Arabic months come from `levantine_months.dart`; strings go in the ARB files in ar, en and he.
- The same event names come from the app's analytics wrapper for invited, review_opened and defective_seen. They must be in mini-crm `docs/analytics/events.json` before the phone branch merges.

---

## 9. Phone recommendation: the employee flow opens the portal page, not a native screen

**Recommendation:** the employee fills, signs and downloads Form 101 in the phone's browser at `/101`. The MTB3A phone app builds only the employer's side (invite, waiting group, review, versions) natively.

**Reasons**
1. **Employees don't have the app.** MTB3A is the employer's or the accountant's app, and the employee has no account (they have a payroll-scoped password). A native flow would mean "install an app to fill a yearly form", which is the opposite of *starts where they already are*. Research: ovdim.io and the others in `research.md` all send a link that opens in the browser.
2. **A universal link only opens the app if it is installed and the path is claimed.** For almost every employee the link lands in the browser anyway, so a native flow would serve a handful of people (owners who are also employees elsewhere).
3. **Build cost.** Native would duplicate the biggest part of the epic in Dart: seven step screens, the field table and rules engine (or a server-driven form renderer), attachment capture and upload, the form render and PDF, password and code sign-in, the declaration, three languages, and a second QA catalogue (`qa/features/ios`) for a flow each employee uses once or twice a year. The browser page is one build, phone-first by design (B), and has a direct precedent (`/u`, MUT-998, the same audience).
4. **One authority for the legal text and the rules.** The declaration, its hash and the field rules run from one place, so a rules update (`rulesVersion`) ships with one deploy and no store review.
5. **Privacy.** No sensitive form data is stored in an app's local storage on a shared or family phone. The browser page keeps nothing (section 4, saving).

**Cost to the AC:** MUT-1887's acceptance line needs the rewording in "Changes to B" item 10. If Basel insists on native later, the field table is data and the API is the same, so a native renderer can be added without redoing the server.

---

## 10. QA hooks (adds to the brief's §15)

These add steps to existing scenarios. There are no new scenario ids except `F101-SIGN-U`. The one new id is listed so the planner can add it.

- `F101-SIGNIN`: first-visit order (send code → code → set password); return order (password → code); lockout shows the clock time; the dead link is a single line for expired, revoked and replaced links.
- `F101-FILL`: the step count changes with ID and marital status (a single passport holder sees «من 4»); Continue with gaps jumps to the first gap.
- `F101-CARRY`: no tick box; editing a confirmed part asks for its confirmation again.
- `F101-DECLARE`: the form render shows inline before the tick; the Hebrew is byte-identical in ar, en and he; Send without the tick gives an inline error.
- `F101-REVIEW`: run it with the **U** adapter first. A new scenario, `F101-SIGN-U`, uploads (a) a correctly signed file, (b) a different file, (c) an unsigned file, (d) a file with an expired certificate, (e) a file changed after signing, and each case shows its line. On the phone, U shows «التوقيع من الحاسوب».
- `F101-VERSIONS`: «تحديث بياناتي» from Accepted starts version n+1, carried over.
- Phone (Flutter `qa/features/ios/`): segment, waiting group, review route (U: reject only), and that a `/101` link opens the browser.

---

## 11. Icons and moments for the moments-designer

### Icons: what exists (use these)

| Need | Icon | Portal | Flutter |
|---|---|---|---|
| Attach a document | `attach` | yes | yes |
| Upload the signed PDF (U) | `upload` | yes | yes |
| Download a PDF or copy | `download` | yes | yes |
| Show or hide the password | `visibility` / `visibility-off` | yes (in the generated set; the portal uses none yet) | yes |
| The whole form, full screen | `file` | yes | yes |
| Locked or sent; "sign from a computer"; lockout | `lock` | yes (`LockIcon`) | yes |
| Errors | `error` / `AlertIcon` | yes | yes |
| Saved or accepted | `success` | yes | yes |
| An unsaved field or a waiting state | `pending` | yes | yes |
| Copy or share the link | `copy`, `share`, `link` | yes | yes |
| The employee in the list | `employees`, `person` | yes | yes |
| Waiting for review (list row and group) | `needs-review` | yes | **missing in Flutter**. It exists in mini-crm's set and should be brought into the Flutter set from the same Claude Design source, not redrawn. |
| Books-check item | `books-check` | yes | yes |
| Back between steps | `back` / `chevron` (mirror in RTL) | yes | yes |

### Icons: missing from both sets (order from Claude Design)

1. **`carried-over`**: data brought from last year's form (the part heading on ב, ג, ו). Labelled «منقول من {year}».
2. **`signature`**: a signed document or signing (U's «تنزيل للتوقيع», A's «قبول وتوقيع», the signed mark beside «وُقّع في…» in the versions list). It must read as a signature, not as `edit`.

No other icon is needed. The versions list (S16) uses bare rows. The «نموذج 101» segment is text only.

### Moments (still, motion, haptics) for the moments-designer to decide

| Moment | Where | Suggestion | Reduced motion |
|---|---|---|---|
| **M1 · Form locked and sent** | E3 → S11, employee | MOTION, short (under 1 s): the form settles and locks (the `lock` closing on the page), then rests as the still on S11. Calm, no celebration; the employer still has to sign. | The still |
| **M2 · Accepted and signed** | S12, employee; the employer's S15 success | STILL: the signed form (the signature mark on the page). The employer gets a row flash in the list (existing `row-flash`) and, on the phone, a light haptic on the same frame. | Still; flash becomes a fade |
| **M3 · Dead link** | `/101` dead state | Reuse the existing `empty-state` scene. No new art. | — |
| **M4 · Step transition** | E2 | Token motion only (`--ease-spring`, from the reading direction's end). Specified here, no Claude Design. | 150 ms fade |
| **M5 · Upload checking (U)** | S15-U | Button or row spinner only. No art. | — |

Haptics: phone employer side only (M2, light impact). The employee's web page has none, because iOS Safari has no vibration API. No sound anywhere.

---

## 12. Open items handed back to the planner (technical, not for Basel)

1. **Link lifetime.** The brief has a 14-day link, but the employee also needs a door for the rest of the year (to see the result, download the PDF, update details). My proposal: 14 days to *first sign-in*. Once the password is set, the link stays the employee's door until the employer stops it, makes a new one, or the employee leaves. Each visit still needs password + code. The accepted and rejected messages carry the same link.
2. **U and the signing date (ב.2.ח).** The to-sign PDF carries an empty signature field on the employer's box. Confirm that the common signing tools stamp a visible date in it. If not, decide how the date gets shown without breaking the signature.
3. **U's final file and the employee-copy line.** In U the signed file *is* the employee-locked file, so it still carries «מסמך זה יהא תקף רק לאחר חתימתו…». That is true once signed, but confirm the Tax Authority is fine with it, or render the to-sign file without the line (the employee's copy keeps it).
4. **Invite all (S1b)** sends SMS through MUT-1436's transport (`SMS_PROVIDER`). The cost is one SMS per employee per year plus the codes. Keep it, or defer it to a follow-up ticket.
5. **`needs-review` in the Flutter set** and the two new icons go into the moments-designer's brief.
