# MUT-579 Partner program: UX, IA and flows (ux-architect, final for build)

**Chosen: alternative A, a Partner tab inside Client books.** Basel picked it on 2026-12-02 (P-1). He also answered **D-1 = A**: customers a partner provisions himself (MUT-762) and pilot testers he brought (MUT-751) count as his referrals, and the operator report shows the source.

Wireframe: `mut-579-wireframes.html` (A only, refined, after the apple-design pass). Art: `claude-design-brief.md` (brief 1 only). Inputs: `plan.md`, `research.md`, Jira MUT-579/580..585/1019/1020, and memory (mut-579-partner-program, accountant-access-decisions, accountant-channel-epic-mut-762, minimal UI copy, no self-declaration forms, formal tone, Levantine months, marketing positioning).

## 1. Fixed rules this design obeys

| Rule | Where it bites |
|---|---|
| The partner area is on the portal only | The phone handles only the `/join` link → Create an account. There is no partner screen in Flutter. |
| No money for the partner | Counts only: no amounts, no earnings, no reward line. `₪` appears only in the operator report. |
| A client is named only with an active `AccountantGrant` to this partner | The named list = referred AND sharing books. Everyone else is one line, "9 others". |
| No perk for referred clients | `/join` and the phone say "Invited by your accountant", nothing else. |
| Terms before the link (MUT-585) | The terms card replaces the tab's content until he accepts. |
| Link + QR; no typed codes; no cookies | There is no code field anywhere. The code lives in memory and the request body (plan T3). |
| No totals on Home | The counts live only in the Partner tab. |
| Minimal copy | The empty state is an illustration plus one line. No explainers. |
| Arabic first, RTL designed | Arabic opens first. Numbers, URLs and emails are isolated LTR. Months are Levantine. |

## 2. Information architecture

### Objects and names

| Object | Arabic (MSA) | English | Hebrew (formal) | Seen by |
|---|---|---|---|---|
| The area (tab) | الشراكة | Partner | שותפות | Partner |
| Partner link | رابطك | Your link | הקישור שלך | Partner |
| QR code | رمز QR | QR code | קוד QR | Partner |
| Ready message | الرسالة | Message | הודעה | Partner |
| Partner terms | شروط الشراكة | Partner terms | תנאי השותפות | Partner; public `/partner-terms` |
| "Via your link" (desk badge) | عبر رابطك | Via your link | דרך הקישור שלך | Partner, on the Clients tab |
| Partner (an approved accountant) | الشريك | Partner | שותף | Operator |
| Partners report | الشركاء | Partners | שותפים | Operator |
| Referral | إحالة | Referral | הפניה | Operator only |
| Organic baseline | بدون شريك | No partner | ללא שותף | Operator |
| Source PARTNER_LINK | الرابط | Link | קישור | Operator |
| Source PROVISIONED | أنشأه المحاسب | Created by accountant | נוצר ע״י רואה החשבון | Operator |
| Source PILOT | التجربة المبكرة | Pilot | פיילוט | Operator |
| Source OPERATOR | يدوي | Manual | ידני | Operator |

The words "referral" and "commission" never appear in the accountant's UI (research §2: he doesn't want to look like a salesman).

### Where things live
- **Portal → Client books** (`/client-books`): a tab control **Clients · 12 | Partner** under the page title. Partner is `/client-books?view=partner`, so back/forward, deep links and refreshes keep the tab. The tab shows only for `partner_program` accounts; without the feature (or with the kill switch off) there is no tab and `?view=partner` falls back to Clients. The partner API answers 404 (MUT-583 AC1).
- **Clients tab:** a peach badge **Via your link** on rows of clients whose referral source is PARTNER_LINK. Rows from PROVISIONED and PILOT get no badge: he created or brought those himself, so the badge would be noise.
- **Operator → Partners** tab after Usage. A row opens a drawer with the partner's detail, a source split, referrals, New link (rotate), and Override.
- **Public:** `/join/<code>` (cookieless), `/partner-terms`. Universal link `/join/*` (plan T11).
- **Phone:** `app_link_listener.dart` handles `/join/<code>` → Create an account.

### Count statuses (partner side)
- Five chips: **Signed up** (all attributed, every source, including expired), **In trial**, **Paying now**, **Ever paid**, **Stopped**.
- The chips are a single-select filter on the named list. **Signed up** acts as "All" and is selected by default.
- Row badges: Signed up / In trial / Paying / Stopped.

## 3. Journey

**Accountant, first time.** The operator turns on `partner_program` → Client books shows a Partner tab → he opens it and sees the terms card → he reads and accepts → the card turns into his link → in the next client meeting he taps **QR code**, the QR grows from the button and the client scans it, or he copies the message into WhatsApp.

**Accountant, the hundredth time.** He opens Client books for VAT work. Clients who came through his link carry "Via your link". When he wants numbers, the Partner tab is one click away and remembers itself in the URL. Copying the link takes one click and confirms on the button itself.

**Referred client.**
- Phone with the app installed: the link opens the app on Create an account with "Invited by your accountant", the email field focused → 6-digit code → terms → "What will you track?" → Capture.
- No app, or a desktop: the `/join` page → email → "Check your email" → the setup link creates the account, attributed.

**Operator.** Partners → range → source chip → compare Paid % with **No partner** → open a flagged partner → read the anonymised referrals and the source split → New link (Undo for 5 s) or Override with a reason → Export CSV for the offline reward.

## 4. Flows and edges

### F1 Terms (MUT-585 + MUT-583)
1. Partner tab → card: "Partner terms", "Version 1 · December 2026", "Read the terms" (opens `/partner-terms` in a new tab), primary **I accept the terms**.
2. Accept → `POST /v1/partner/terms` → the card cross-fades into the link card. Then the empty state, or counts if provisioned/pilot referrals already exist (D-1).

Edges:
- **Save fails:** the button comes back, with a rose banner "Not saved. Try again."
- **New terms version:** the card shows "Updated terms · Version 2 · February 2027". Link and counts stay hidden until he accepts, but his link keeps working for clients.
- **Feature revoked:** the tab disappears, and his old links fall back to plain sign-up.

### F2 Share
- **Copy link** (primary): the button turns mint with "✓ Copied" for 1.6 s, and `aria-live` announces it. Tapping the URL field copies too. Event `partner_link_copied {method: copy}`.
- **QR code:** full screen, scaling from the button that opened it and back into it on close (Esc works). Inside the view: **Download QR** (PNG for print) and **Close**. `method: qr`.
- **Copy message** (desktop) / **Share** (375, `navigator.share` with the message). Desktop confirms on the button like Copy link. `method: copy|share`.
- The message language follows the portal language. There's no language switch, per minimal copy: an accountant who wants another language switches the portal language.

Edges:
- Clipboard blocked: the URL text is selected; the button shows "Press Ctrl+C" (Cmd on Mac).
- No `navigator.share`: falls back to Copy message.

### F3 Counts and named clients
- Data from `GET /v1/partner`.
- Rows sort by Paying, In trial, Signed up, Stopped, then newest. Each row has a chevron and opens the client's book.
- The footer "{n} others" shows only under **Signed up** (All).

Edges:
- The grant is revoked → the client moves into "others" on the next load.
- The client is purged → he leaves all the counts.
- Loading → skeleton rows after 400 ms.
- Error → rose banner + Retry.

### F4 `/join/<code>` (MUT-1019)
- **Valid:** the chip + Create your account (the existing `EmailLinkForm`), with the email field focused (`type=email`, `autocomplete=email`).
- **Invalid, rotated, revoked or kill switch:** the same page without the chip, no error.

Edges:
- Signed in → Home, nothing attributed.
- Existing account → the normal sign-in email, nothing attributed.
- `OPEN_SIGNUP` off → `SignupClosed`.
- WhatsApp or Instagram webview → works (no storage).
- The partner opens his own link → VOID on the server.

### F5 Phone (MUT-584)
- The universal link opens **Create an account**:
  - **✕** returns to the normal sign-in and drops the code.
  - A **Sign in** text button sits at the app bar's end.
  - The chip, the title, the email field already focused with the email keyboard, and **Send code**.
- Next: the code screen (existing `signInCode*`) → account created with `partnerCode` → terms → choice → Capture.

Edges:
- Signed in → the app opens where it was, code dropped.
- Existing account → signs in, nothing attributed.
- App killed mid-flow → code lost (memory only); reopening the link restarts.
- Offline → the existing error.
- The email and the code boxes are LTR inside RTL.

### F6 Operator Partners (MUT-1020)
- Range seg (This month / 3 months / 12 months / Custom), shown as "Sep – Nov 2026" (Levantine in Arabic), and **Export CSV**.
- Source chips: All / Link / Created by accountant / Pilot / Manual.
- Table:
  - The Partner column stays put while scrolling sideways.
  - Columns sit in two groups. **Funnel:** Signed up, Paid %, Trial, Paid, 2nd payment, Kept 60 days, Stopped, Refunded. **Revenue:** Net revenue, Earned. Then Flags.
  - Rows: the partners, then **Total**, then **No partner**.
- Drawer:
  - Flags; approved date; terms accepted; current link since.
  - **New link** → a toast "New link created" with **Undo** (5 s).
  - Source split badges.
  - Referrals: id, source, status, joined, first payment, and **Override**, which opens an inline reason field + Save (audited).
  - It closes the way it came.

Edges:
- Empty range → "No referrals in this period".
- Several currencies → one line per currency.
- Flags never change status.

## 5. Final state inventory

| Screen | States |
|---|---|
| Client books, Partner tab (desktop, 375) | hidden (no feature/kill switch) · loading (skeleton) · error + retry · terms (first) · terms (updated) · accept saving · accept failed · empty · counts, no one named · counts + named · chip filter (single) · "others" footer (All only) · Copy confirmed on button · Copy message confirmed · clipboard blocked · QR full screen (with Download QR) · share sheet (375) / share fallback |
| Client books, Clients tab | as today + "Via your link" badge (PARTNER_LINK only) |
| `/join` web (375, desktop) | checking session · valid (chip) · invalid/rotated/revoked (no chip) · signed in → Home · signup closed · sent · send errors (existing) |
| Phone Create an account | from link (focused, keyboard) · closed via ✕ → sign-in · code · wrong/expired/too many (existing) · terms · choice · signed in already (no-op) · offline |
| Operator Partners | loading · table · source filter · range · drawer · rotate + Undo toast · override reason inline · empty range · CSV exporting |

## 6. Final copy deck (ar / en / he)

The register is formal throughout. The share message gets a fresh native-Arabic pass and a translator check before build (memory: marketing Arabic is authored fresh, never translated).

| Key | Arabic | English | Hebrew |
|---|---|---|---|
| clientBooks.tabs.clients | العملاء | Clients | לקוחות |
| clientBooks.tabs.partner | الشراكة | Partner | שותפות |
| partner.yourLink | رابطك | Your link | הקישור שלך |
| partner.copy | نسخ الرابط | Copy link | העתקת קישור |
| partner.copied | نُسخ | Copied | הועתק |
| partner.copyManual | اضغط Ctrl+C | Press Ctrl+C | הקישו Ctrl+C |
| partner.qr | رمز QR | QR code | קוד QR |
| partner.downloadQr | تنزيل الرمز | Download QR | הורדת הקוד |
| partner.copyMessage | نسخ الرسالة | Copy message | העתקת הודעה |
| partner.share | مشاركة | Share | שיתוף |
| partner.close | إغلاق | Close | סגירה |
| partner.counts.signedUp | سجّلوا | Signed up | נרשמו |
| partner.counts.trial | في التجربة | In trial | בתקופת ניסיון |
| partner.counts.paying | يدفعون الآن | Paying now | משלמים כעת |
| partner.counts.everPaid | سبق أن دفعوا | Ever paid | שילמו בעבר |
| partner.counts.stopped | توقّفوا | Stopped | הפסיקו |
| partner.status.* | مسجَّل · في التجربة · يدفع · توقّف | Signed up · In trial · Paying · Stopped | נרשם · בתקופת ניסיון · משלם · הפסיק |
| partner.cols | العميل · الحالة · انضم في | Client · Status · Joined | לקוח · סטטוס · הצטרף |
| partner.others | {n} آخرون (ICU plural) | {n} others | {n} נוספים |
| partner.empty | لم ينضم أحد عبر رابطك بعد | No one has joined through your link yet | עדיין לא הצטרפו דרך הקישור שלך |
| partner.terms.title | شروط الشراكة | Partner terms | תנאי השותפות |
| partner.terms.updated | شروط محدَّثة | Updated terms | תנאים מעודכנים |
| partner.terms.version | الإصدار {v} · {month} | Version {v} · {month} | גרסה {v} · {month} |
| partner.terms.read | قراءة الشروط | Read the terms | קריאת התנאים |
| partner.terms.accept | أوافق على الشروط | I accept the terms | אני מאשר/ת את התנאים |
| partner.error.notSaved | لم يُحفظ. حاول مجددًا. | Not saved. Try again. | לא נשמר. נסו שוב. |
| partner.retry | إعادة المحاولة | Retry | ניסיון חוזר |
| desk.viaLink | عبر رابطك | Via your link | דרך הקישור שלך |
| join.invited | بدعوة من محاسبك | Invited by your accountant | בהזמנת רואה החשבון שלך |
| join.* (existing `hosted.signup.*`) | أنشئ حسابك · أدخل بريدك الإلكتروني. · متابعة · اقرأ الشروط | Create your account · Enter your email. · Continue · Read the terms | יצירת חשבון · הזינו את כתובת הדוא״ל. · המשך · קריאת התנאים |
| phone.createAccount | أنشئ حسابًا | Create an account | יצירת חשבון |
| phone.sendCode | أرسل الرمز | Send code | שליחת קוד |
| phone.signIn | تسجيل الدخول | Sign in | כניסה |
| share.message | أنصحك باستخدام متابعة لتسجيل مصروفات عملك وإيراداته.⏎للتسجيل: {link} | I recommend MTB3A for recording your business expenses and income.⏎Sign up here: {link} | אני ממליץ על MTB3A לתיעוד ההוצאות וההכנסות של העסק.⏎להרשמה: {link} |
| operator.tab | الشركاء | Partners | שותפים |
| operator.range | هذا الشهر · 3 أشهر · 12 شهرًا · مخصص | This month · 3 months · 12 months · Custom | החודש · 3 חודשים · 12 חודשים · מותאם |
| operator.sources | كل المصادر · الرابط · أنشأه المحاسب · التجربة المبكرة · يدوي | All sources · Link · Created by accountant · Pilot · Manual | כל המקורות · קישור · נוצר ע״י רואה החשבון · פיילוט · ידני |
| operator.groups | المسار · الإيراد | Funnel · Revenue | משפך · הכנסות |
| operator.cols | الشريك · سجّلوا · نسبة الدفع · تجربة · دفعوا · دفعة ثانية · بقوا 60 يومًا · توقّفوا · مسترد · صافي الإيراد · مستحق · تنبيهات | Partner · Signed up · Paid % · Trial · Paid · 2nd payment · Kept 60 days · Stopped · Refunded · Net revenue · Earned · Flags | שותף · נרשמו · % משלמים · ניסיון · שילמו · תשלום שני · נשארו 60 יום · הפסיקו · הוחזר · הכנסה נטו · זכאי · התראות |
| operator.total / organic | المجموع · بدون شريك | Total · No partner | סה״כ · ללא שותף |
| operator.flags | البطاقة نفسها · عضو مشترك · أكثر من 10 في شهر · الشريك هو الدافع | Same card · Shared member · >10 in a month · Partner pays | אותו כרטיס · חבר משותף · מעל 10 בחודש · השותף משלם |
| operator.detail | معتمد منذ · وافق على الشروط · الرابط الحالي منذ · رابط جديد · أُنشئ رابط جديد · تراجع · الإحالات · المصدر · أول دفعة · تعديل · السبب · حفظ | Approved · Accepted terms · Current link since · New link · New link created · Undo · Referrals · Source · First payment · Override · Reason · Save | אושר · אישר תנאים · הקישור הנוכחי מאז · קישור חדש · נוצר קישור חדש · ביטול · הפניות · מקור · תשלום ראשון · עקיפה · סיבה · שמירה |
| operator.csv / empty | تصدير CSV · لا إحالات في هذه الفترة | Export CSV · No referrals in this period | ייצוא CSV · אין הפניות בתקופה זו |

The Hebrew portal strings ship under MUT-686. Build the ar/en keys now; he goes to the translator.

## 7. Decisions (principle + source)

| # | Decision | Principle | Source |
|---|---|---|---|
| U1 | A: Partner as a tab of Client books | Starts where they already are; fewest decisions | Basel's pick; iCount CPA tab; Gusto |
| U2 | Tab state in the URL (`?view=partner`) | Survives interruptions; wayfinding | apple-design §16 |
| U3 | Terms card replaces the content; one button | Fewest decisions | MUT-585; Morning |
| U4 | Copy confirms on the pressed button | Causality, harmony (apple-design §13) | — |
| U5 | QR scales from and back to its button; Download QR inside | Spatial consistency (§7); progressive disclosure (§16 Simplicity) | Research §2 (meeting, desk card); B's download |
| U6 | Single-select chips, Signed up = All | Simplicity; familiarity (desk chips are single-select) | Desk v2 chips |
| U7 | Chevron on named rows | Wayfinding; grouping & mapping | — |
| U8 | "Via your link" only for PARTNER_LINK rows | Says only what's needed (data, not an explainer) | C's badge; D-1 |
| U9 | Invalid code → plain sign-up, no error | Calm | Plan T4 |
| U10 | Never the accountant's name on `/join` | Responsibility (privacy) | Research §3; plan `{valid}` |
| U11 | No typed code | Nothing to set up; fixed rule | **Overrides research "steal 1" (iCount)** |
| U12 | No reward line, only a "Partner terms" link | Minimal copy memory | **Overrides MUT-583 "a line says rewards are arranged…"** |
| U13 | Empty state = art + one line | Minimal copy memory | **Overrides MUT-583 "explains the program"** |
| U14 | Message language = portal language (B's switch not folded in) | Simplicity; minimal copy | — |
| U15 | "New link" with Undo, not a confirm dialog | Agency (forgiveness, §16) | — |
| U16 | Inline override reason | Fewest steps; audit needs a reason | Plan MUT-580 |
| U17 | Sticky partner column + column groups | Wayfinding; hierarchy (Simplicity) | — |
| U18 | Phone: field focused, email keyboard, ✕ out | Response; wayfinding ("how do I get out") | apple-design §1, §16 |
| U19 | No "how did you hear about us" field | No self-declaration forms (memory) | — |
| U20 | D-1 = A: PROVISIONED and PILOT count; sources shown to the operator only | Basel's answer | Plan T1 `source` enum |
| U21 | No partner notification email in release 1 | Calm; scope | Research "steal 5" deferred, follow-up candidate |

## 8. Changes from what Basel saw (A as published)

1. **Download QR** (from B) added, inside the full-screen QR view; the link bar keeps three actions.
2. **Via your link** badge (from C) added on Clients-tab rows, PARTNER_LINK source only.
3. Copy confirmation moved from a floating toast to the pressed button ("✓ Copied").
4. Count chips are now single-select, with Signed up = All selected by default (was: toggle filters, nothing selected).
5. Named-client rows got a chevron (they open the client's book).
6. New state: Updated terms (version 2).
7. The Partner tab is reflected in the URL (`?view=partner`).
8. Tapping the link field copies it.
9. Phone Create an account: ✕ close, a Sign in text button, the email field focused with the keyboard up.
10. Phone code screen button renamed to the existing "Sign in" string (was "Continue").
11. `/join`: the email field is focused with `type=email` / `autocomplete=email`.
12. Operator: Paid % moved next to Signed up; columns grouped (Funnel / Revenue); the Partner column sticky; the drawer shows the source split (D-1); New link gives an Undo toast; Override opens an inline reason field; the drawer exits the way it came.
13. Press feedback on chips, tabs and nav; the tab control's targets raised to 44 px.

None of these changes the layout he picked.

## 9. apple-design pass (findings, all fixed in the wireframe)

| # | Finding | Principle | Fix |
|---|---|---|---|
| 1 | Chips, tabs and nav gave no feedback on press | Response (§1) | `:active` scale 0.97 + background, 100 ms |
| 2 | The QR view appeared from nowhere and vanished | Spatial consistency (§7) | `transform-origin` = the QR button; closes back into it |
| 3 | The operator drawer entered from the side but disappeared on close | Spatial consistency (§7) | Exit mirrors entry (slide out to the inline end) |
| 4 | The copy confirmation floated far from the button that caused it | Causality (§13) | The confirmation is on the button itself, plus `aria-live` |
| 5 | Five toggle filters with overlapping sets (Signed up ⊇ all) | Simplicity (§16) | Single select, Signed up = All by default |
| 6 | Named rows open the book, but nothing said so | Wayfinding; grouping & mapping (§16) | A chevron cell |
| 7 | The tab state was lost on refresh or back | Wayfinding (§16) | `?view=partner` |
| 8 | Phone Create an account had no way out | Wayfinding ("how do I get out") | ✕ → normal sign-in |
| 9 | The phone email field needed an extra tap | Response (§1); Flexibility | Focused on arrival, email keyboard, autofill |
| 10 | Rotating a link was a one-way action with no forgiveness | Agency (§16) | Undo toast, 5 s |
| 11 | The tab control was 38 px tall | Flexibility (targets) | 44 px |
| 12 | A wide operator table lost its row labels when scrolled | Simplicity (hierarchy); wayfinding | Sticky first column, column groups |
| 13 | Dark mode: a dark QR on a dark surface fails to scan | Craft (§16) | The QR keeps a white plate in both themes (kept) |
| 14 | Motion on reduce-motion setups | Reduced motion (§14) | Cross-fades instead of scale/slide |
| 15 | The link card re-animated on every update | Craft; calm | Cross-fade only when it first appears after accepting |

## 10. Notes for the planner (technical, from the refinement)

- **Undo on New link:** the server must keep the old digest valid until the undo window closes (5 s), or restore it on undo. Simplest: rotate on the server only when the toast expires, or offer `POST …/rotate/undo` within 10 s.
- **"Via your link"** needs the referral source on `/v1/clients` desk rows. `GET /v1/partner` already has it; a boolean `viaPartnerLink` on the desk row is enough.
- **D-1, PROVISIONED customers:** they count from account creation (plan T1), including before the customer claims. The desk already shows them, so the Partner counts include them too. No UI difference.
- `partner_link_copied.method` gains `download` for Download QR (MUT-582 events contract).
