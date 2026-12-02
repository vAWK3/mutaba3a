# MUT-579 Partner program: UX, IA and flows (ux-architect, 2026-12-02)

Inputs: `plan.md`, `research.md` (this folder), Jira MUT-579/580..585/1019/1020, memory (mut-579-partner-program, accountant-access-decisions, accountant-channel-epic-mut-762, minimal copy, no self-declaration forms, formal tone, Levantine months, marketing positioning). Wireframes: `mut-579-wireframes.html` (three alternatives, A recommended). Art: `claude-design-brief.md`.

Status: **waiting on Basel's pick (P-1)**. Everything below holds for all three alternatives unless a section says "A/B/C".

## 1. Fixed rules this design obeys

| Rule | Where it bites |
|---|---|
| Partner area is portal only | The phone gets only the `/join` link → Create an account. No partner screen in Flutter. |
| No money for the partner | Counts only. No amounts, earnings, "you will earn", reward line. `₪` appears only in the operator report. |
| A client is named only with an active `AccountantGrant` to this partner | Named list = referred AND sharing books; the rest is one line "9 others". |
| No perk for referred clients | `/join` says "Invited by your accountant" and nothing else. No discount, no longer trial, no promise. |
| Terms before the link (MUT-585) | The partner sees the terms card first; the link, QR and counts appear only after "I accept the terms". |
| Link + QR, no typed codes, no cookies | No code field anywhere. The code travels in memory and the request body (plan T3). |
| No totals on home | Nothing on Home. Counts live only in the partner area. |
| Minimal copy | No explainer sentences; the empty state is an illustration and one line. |
| Arabic first, RTL designed | Wireframes open in Arabic RTL; numbers and the URL are isolated LTR; Levantine months. |

## 2. Information architecture

### Objects and names

| Object | Arabic (MSA) | English | Hebrew (formal) | Who sees it |
|---|---|---|---|---|
| The program / area | الشراكة | Partner | שותפות | Partner (portal), operator |
| Partner (an approved accountant) | الشريك | Partner | שותף | Operator; the accountant never sees himself called that |
| Partner link | رابطك | Your link | הקישור שלך | Partner |
| QR code | رمز QR | QR code | קוד QR | Partner |
| Ready message | الرسالة | Message | הודעה | Partner |
| Referred client | (no noun; counted and named in the list) | — | — | Partner |
| Partner terms | شروط الشراكة | Partner terms | תנאי השותפות | Partner, public page `/partner-terms` |
| Partners report | الشركاء (تبويب المشغّل) | Partners (operator tab) | שותפים | Operator |
| Organic baseline | بدون شريك | No partner | ללא שותף | Operator |
| Referral (operator row) | إحالة | Referral | הפניה | Operator only |

"Referral/إحالة" is an operator word. The accountant's UI never says "referral" or "commission": research §2 says he does not want to look like a salesman.

### Count statuses (partner side)

Five counts from MUT-583: Signed up (all attributed, including expired), In trial, Paying now, Ever paid, Stopped. "Stopped" replaces "Churned" in the UI (a word people use). Per-client badge uses four states: Signed up, In trial, Paying, Stopped.

### Where it lives (per alternative)

| | Portal desktop | Portal 375 | Entry points |
|---|---|---|---|
| **A** | Client books → second tab **Partner** beside **Clients** | Same tabs at the top of Client books | Client books (nav) |
| **B** | **You → Partner**, its own page | Same page, share card first | You menu; nothing on the desk |
| **C** | Client books header button **Your link** → side panel; **Add customer** drawer gains a **Send your link** mode; empty desk offers "Or send your link"; referred rows carry a **Via your link** badge | Same; panel is a bottom sheet | Desk header, Add customer, empty desk |

All: an account without `partner_program` (or with the `PARTNER_PROGRAM` kill switch off) sees none of it and the URL answers 404 (MUT-583 AC1).

Operator: new tab **Partners** in `OperatorLayout` after Usage. Per-partner detail opens as a drawer (A, B) or a fixed side pane (C). Rotate link and referral override live there (plan MUT-580).

Public: `/join/<code>` (portal, cookieless) and `/partner-terms`. Universal link `/join/*` opens the phone app when installed (plan T11).

## 3. Journey

**Accountant (partner), first time.** Basel/operator turns on `partner_program` after the conversation → the accountant opens Client books as usual (A, C) or You (B) → sees "Partner terms · Version 1" → reads → accepts → sees the empty state with his link → in his next client meeting shows the QR full screen, or pastes the message into WhatsApp → later checks the counts.

**Accountant, the hundredth time.** He opens the desk for VAT work. In A the Partner tab is one click; in C the badge "Via your link" appears on rows of clients who came through him and share books, and the link is always in Add customer; in B he has to remember the page. He copies the link from wherever he is, in under 5 seconds (research §2).

**Referred client.** Gets the link on WhatsApp, in an email footer, or scans a QR in the office →
- has the app installed (phone): universal link opens the app's Create an account with "Invited by your accountant" → email → 6-digit code → terms → "What will you track?" → Capture. The code is sent on the account-creating call.
- no app, phone browser: `/join` web page → email → "Check your email" → setup link (carries `partnerLinkId`, plan T3) → account created and attributed → later installs the app and signs in (already attributed).
- desktop browser: same web flow.

**Operator (Basel).** Opens Operator → Partners → picks a range (default 3 months) → compares each partner's Paid % with the organic baseline → opens a flagged partner → reads anonymised referrals → rotates a link or overrides a referral with a reason (audited) → exports CSV to set the cash reward offline.

## 4. Flows and edges

### F1 Partner area, first visit (MUT-583 + MUT-585)
1. Opens the area → terms card: title, version line (data), "Read the terms" link (opens `/partner-terms` in a new tab), primary "I accept the terms".
2. Accept → `POST /v1/partner/terms` → card replaced by the link + empty state (or counts if referrals already exist via provisioning/pilot, D-1).

Edges: accept fails (network) → the button returns, a rose banner "Not saved. Try again." (portal standard error), nothing else changes. Terms version changes → the same card again with "Updated terms" as the title; the link and counts are hidden until accepted again (the link itself keeps working for clients; only the partner's view is gated). Operator revokes `partner_program` → area disappears (404); links he already shared fall back to plain sign-up (code ignored) because the server treats a revoked partner's code as invalid.

### F2 Share the link
- **Copy link** → clipboard → quiet toast "Link copied" (2 s, `aria-live`). Event `partner_link_copied {method: copy}`.
- **QR code** → full-screen QR with the URL under it and Close (Esc). For the meeting, the phone or laptop is turned to the client. `method: qr`.
- **Copy message** (desktop) / **Share** (375, `navigator.share` with the message) → the ready message in the chosen language. B shows the message and a language switch (ar/en/he); A and C default the message to the portal language (switch kept for B only, to keep A/C minimal). `method: share|copy`.
- **Download QR** (B only) → PNG for print.

Edges: clipboard blocked → select-all on the URL field and toast "Press Ctrl+C" (Cmd on Mac). `navigator.share` missing → falls back to Copy message.

### F3 Counts and named clients
- Counts from `GET /v1/partner`. A: chips that filter the named list. B: five tiles. C: one inline line in the panel.
- Named list: client (profile name the client chose), status badge, month joined (Levantine). Row opens the client's book (A, C) since he already has access. Sorted: Paying, In trial, Signed up, Stopped; then newest.
- Footer "9 others" = attributed clients without an active grant. No reason given (minimal copy); the partner terms page says why.

Edges: a named client revokes the grant → moves into "others" on next load. A client is purged (MUT-333) → disappears from all counts. Loading → skeleton rows, no spinner for under 400 ms (`MMotion.loaderDelay`). Error → rose banner + Retry.

### F4 `/join/<code>` (MUT-1019)
1. Page loads → `GET /v1/join/{code}` → `{valid}`.
2. Valid → chip "Invited by your accountant" + Create your account (same `EmailLinkForm` as `/signup`, same checks). Invalid/rotated/revoked/kill switch → **the same page without the chip**. No error page: the client did nothing wrong.
3. Continue → "Check your email" (existing copy) → `/setup` link carries the code server-side.

Edges:
- Already signed in → redirect to Home; nothing attributed, nothing shown.
- Existing account enters its email → the server sends the normal sign-in email; no attribution (plan: existing user → nothing).
- `OPEN_SIGNUP` off → the existing "Accounts are by request" state (`SignupClosed`), code dropped.
- In-app browsers (WhatsApp, Instagram) → works, nothing relies on cookies or storage (research "avoid": Xero's cookies-required).
- Partner signs up through his own link → server VOIDs it (self); UI is the normal sign-up.
- Phone browser, app installed → iOS/Android open the app first (universal link), so the web page is the no-app case.
- **C only**: store badges on the phone-width page. Installing from the store loses the code (no deferred deep link, no fingerprinting by design). The person must reopen the link after install, or sign up on the web. This is C's biggest cost.

### F5 Phone: link → Create an account (MUT-584)
1. Universal link `/join/<code>` → `app_link_listener.dart` → signed out: open the sign-in screen in **create** mode with the code in memory.
2. A: one screen: chip, "Create an account", email, Send code. B: a welcome screen first (hero art, chip, Create an account / I have an account). C: straight to the email field, keyboard up, chip in place of the lead.
3. 6-digit code screen (existing `signInCode*` strings) → account created on that call with `partnerCode`.
4. Terms (existing step) → "What will you track?" (MUT-789 choice) → Capture.

Edges: signed in already → app opens on its last screen, nothing else, the code dropped. Existing account → the same code screen signs him in; no attribution, no message. App killed mid-flow → the code is gone (memory only, by design); reopening the link restarts. Offline → existing sign-in offline error. Arabic: the email field and code boxes are LTR inside an RTL screen.

### F6 Operator Partners report (MUT-1020)
1. Tab Partners → range (This month / 3 months / 12 months / Custom; label "Sep – Nov 2026" with Levantine months in Arabic) → source chips (All / Link / Created by accountant / Pilot / Manual: D-1) → table.
2. Columns: Partner · Signed up · Trial · Paid · 2nd payment · Kept 60 days · Stopped · Refunded · Net revenue (₪, net of VAT, per currency) · Earned (≥2 payments and kept 60 days, plan MUT-581) · Paid % · Flags. Rows: partners, **Total**, **No partner** (organic baseline, same range).
3. Row → detail: approved date, terms accepted date, current link since, New link (rotate, confirms by undo-able toast rather than a dialog), anonymised referrals (id, source, status, joined, first payment, Override with a reason, audited).
4. Export CSV (audited; anonymised id, no names or emails).

A: table + drawer. B: funnel strip (referred vs organic per stage) above the table. C: master-detail with a "Flagged" chip.
Edges: empty range → "No referrals in this period". Several currencies → one revenue line per currency in the cell. A flagged row never changes status (flags are shown, not enforced).

## 5. State inventory

| Screen | States |
|---|---|
| Partner area (A/B/C) | hidden (no feature / kill switch, 404) · loading · error · terms (first) · terms (updated) · empty (accepted, 0) · with counts, 0 named · with counts + named · filter on (A) · QR full screen · copied toast · share fallback |
| C extras | desk empty + "Or send your link" · Add customer: Create their account / Send your link · Via your link badge on row · panel/sheet open |
| `/join` web (375 + desktop) | loading (`CheckingSession`) · valid (chip) · invalid/rotated (no chip) · signed in (redirect Home) · signup closed · sent · send error (existing `EmailLinkForm` errors) · C: store badges |
| Phone sign-up | from link (A/B/C) · code · wrong code / expired / too many (existing) · terms · choice · signed in (no-op) · offline |
| Operator Partners | loading · table · drawer/pane · flagged filter · source filter · empty range · CSV exporting · rotate done (toast with Undo) · override form (reason required) |

## 6. Copy deck (ar / en / he)

Formal register throughout: MSA, formal Hebrew. Arabic authored, not translated; the share message should get a fresh native-Arabic pass before build (memory: marketing Arabic rule), together with Basel's translator.

| Key | Arabic | English | Hebrew |
|---|---|---|---|
| partner.title | الشراكة | Partner | שותפות |
| partner.yourLink | رابطك | Your link | הקישור שלך |
| partner.copy | نسخ الرابط | Copy link | העתקת קישור |
| partner.copied | نُسخ الرابط | Link copied | הקישור הועתק |
| partner.qr | رمز QR | QR code | קוד QR |
| partner.copyMessage | نسخ الرسالة | Copy message | העתקת הודעה |
| partner.messageCopied | نُسخت الرسالة | Message copied | ההודעה הועתקה |
| partner.share | مشاركة | Share | שיתוף |
| partner.downloadQr (B) | تنزيل الرمز | Download QR | הורדת הקוד |
| partner.messageLanguage (B) | لغة الرسالة | Message language | שפת ההודעה |
| partner.close | إغلاق | Close | סגירה |
| partner.counts.signedUp | سجّلوا | Signed up | נרשמו |
| partner.counts.trial | في التجربة | In trial | בתקופת ניסיון |
| partner.counts.paying | يدفعون الآن | Paying now | משלמים כעת |
| partner.counts.everPaid | سبق أن دفعوا | Ever paid | שילמו בעבר |
| partner.counts.stopped | توقّفوا | Stopped | הפסיקו |
| partner.status.signedUp / trial / paying / stopped | مسجَّل / في التجربة / يدفع / توقّف | Signed up / In trial / Paying / Stopped | נרשם / בתקופת ניסיון / משלם / הפסיק |
| partner.cols.client / status / joined | العميل / الحالة / انضم في | Client / Status / Joined | לקוח / סטטוס / הצטרף |
| partner.others | {n} آخرون (plural rules) | {n} others | {n} נוספים |
| partner.empty | لم ينضم أحد عبر رابطك بعد | No one has joined through your link yet | עדיין לא הצטרפו דרך הקישור שלך |
| partner.terms.title | شروط الشراكة | Partner terms | תנאי השותפות |
| partner.terms.updated | شروط محدَّثة | Updated terms | תנאים מעודכנים |
| partner.terms.version | الإصدار {v} · {month} | Version {v} · {month} | גרסה {v} · {month} |
| partner.terms.read | قراءة الشروط | Read the terms | קריאת התנאים |
| partner.terms.accept | أوافق على الشروط | I accept the terms | אני מאשר/ת את התנאים |
| partner.terms.link (footer) | شروط الشراكة | Partner terms | תנאי השותפות |
| partner.error.notSaved | لم يُحفظ. حاول مجددًا. | Not saved. Try again. | לא נשמר. נסו שוב. |
| desk.sendLink (C) | أرسل رابطك | Send your link | שליחת הקישור שלך |
| desk.createAccount (C) | أنشئ حسابه | Create their account | יצירת חשבון עבורו |
| desk.orSendLink (C) | أو أرسل رابطك | Or send your link | או שליחת הקישור שלך |
| desk.viaLink (C) | عبر رابطك | Via your link | דרך הקישור שלך |
| join.invited | بدعوة من محاسبك | Invited by your accountant | בהזמנת רואה החשבון שלך |
| join.title / lead / submit | (existing `hosted.signup.*`) أنشئ حسابك / أدخل بريدك الإلكتروني. / متابعة | Create your account / Enter your email. / Continue | יצירת חשבון / הזינו את כתובת הדוא"ל. / המשך |
| join.orWeb (C) | أو على الويب | or on the web | או באתר |
| join.scan (C desktop) | افتحه على هاتفك | Open on your phone | פתיחה בטלפון |
| phone.createAccount | أنشئ حسابًا | Create an account | יצירת חשבון |
| phone.sendCode | أرسل الرمز | Send code | שליחת קוד |
| phone.haveAccount (B) | لديّ حساب | I have an account | יש לי חשבון |
| share.message | أنصحك باستخدام متابعة لتسجيل مصروفات عملك وإيراداته.⏎للتسجيل: {link} | I recommend MTB3A for recording your business expenses and income.⏎Sign up here: {link} | אני ממליץ על MTB3A לתיעוד ההוצאות וההכנסות של העסק.⏎להרשמה: {link} |
| operator.tab | الشركاء | Partners | שותפים |
| operator.range | هذا الشهر / 3 أشهر / 12 شهرًا / مخصص | This month / 3 months / 12 months / Custom | החודש / 3 חודשים / 12 חודשים / מותאם |
| operator.sources | كل المصادر / الرابط / أنشأه المحاسب / التجربة المبكرة / يدوي | All sources / Link / Created by accountant / Pilot / Manual | כל המקורות / קישור / נוצר ע"י רו"ח / פיילוט / ידני |
| operator.cols | الشريك / سجّلوا / تجربة / دفعوا / دفعة ثانية / بقوا 60 يومًا / توقّفوا / مسترد / صافي الإيراد / مستحق / نسبة الدفع / تنبيهات | Partner / Signed up / Trial / Paid / 2nd payment / Kept 60 days / Stopped / Refunded / Net revenue / Earned / Paid % / Flags | שותף / נרשמו / ניסיון / שילמו / תשלום שני / נשארו 60 יום / הפסיקו / הוחזר / הכנסה נטו / זכאי / % משלמים / התראות |
| operator.total / organic | المجموع / بدون شريك | Total / No partner | סה"כ / ללא שותף |
| operator.flags | البطاقة نفسها / عضو مشترك / أكثر من 10 في شهر / الشريك هو الدافع | Same card / Shared member / >10 in a month / Partner pays | אותו כרטיס / חבר משותף / מעל 10 בחודש / השותף משלם |
| operator.detail | معتمد منذ / وافق على الشروط / الرابط الحالي منذ / رابط جديد / الإحالات / تعديل / السبب | Approved / Accepted terms / Current link since / New link / Referrals / Override / Reason | אושר / אישר תנאים / הקישור הנוכחי מאז / קישור חדש / הפניות / עקיפה / סיבה |
| operator.csv / empty | تصدير CSV / لا إحالات في هذه الفترة | Export CSV / No referrals in this period | ייצוא CSV / אין הפניות בתקופה זו |

Hebrew portal strings ship under MUT-686; until then the ar/en keys are built and he is in the deck for the translator.

## 7. Decisions (principle + research behind each)

| # | Decision | Principle | Research / memory |
|---|---|---|---|
| U1 | **Recommend A** (Partner tab in Client books) | 1 Starts where they already are; 3 Fewest decisions | iCount puts the CPA tab beside the clients; Gusto shows referral status inside the dashboard the partner already uses. The desk is where the accountant lives daily (MUT-762/783). |
| U2 | Terms card replaces the content until accepted; no checkbox, one button | 3 Fewest decisions; 8 Says only what's needed | MUT-585; Morning puts the terms on the page itself |
| U3 | Full-screen QR mode | 1 Starts where they are (the meeting); 9 Accessible (big target) | Research §2: QR on a desk card, in the meeting |
| U4 | "Copy link" is the primary action, QR and message secondary | 3 One obvious next step | Research §2: paste in 5 seconds into WhatsApp |
| U5 | Invalid/rotated code → plain sign-up, no error | 5 Calm | Plan T4; the client did nothing wrong |
| U6 | "Invited by your accountant", never his name | Privacy; fixed rule (no perk, no promise) | Research §3 note: the name needs his consent; plan returns `{valid}` only |
| U7 | No typed code anywhere | 2 Nothing to set up; fixed rule | **Overrides research "steal 1"** (iCount typed code) |
| U8 | No cookies, the code in memory/body | Fixed rule | Research "avoid": Xero's cookies-required breaks WhatsApp webviews |
| U9 | Named only with an active grant; others as one count | Privacy | Gusto names only admin-added clients; research "avoid" default names |
| U10 | No reward/earnings line on the partner page, only a "Partner terms" link | 8 Says only what's needed | **Overrides MUT-583's "a line says rewards are arranged with the MTB3A team"** (memory: minimal UI copy, no "how we operate" lines) |
| U11 | Empty state = illustration + one line, no program explanation | 8 Minimal copy | **Overrides MUT-583's "empty state that explains the program"** (same memory rule) |
| U12 | "Stopped" not "Churned"; "Partner"/"Your link", never "referral/commission" in the accountant's UI | 7 Arabic first, labels people use; 5 Calm | Research §2: he doesn't want to look like a salesman; research §3 avoid "أرباح" |
| U13 | Operator: organic baseline row in the same table | Data first (release 1 exists to produce it) | Research §5; plan T6 |
| U14 | Flags as badges, never blocking | 5 Calm; memory decision "flag, don't block" | mut-579-partner-program |
| U15 | Rotate link via toast with Undo, not a confirm dialog | 3 Undo instead of "are you sure?" | — |
| U16 | Phone: no partner screen, only the link → Create an account | Fixed rule (portal only) | mut-579-partner-program |
| U17 | No sign-up email to the partner in release 1 | 5 Calm; scope | Research "steal 5" (Morning notifies) **deferred**: not in the epic's tickets; candidate follow-up |
| U18 | No survey, no "how did you hear about us" field on sign-up | Memory: no self-declaration forms | Attribution comes only from the link |

## 8. Why A over B and C (two lines)

A puts the link and counts in the desk the accountant opens every day, with zero new navigation and the named clients one click from their books. B is best for the meeting but becomes a forgotten page; C is most proactive but blends "create their account" with "refer", feels salesy, and its app-first `/join` loses attribution through the store.

Worth borrowing into A after the pick (Basel's call): B's QR download for print and C's "Via your link" badge on desk rows.

## 9. Open for Basel (already in the planner's inbox)
- **P-1** pick A/B/C.
- **D-1** count provisioned customers and pilot testers (source chips on the operator page depend on it).

## 10. After the pick
Refine only the chosen alternative, run the `/apple-design` pass (each finding names its principle), list what changed from what Basel saw, then the planner adjusts MUT-583/1019/1020/584 plans. Claude Design: brief 1 is needed by every alternative; brief 2 (/join hero) only if B is picked.
