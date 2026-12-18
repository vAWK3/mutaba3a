# MUT-2274 UX: "Ways to pay" on the customer's statement page

ux-architect for plan-mut-2274, 2026-12-18. Inputs: `research.md` (this folder), MUT-2005 W1 (`ux-get-paid-issue.md`, `final-w1-get-paid.html` on `plan/mut-2005`, the approved Remind drawer and sheet), `DESIGN.md`, MColors (`mutaba3a_theme.dart` on flutter `origin/mac-main`), `StatementLinkPage.tsx` and `statementLinkCopy.ts`, and `docs/i18n/glossary.md`.

Wireframes: `wireframes-how-to-pay.html`, one page. It has three whole alternatives (A, B, C) and four parts:
- **Business default**: where the business turns ways on and orders them.
- **Customer exception**: a different set for one customer.
- **Remind (this send)**: the W1 drawer and sheet with a Ways to pay row.
- **What the customer sees**: the WhatsApp message, the page on a phone, and the same page on a computer. All three alternatives share these frames.

The toggles are ar/en/he (RTL), light/dark, and five states: Normal, Nothing set up, Only phone, Link off, Offline. Two frame chips add more: Viewer (Owner or Accountant, read-only) on the first two parts, and "Link last sent 12 / 61 days" on the customer part, which shows the 60-day hide. The portal frame is 1180 px wide and the phone frame is 390×844. Tokens, chrome and conventions come from W1 final. Its CSS is copied as is, and the tokens are MColors.

**Test.** The page ran in jsdom (Node 22, jsdom from the main checkout). The test went through every alternative × language × theme × state × part combination and clicked about 11,500 actions. It found no script error, no blank frame, and no `undefined`, `NaN` or `[object` in the text. Scripted checks:
- B, nothing set up: + Ways to pay, then the bank consent, then Show, then Done gives a Bank transfer chip, and the message reads «للاطلاع والدفع».
- The customer page shows the bank details. At 61 days the bank rows are gone and the phone row stays.
- With nothing set up, the customer page has no Ways to pay section.

The script is an IIFE. Storage reads and writes are in try/catch. There is no `alert` or `confirm`.

**Recommendation: B, "Set up when sending".** The reasons are in §7. All copy is a draft. Arabic goes through `arabic-copy-pass` and English through `/slopmonster` before Basel approves it.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The section (owner and customer) | طرق الدفع | Ways to pay | דרכי תשלום | The same words on the owner side and on the customer page. |
| Bank transfer | تحويل بنكي | Bank transfer | העברה בנקאית | Glossary `bank-transfer`. The account is the one marked "Prints on invoices" in Business details (MUT-1607/1580). |
| Payment link | رابط الدفع | Payment link | קישור לתשלום | An https URL to the business's own pay page (Bit, PayPal, a provider). On the customer page the button is **Pay / ادفع / לתשלום** plus `external-link`. |
| Cheque | شيك | Cheque | שיק | Shows **Payable to / لأمر / לפקודת** + payee. The payee defaults to the legal name in Business details and can be edited. |
| Cash | نقدًا | Cash | מזומן | The sub-line reads **At the office / في المكتب / במשרד**. It has no action. |
| Phone | الهاتف | Phone | טלפון | From Business details. Action **Call / اتصال / חיוג** (`tel:`). |
| Office | المكتب | Office | משרד | The address from Business details, plus optional **Opening hours / ساعات العمل / שעות פתיחה** (free text). Action **Open in Maps / فتح في الخرائط / פתיחה במפות**, a universal maps URL. No embedded map. |
| Bank fields (customer page) | البنك · الفرع · رقم الحساب · اسم صاحب الحساب · IBAN | Bank · Branch · Account number · Account holder · IBAN | בנק · סניף · מספר חשבון · שם המוטב · IBAN | This is the order Israeli bank apps ask for. Hebrew uses שם המוטב (the beneficiary) on the customer side. The owner side keeps שם בעל החשבון, as Business details does today. |
| Default (per customer) | الافتراضية | Default | ברירת מחדל | The customer follows the business set. |
| Different for this customer | مختلفة لهذا الزبون | Different for this customer | שונות ללקוח הזה | Customer override. زبون, never عميل. |
| This send | (the chips in Remind) | | | Not named. The ticks in the drawer are the request override. |

Cards are never a way to pay. A card on a profile is only its last 4 digits and it is for paying out. No row exists for it, and none is greyed out.

**Default order.** Payment link, Bank transfer, Cheque, Cash, Phone, Office. Paying-now ways come first and contact ways last (research steal 3). The owner can reorder: drag in the portal, long-press drag on the phone.

### Where it lives (per alternative)

| | A: a section in settings | B: set up when sending (rec.) | C: one Ways to pay page |
|---|---|---|---|
| Business default | Profile settings › **Ways to pay** (a new `PROFILE_SECTIONS` entry after Invoicing). Phone: Settings › profile › Ways to pay. | No section. Business details holds one row, "Ways to pay · Bank transfer · Phone ›", which opens **the pane** (portal drawer, phone full sheet). The same pane opens from Remind's "+ Ways to pay" or "Edit". | A page `/p/$id/ways-to-pay` with three columns: Ways · live preview of the customer's page · Customers with different ways. Reached from To collect (a text button above the table), the customer page and Remind's "Edit ›". Phone: one screen with a segment bar (Ways · Preview · Customers). |
| Customer exception | An inline block on the customer page: Default / Different, then ticks. | A row on the customer page, "Ways to pay · Default ›", which opens a drawer or sheet with the same choice. It is also created from Remind: "Keep for {first name}". | A row on the customer page that goes to the C page's Customers column. Exceptions are added and removed only there. |
| This send | Remind chips (all the business ways, preset from the customer's set). | The same chips, plus "Keep for {name}" and "Make default" once the ticks differ from the customer's set. | The same chips plus "Edit ›" to the page. |
| Nothing set up, in Remind | "+ Ways to pay" leaves the drawer for settings. | "+ Ways to pay" swaps the drawer body to the pane (the CorrectionPane pattern), then Done returns. | "+ Ways to pay" goes to the page. |

**Shared by all three:**
- The statement Send sheet (customer page › Statement link › Send/Copy) gets the same chips row as Remind.
- The customer's page `/s#token` gains a **Ways to pay ↓** button at the top and a **Ways to pay** section under the balance.

### Links between objects
- The set shown on a link is **the set stored at its last send** (Remind, the statement Send sheet, Copy link), intersected with the ways that are on and complete *now*. That has three effects:
  - turning a way **off** in the business hides it on every live link at once;
  - turning a way **on** reaches a customer with the next send;
  - links sent before this feature carry no set and show no ways until they are sent again.
  This follows "nothing is shared until turned on and sent". It is a planner decision and is recorded here because it is what the person experiences.
- Precedence when the drawer opens: the customer's set if one exists, else the business set. The person can untick or re-tick any business way for this send. The latest send wins.
- 60 days after the last send of a link, the Bank transfer and Payment link rows drop off that link (pending Basel). Phone, Office, Cheque and Cash stay. The customer is told nothing. The owner sees nothing either, and the next send renews it.
- The message line changes:
  - when the send carries at least one way: «للاطلاع والدفع: {link}» / "View and pay: {link}" / «לצפייה ולתשלום: {link}»;
  - with no ways (none set up, or all unticked), the line stays "Statement: {link}", because the page has nothing to pay with.
  Ways are never spelled out in the text.

---

## 2. Entry points per surface

| Surface | Entry points |
|---|---|
| Portal | Income › To collect row › Remind (drawer). Customer page › To collect › Remind. Home's weekly late card › Remind (W1). Customer page › Statement link › Send/Copy. A: Settings › profile › Ways to pay. B: Business details › Ways to pay row; Remind › + Ways to pay or Edit. C: To collect › Ways to pay; customer page row; Remind › Edit ›. |
| Phone | The same entry points. The Remind sheet comes from the W1 surfaces. A: Settings › profile › Ways to pay. B: the pane as a full sheet from Remind or Business details. C: a Ways to pay screen with three segments. |
| WhatsApp / Mail | The reminder or statement message, one line with the link. |
| The customer's phone | WhatsApp in-app browser or mail opens `/s#token` → top button → section. |
| Accountant (read-only member) | Sees the section, pane or page read-only: no switches, the account number masked as ••5678, the lock note "Read only". Remind isn't offered, as today. |

---

## 3. Journey

**Rana, first time (B).**
1. Rami is 31 days late. Rana taps Remind on his row, on the phone between jobs.
2. The W1 sheet rises. Under the documents is one quiet row: **+ Ways to pay**. She taps it.
3. The sheet body swaps to the pane. Her Leumi account is already there from Business details, as are her phone and the office address, all off.
4. She turns on Bank transfer. The row turns into a butter-tone confirm: **Customers will see:** with the five bank lines exactly as Rami will see them, then Cancel and Show. She taps Show.
5. She turns on Phone and taps Done. The sheet returns with chips: ✓ Bank transfer, ✓ Phone. The message line now reads «للاطلاع والدفع: mtb3a.com/s#R7kq…».
6. She taps WhatsApp and her own WhatsApp opens with the text. The toast reads "رامي حداد reminded · Undo".

**Rana, hundredth time.**
- She taps Remind and the chips are already set from her default. One tap on WhatsApp sends it.
- For Al-Noor, who pays in dollars from abroad, she once unticked Phone and tapped **Keep for Al-Noor**. Since then, Al-Noor's drawer opens with Bank transfer and Payment link only.
- She never visits a settings page.

**The customer (Rami).**
1. He taps the link in WhatsApp. The page opens in Arabic.
2. At the top: the business, and the **طرق الدفع ↓** button. Then the balance, **5,850.00 ₪**.
3. He taps the button and lands on the section.
4. In Bank transfer he taps Copy on the account number, switches to his Leumi app and pastes it. Back on the page he copies the holder name.
5. Or he taps **اتصال** and calls.
6. He never sees a sentence about rules, and nothing tells him that a way he didn't get exists.

**Ahmad, the accountant.** He opens the profile, sees the ways and which customers differ, read-only, with the account number masked.

---

## 4. Flows and edges

### F1 Turn ways on (business default)
1. Rows list all six ways in the business order. Each row has a drag handle, an icon, the name, a sub-line built from the data, and a switch.
2. Each way turns on as follows:
   - **Payment link:** turning it on opens an LTR URL field. Until the URL is `https://…`, the row shows the warn chip **Needs the link**, and the way is not shown to customers. The field error reads "A link starting with https://". With no URL there is no row on the customer page and nothing greyed.
   - **Bank transfer:** the first switch-on turns the row into the in-place consent (DESIGN "Destructive confirm" recipe, butter tone, not danger). It shows **Customers will see:**, the preview card, then Cancel (focused) and Show. After the first Show, switching it later needs no confirm. If no account is marked "Prints on invoices", the sub-line is **+ Bank account**, which goes to Business details.
   - **Cheque:** turning it on shows **Payable to**, prefilled with the legal name. An empty payee means the way is not shown.
   - **Office:** shows the address from Business details and an optional **Opening hours** field. With no address, the sub-line is "+ Address", which goes to Business details.
   - **Phone:** shows the number from Business details; with none, "+ Phone" goes there.
   - **Cash:** a switch only.
3. Every change saves on its own, with the toast "{way} on · Undo" or "{way} off · Undo" and a 6 s drain. There is no Save button.
4. The (i) beside the title opens one line: "Shown on the statement page you send." It is the only help on the page.

### F2 Customer exception
- A and B: **Default · Different for this customer** (a segment control). Different shows a tick per business way that is on; Default shows the set as one line.
- B also creates it from Remind: after an untick, **Keep for Rami** saves the ticks as Rami's set.
- C: Customers with different ways is a list of rows (name, their set, Remove) plus **+ Customer**.
- If a business way is turned off, it drops out of every customer's set. Turning it on again doesn't add it back to customers who differ; they keep their own choice.

### F3 Remind (this send), on the W1 drawer and sheet
1. The Ways to pay row sits under the ticked late documents and above the message: a label, then chips for every way the business has on.
   - The ticks are preset to the customer's set.
   - A tap toggles the way for this send only. The message line updates live: it shows View and pay while any way is ticked and Statement when none is.
   - With none ticked, the sub-line reads "No ways to pay in this send".
2. B only: once the ticks differ from the customer's set, two text buttons appear, **Keep for {first name}** and **Make default**. Each gives an Undo toast.
3. The channel tap stores the ticks on the link (the latest send wins) and records the reminder as W1 does.
4. Edges:
   - **Nothing set up:** a single add-row, **+ Ways to pay** (see §1 per alternative). The message keeps "Statement:".
   - **Only phone:** one chip, ✓ Phone. The message says View and pay.
   - **Link off** (the owner revoked the statement link): Remind creates a new link as today, and the link line shows the **New** chip. The new link carries this send's ways.
   - **Offline (phone):**
     - the chips are disabled at the current set, with `pending` and "Saves when online";
     - the send works (W1: cached URL, pending mark);
     - the set syncs with the reminder record;
     - settings switches are disabled under the offline banner;
     - a change that would show bank details later is never queued.
   - **Offline (portal):** the W1 offline banner. The portal is online-only.
   - **Error** creating or fetching the link: the W1 error banner, and the chips are disabled.
   - **Accountant:** no Remind.
   - **Second device:** the business set and customer sets come from the server, and the next open shows them.

### F4 The customer's page
1. Header: the business logo and name, address line, and Download PDF (existing).
2. **Ways to pay ↓** (lavender pill). It shows only when at least one way is shown, and it scrolls to the section.
3. Summary: Statement, customer · currency, "Up to date as of 18 كانون الأول 2026", **Balance owed** as the hero figure (existing).
4. **Ways to pay** section: one card per way, in the business order.
   - **Bank transfer:** five label/value rows, each with its own Copy (44 px). The header has **Copy all**, which copies the five lines with labels in the page language. Toast "Copied".
   - **Payment link:** a filled **Pay** button with `external-link`, opening in a new tab with `rel="noopener noreferrer"`. It is the only filled button on the page.
   - **Cheque:** Payable to + name, with Copy.
   - **Cash:** "At the office".
   - **Phone:** the number and **Call**.
   - **Office:** the address, the hours line and **Open in Maps**.
5. The existing movements list and footer.
6. Edges:
   - **Nothing set up / none sent:** no button and no section. The page is today's page.
   - **Only phone:** one card.
   - **After 60 days:** the bank and pay-link cards are gone, the rest stays, nothing is said.
   - **Link revoked:** the existing off page ("This statement link is no longer active · Contact {business}."), with no ways.
   - **Loading failed or offline:** the existing "The statement couldn't be opened." with Try again.
   - **Credit balance:** "Client in credit" (existing). The ways still show, since the customer may still want to call.
   - No session replay on this page (planner fact).

### F5 Personal profile (decided: not in v1)
Ways to pay is offered on **business profiles only**:
- the ways read Business details, which a personal profile doesn't have;
- Owed on personal profiles isn't a document a customer pays against.

On a personal profile, Remind has no Ways to pay row and the message keeps "Statement:". This is open question Q4 for Basel.

---

## 5. State inventory

| Screen | States |
|---|---|
| Ways editor (A section, B pane, C column, phone) | all off (nothing set up); some on; bank consent open; link on and URL missing or invalid (warn chip, field error); office with or without hours; cheque payee empty (not shown); missing data (+ Bank account, + Phone, + Address); offline (banner, switches disabled); accountant (read-only, masked, no handles); after a change (toast with Undo) |
| Customer exception | Default (one line); Different (ticks); no business ways (None + "+ Ways to pay"); offline (disabled); accountant (read-only); C list: none, rows, + Customer |
| Remind drawer / sheet | ways row: chips preset, a way unticked, none ticked; B: Keep / Make default shown; nothing set up (+ Ways to pay); B pane open inside the drawer; link New; offline (chips disabled, pending); error (W1); message line View and pay or Statement |
| Customer's page | full; nothing set up (no button, no section); only phone; after 60 days (no bank or pay link); link revoked (off page); failed or offline (retry); copied toast; Pay opens the provider; Call; Open in Maps |
| WhatsApp message | View and pay line; Statement line (no ways) |

---

## 6. Copy deck (draft; ar first)

| Key | ar | en | he |
|---|---|---|---|
| ways | طرق الدفع | Ways to pay | דרכי תשלום |
| waysJump (customer) | طرق الدفع ↓ | Ways to pay ↓ | דרכי תשלום ↓ |
| addWays | + طرق الدفع | + Ways to pay | + דרכי תשלום |
| waysInfo (behind i) | تظهر في صفحة كشف الحساب التي ترسلها. | Shown on the statement page you send. | מוצגות בדף החשבון שאתם שולחים. |
| bank | تحويل بنكي | Bank transfer | העברה בנקאית |
| link | رابط الدفع | Payment link | קישור לתשלום |
| cheque | شيك | Cheque | שיק |
| cash | نقدًا | Cash | מזומן |
| phone | الهاتف | Phone | טלפון |
| office | المكتب | Office | משרד |
| pay | ادفع | Pay | לתשלום |
| copy / copyAll / copied | نسخ / نسخ الكل / نُسخ | Copy / Copy all / Copied | העתקה / העתקת הכל / הועתק |
| call | اتصال | Call | חיוג |
| maps | فتح في الخرائط | Open in Maps | פתיחה במפות |
| payableTo | لأمر | Payable to | לפקודת |
| atOffice | في المكتب | At the office | במשרד |
| hours | ساعات العمل | Opening hours | שעות פתיחה |
| fBank / fBranch / fAcc | البنك / الفرع / رقم الحساب | Bank / Branch / Account number | בנק / סניף / מספר חשבון |
| fHolder (customer page) | اسم صاحب الحساب | Account holder | שם המוטב |
| fromBiz | من تفاصيل المصلحة | From Business details | מפרטי העסק |
| addBank / addPhone / addAddress | + حساب بنكي / + رقم هاتف / + العنوان | + Bank account / + Phone / + Address | + חשבון בנק / + טלפון / + כתובת |
| needsLink | ينقصه الرابط | Needs the link | חסר קישור |
| urlErr | رابط يبدأ بـ https:// | A link starting with https:// | קישור שמתחיל ב־https:// |
| bankAsk | سيرى الزبائن: | Customers will see: | הלקוחות יראו: |
| show / cancel | إظهار / إلغاء | Show / Cancel | להציג / ביטול |
| toastOn / toastOff | {way}: تظهر / {way}: لا تظهر | {way} on / {way} off | {way}: מוצג / {way}: לא מוצג |
| dflt / diff | الافتراضية / مختلفة لهذا الزبون | Default / Different for this customer | ברירת מחדל / שונות ללקוח הזה |
| keepFor / makeDefault | احفظها لـ{name} / اجعلها الافتراضية | Keep for {name} / Make default | לשמור עבור {name} / לקבוע כברירת מחדל |
| kept / nowDefault | حُفظت لـ{name} / صارت الافتراضية | Kept for {name} / Now the default | נשמר עבור {name} / נקבע כברירת מחדל |
| noneForSend | بلا طرق دفع في هذا الإرسال | No ways to pay in this send | בלי דרכי תשלום בשליחה הזו |
| excTitle (C) | زبائن بطرق مختلفة | Customers with different ways | לקוחות עם דרכים אחרות |
| addExc (C) / remove | + زبون / إزالة | + Customer / Remove | + לקוח / הסרה |
| preview (C) | ما يراه الزبون | What the customer sees | מה הלקוח רואה |
| newLink | جديد | New | חדש |
| saveOnline | تُحفظ عند الاتصال | Saves when online | יישמר כשיהיה חיבור |
| readOnly | للاطلاع فقط | Read only | לצפייה בלבד |
| msgViewPay | للاطلاع والدفع: {link} | View and pay: {link} | לצפייה ולתשלום: {link} |
| msgStatement (no ways, unchanged) | كشف الحساب: {link} | Statement: {link} | דף החשבון: {link} |

Glossary rows to add: `ways-to-pay`, `payment-link`, `payable-to`, `opening-hours`, `cash`. `bank-transfer` and `cheque` already exist.

---

## 7. Decisions (principle → research)

1. **Recommend B, "Set up when sending".**
   - *Starts where they already are* (1) and *Nothing to set up* (2): the need appears when Rana sends a reminder and the customer asks "what's your account?". B puts the setup at that exact moment, prefilled from Business details. A asks her to visit settings first; C adds a page to navigation.
   - Customer exceptions come from real sends ("Keep for Al-Noor"), so nobody fills an exceptions list ahead (*no self-declaration forms*).
   - One pane serves Remind, the statement Send sheet, the customer page and Business details (*never duplicate components*).
   - Cost accepted: one extra decision on the first send only. The hundredth send has none.
   - Research: Morning's pay button appears from the document once a provider exists. Square chooses payment options per invoice.
2. **The bank consent is an in-place preview, not a warning sentence.**
   - *Says only what's needed* (8): the person sees exactly the five lines the customer will see, then Show. That is the consent.
   - The DESIGN destructive-confirm recipe in a butter tone (not danger), with Cancel focused. Shown once per business.
3. **Nothing greyed, nothing "coming soon" on the customer page.** Research steal 2 (Morning). The page shows only what is on, complete and sent.
4. **Copy per field, plus Copy all.** Research steal 1 (Stripe) and the Israeli bank-app field order. Copy all exists because some bank apps take one pasted block in the beneficiary note.
5. **The Pay link is the only filled button on the customer page.** *Fewest decisions* (3): a paying-now way leads. Phone and Office are secondary buttons and come last (research steal 3, Square).
6. **Maps by URL, no embedded map.** Research avoid 5: no third-party script on a page that holds bank details.
7. **No message spells out the ways.** The page carries them and the text says "View and pay". When the send has no ways, the text keeps "Statement" so the line never promises payment details the page lacks (*says only what's needed*).
8. **The 60-day hide is silent on both sides.** *Calm* (5): the customer is never told a rule, and the owner's next send renews it. Pending Basel (Q1).
9. **Offline: never queue a change that exposes details.** *Survives interruptions* (4) applies to sending, which works offline with the current ways. Turning bank details on waits for a connection, because it shares private data with customers.
10. **Every change saves itself with Undo; no Save button.** *Undo instead of "are you sure?"* (3). The bank consent is the one exception, because it is a privacy step and can't be undone.
11. **Accountants see, never change.** The account is masked ••5678 and there is no Remind. This follows the existing read-only drawer (`readOnly`, lock note).
12. **Personal profiles: not in v1.** See F5 and Q4.
13. **Reorder by drag; order is data.** The business order is the customer's order. *No settings for the sake of it*: there is no separate order per customer.
14. **Icons.** From the set: `bank`, `cheque`, `copy`, `link`, `external-link`, `statement`, `email`, `share`, `lock`, `pending`, `offline`, `bell`. Missing ones are placeholders for the moments-designer: `[D? icon: phone]`, `[D? icon: cash]`, `[D? icon: map-pin]` (pin.svg is a pushpin), `[D? icon: WhatsApp mark]`, and `[D? logo]` on the customer page header. `[D? scene: link-closed]` already exists.

---

## 8. Facts the UI needs (for the planner's server plan)

1. **Business ways:** an ordered list of `{kind: LINK|BANK|CHEQUE|CASH|PHONE|OFFICE, on}`, plus `paymentUrl`, `openingHours`, `chequePayee` and `bankConsentAt` (or by). Bank, phone and address are read from Business details and never copied.
2. **Customer override:** `customerId → kinds[] | null`.
3. **The statement link** stores `kinds[]` and `lastSentAt` at every share (Remind, Send, Copy). The public payload carries only the ways that are shown:
   - stored ∩ on ∩ complete;
   - minus BANK and LINK when `now - lastSentAt > 60 days`;
   - with the data already resolved: bank fields, the URL, the phone, the address plus a maps URL, hours, payee.
   No server field names reach the page.
4. **Reminder record (W1)** gains `kinds[]` for analytics. Event `statement_ways_shared` (count bucket, kinds). The public page sends no session replay. Copy/Pay/Call/Maps taps may count anonymously (pending: research has no analytics plan for the public page).

---

## 9. Open product questions for Basel

1. **The 60-day hide** for bank and payment link. Keep 60, change the number, or drop the rule?
2. **Payment link:** one free URL per business (any provider) in v1? Or Bit/PayBox as a phone-number row ("Bit to 05x…", research: later)?
3. **Pick A, B or C.** Recommendation: B.
4. **Personal profiles:** keep Ways to pay off for them (recommended for v1), or allow bank transfer and phone there?
5. **Old links:** links shared before this ships show no ways until they are sent again (recommended). Or should every live link pick up the business ways at once?
6. **Copy all:** keep it next to the per-field Copy, or per-field only?
