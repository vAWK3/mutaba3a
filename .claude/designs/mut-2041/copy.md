# MUT-2047 · Business Home copy: Home, cards, nudges, Record sheet, Notifications (ar / en / he)

**Status: DRAFT for Basel on the Review Desk (2026-12-16).** Arabic went through `arabic-copy-pass` (checker run, no hits that survive reading), English through the slopmonster rules by hand, Hebrew is draft until native review (MUT-689). Nothing ships until approved; then this table replaces `ux.md` §5 and goes into the phone ARB files (MUT-2044 / 2045 / 2046 / 2061) and the portal bell (MUT-2084).

Basel's rules applied: layout A; the (+) sheet is **Record** (تسجيل / רישום); no amounts on Home; one line per card, no explainer sentences; Levantine month names (`ar-PS-u-nu-latn`), Western digits, 24-hour times. `{x}` = placeholder; ICU plurals follow the shipped ARB shape (Arabic =1, =2, few, many, other).


## Navigation and Record

| key | en | ar | he |
|---|---|---|---|
| `navHome` | Home | الرئيسية | ראשי |
| `recordSheetTitle` | Record | تسجيل | רישום |
| `a11yRecordButton` | Record | تسجيل | רישום |
| `accountWaysGroup` | Ways to record | طرق التسجيل | דרכי רישום |

## Home sections

| key | en | ar | he |
|---|---|---|---|
| `homeNeedsYou` | Needs you | يحتاجك | לטיפולך |
| `homeAllClear` | All clear | لا شيء يحتاجك | אין דבר לטיפולך |
| `homeShowAll` | Show all | عرض الكل | הצגת הכל |
| `homeQuickActions` | Quick actions | إجراءات سريعة | פעולות מהירות |
| `homeDocuments` | Documents | المستندات | מסמכים |
| `homeDocumentsAll` | All | الكل | הכל |
| `homeYourAccountant` | Your accountant | محاسبك | רואה החשבון שלכם |
| `homeInviteAccountant` | Invite your accountant | دعوة المحاسب | הזמנת רואה החשבון |
| `homeSectionFailed` | Couldn't load | تعذّر التحميل | הטעינה נכשלה |
| `homeOffline` | Offline · {time} | غير متصل · {time} | לא מחובר · {time} |
| `homeOfflineAction` | Offline | غير متصل | לא מחובר |
| `homeActionFailed` | Couldn't save | تعذّر الحفظ | השמירה נכשלה |
| `homeChequeCleared` | Cheque cleared | صُرف الشيك | השיק נפרע |

## Cards (Needs you). One line, no amounts. Action label after the arrow

| key | en | ar | he |
|---|---|---|---|
| `cardAccountantRequest` | {n, plural, one{{accountant} asked for {n} receipt} other{{accountant} asked for {n} receipts}} | {n, plural, =1{طلب من {accountant}: إيصال واحد} =2{طلب من {accountant}: إيصالان} few{طلب من {accountant}: {n} إيصالات} many{طلب من {accountant}: {n} إيصالًا} other{طلب من {accountant}: {n} إيصال}} | {n, plural, one{בקשה מ־{accountant}: קבלה אחת} two{בקשה מ־{accountant}: שתי קבלות} other{בקשה מ־{accountant}: {n} קבלות}} |
| `cardNeedsReceiptDeadline` | {n, plural, one{{n} expense needs a receipt by {date}} other{{n} expenses need a receipt by {date}}} | {n, plural, =1{مصروف واحد ينقصه إيصال حتى {date}} =2{مصروفان ينقصهما إيصال حتى {date}} few{{n} مصاريف ينقصها إيصال حتى {date}} many{{n} مصروفًا ينقصها إيصال حتى {date}} other{{n} مصروف ينقصها إيصال حتى {date}}} | {n, plural, one{להוצאה אחת חסרה קבלה עד {date}} two{לשתי הוצאות חסרה קבלה עד {date}} other{ל־{n} הוצאות חסרה קבלה עד {date}}} |
| `cardNeedsReceipt` | {n, plural, one{{n} expense needs a receipt} other{{n} expenses need a receipt}} | {n, plural, =1{مصروف واحد ينقصه إيصال} =2{مصروفان ينقصهما إيصال} few{{n} مصاريف ينقصها إيصال} many{{n} مصروفًا ينقصها إيصال} other{{n} مصروف ينقصها إيصال}} | {n, plural, one{להוצאה אחת חסרה קבלה} two{לשתי הוצאות חסרה קבלה} other{ל־{n} הוצאות חסרה קבלה}} |
| `cardToIssue` | {customer}: payment needs a document | {customer}: دفعة ينقصها مستند | {customer}: לתשלום חסר מסמך |
| `cardOverdue` | {customer}: {document} overdue | {customer}: {document} {gender, select, feminine{متأخرة} other{متأخر}} | {customer}: {document} באיחור |
| `cardChequeToClear` | Cheque to {supplier} clears {date} | شيك إلى {supplier} يُصرف في {date} | שיק ל־{supplier} ייפרע ב־{date} |
| `cardChequeInToClear` | Cheque from {customer} clears {date} | شيك من {customer} يُصرف في {date} | שיק מ־{customer} ייפרע ב־{date} |
| `cardBillDue` | Bill from {supplier} due {date} | فاتورة من {supplier}، موعد الدفع {date} | חשבונית מ־{supplier}, לתשלום עד {date} |
| `cardBooksCheck` | Books check: {n} to fix | فحص الدفاتر: {n} للتصحيح | בדיקת הספרים: {n} לתיקון |
| `cardVatPeriod` | VAT report {period}, due {date} | ضريبة القيمة المضافة: التقرير الدوري {period}، موعده {date} | דוח מע״מ תקופתי {period}, עד {date} |
| `cardBusinessDetails` | Business details missing | تفاصيل المصلحة ناقصة | חסרים פרטי העסק |

## Nudges (empty profile). Actions reuse Issue / Scan / Add

| key | en | ar | he |
|---|---|---|---|
| `nudgeFirstDocument` | Issue your first document | إصدار أول مستند | הפקת המסמך הראשון |
| `nudgeFirstReceipt` | Scan your first receipt | مسح أول إيصال | סריקת הקבלה הראשונה |
| `nudgeFirstCustomer` | Add a customer | إضافة زبون | הוספת לקוח |

## Settings and More

| key | en | ar | he |
|---|---|---|---|
| `waysOpensOn` | Opens on | يفتح على | נפתח במסך |
| `moreNotifications` | Notifications | الإشعارات | התראות |

## Notifications (bell)

| key | en | ar | he |
|---|---|---|---|
| `notificationsTitle` | Notifications | الإشعارات | התראות |
| `notificationsEmpty` | Nothing new | لا جديد | אין חדש |
| `a11yBell` | Notifications | الإشعارات | התראות |
| `a11yBellUnread` | Notifications, new | الإشعارات، جديد | התראות, יש חדש |
| `notifRowInquiry` | Question about {document} | سؤال عن {document} | שאלה על {document} |
| `notifRowAccepted` | Invite accepted · {accountant} | قُبلت الدعوة · {accountant} | ההזמנה אושרה · {accountant} |

## Reused as they ship (no new text)

| key | en | ar | he |
|---|---|---|---|

Accountant request row: `cardAccountantRequest`. Message rows: the sender's name and the message text (data). Reminder rows: the push title and body as sent (`remindersNotif*`). Record sheet entries: `quickEntryIssueDocument`, `receiptsScan`, `quickEntryChequeIn`, `quickEntryChequeOut`, `quickEntryExpense`, Save, `navIncome`, `navExpenses`. More: `navMessages`, `navCustomers`, `navSpecial`. Retry: `Try again` replaces `retry` / `supportErrRetry` on these screens (G18; sweep MUT-2032 does the rest).

## Notes per key

- `navHome`: Glossary `home`. The phone help label «בית» becomes «ראשי» (phone ticket MUT-2044).
- `recordSheetTitle`: The (+) sheet. Glossary `record` (G18). "Log" never appears.
- `a11yRecordButton`: VoiceOver label of the (+).
- `accountWaysGroup`: Existing key. Only the English changes: "Log" is a replaced word (G18). ar/he already say تسجيل / רישום.
- `homeNeedsYou`: New glossary row `needs-you`.
- `homeAllClear`: Replaces the whole section when nothing is open. No praise line. The draft Arabic «لا شيء ينتظرك» and Hebrew «אין משימות פתוחות» used waiting / task words the glossary reserves.
- `homeShowAll`: Glossary `show-all` (shipped groupShowAll). No count.
- `homeQuickActions`: New glossary row `quick-actions`. The tiles reuse `quickEntryIssueDocument`, `receiptsScan`, `quickEntryChequeIn`, `quickEntryChequeOut`, `quickEntryExpense`.
- `homeDocuments`: Not "Recent documents": Recent / الأخيرة is the entries page (G14).
- `homeDocumentsAll`: Link in the Documents header.
- `homeYourAccountant`: Hebrew in the plural address (D15), the draft said שלך.
- `homeInviteAccountant`: Verbal noun (rule 6); «ادعُ محاسبك» is a replaced button word. The action reuses `momentInviteAccountantInvite` (دعوة / הזמנה).
- `homeSectionFailed`: One row in the failed section, with the action `Try again` (G18: حاول مجددًا / נסו שוב).
- `homeOffline`: Chip under the header. {time} is 24-hour.
- `homeOfflineAction`: Flash when a server action is pressed offline.
- `homeActionFailed`: Toast when a card action fails; its action is `Try again`. The card stays.
- `homeChequeCleared`: Toast after Cleared; its action is `Undo` (تراجع / ביטול פעולה). Same line as shipped `chequeToastCleared`, with the glossary word صُرف (shipped says انصرف).
- `cardAccountantRequest`: The accountant's gender is unknown, so Arabic and Hebrew use the noun form. Action: `Send` (إرسال / שליחה). Also the bell row for an accountant request.
- `cardNeedsReceiptDeadline`: Used when the VAT period closes within 7 days. «ينقصها إيصال» is the shipped Needs receipt wording. Action: `Scan` (مسح / סריקה).
- `cardNeedsReceipt`: Same card with no deadline. Action: `Scan`.
- `cardToIssue`: Glossary `needs-document`. Action: `Issue` (إصدار / הפקה).
- `cardOverdue`: {document} is the document's own name («فاتورة ضريبية 1042»). The builder passes `gender` = feminine for فاتورة kinds. Action: `Remind` (تذكير / תזכורת). Glossary `overdue`.
- `cardChequeToClear`: Glossary `cheque`, `cheque-cleared`. Hebrew is future tense (the draft said נפרע, which reads as already cleared). Action: `Cleared` (صُرف / נפרע).
- `cardChequeInToClear`: Basel approved an incoming-cheque card (2026-12-16); follows the approved pattern of cardChequeToClear (future tense, no amount). Action: `Cleared` (صُرف / נפרע), in place with Undo. Hebrew draft until MUT-689.
- `cardBillDue`: Glossary `due-date` (موعد الدفع / לתשלום עד). Action: `Record payment` (تسجيل دفعة / רישום תשלום).
- `cardBooksCheck`: Glossary `books-check`. Action: `Fix` (تصحيح / תיקון).
- `cardVatPeriod`: Glossary `vat-report` (تقرير دوري, gov.il extract, still ⚠ to check on gov.il). The draft «تقرير {period}» dropped the VAT word. Action: `Open` (فتح / פתיחה).
- `cardBusinessDetails`: Also the first nudge. Shipped `bizDetailsTitle` says تفاصيل المصلحة; the draft «تفاصيل العمل» uses a replaced word (`business`). Another shipped string says بيانات المصلحة: sweep picks one (MUT-2032). Action: `Add` (إضافة / הוספה).
- `nudgeFirstDocument`: Verbal noun, not the imperative. Action: `Issue`.
- `nudgeFirstReceipt`: Action: `Scan`.
- `nudgeFirstCustomer`: زبون: a business's customer. Action: `Add`.
- `waysOpensOn`: New glossary row `opens-on`. Choices: Home (`navHome`) and Keypad (`navKeypad`: لوحة الأرقام / לוח מספרים). Hebrew reads "opens on screen: Home".
- `moreNotifications`: Row in More only when Opens on = Keypad; same key as `notificationsTitle`. The Messages row reuses `navMessages`.
- `notificationsTitle`: Glossary `notification`, plural. Never تنبيه. Phone page title and portal popover title.
- `a11yBellUnread`: VoiceOver when the dot shows. Also the Notifications row in More with the dot.
- `notifRowInquiry`: Accountant's question on a document (MUT-1561).
- `notifRowAccepted`: Pushed reminder "accountant accepted".

## Glossary rows added (docs/i18n/glossary.md + glossary.json, 247 → 251)

| id | en | ar | he |
|---|---|---|---|
| needs-you | Needs you | يحتاجك | לטיפולך |
| quick-actions | Quick actions | إجراءات سريعة | פעולות מהירות |
| opens-on | Opens on | يفتح على | נפתח במסך |
| show-all | Show all | عرض الكل | הצגת הכל |

Not added: `record` (exists, G18), `home`, `notification`, `documents-place` (all exist). `npm run i18n:glossary` stays at exit 0; its 7-file report is the existing sweep backlog (MUT-2032), none of it from these rows.

## Word conflicts settled (Confluence 43253762)

| Conflict | Settled |
|---|---|
| Home in Hebrew: ראשי vs בית | ראשי (glossary). The phone help label «בית» is fixed in the phone ticket. |
| Log vs Record | Record (Basel, 2026-12-16). English `accountWaysGroup` "Ways to log" → "Ways to record". |
| Needs you | New row. Not Waiting / To-dos (glossary `to-review` bans them). |
| Recent documents vs Recent | Documents. |
| Quick actions | Section name is new; the entries keep their `quickEntry*` labels. |
| Bell | الإشعارات / התראות, singular إشعار / התראה on the a11y line; never تنبيه. |
| Try again | One wording: حاول مجددًا / נסו שוב / Try again. |

## Open for Basel or the next ticket

1. Approve or change the table above (Approve / Needs changes on the Review Desk).
2. Hebrew native review (MUT-689): especially לטיפולך, נפתח במסך, the noun-form request line.
3. Incoming cheques: Basel said yes on 2026-12-16; `cardChequeInToClear` added. The server (MUT-2043) must then rank incoming cheques as a card source.
4. Offline wording ships three ways in Arabic (غير متصل / دون اتصال / بلا اتصال) and four in Hebrew; this deck uses غير متصل / לא מחובר. A glossary row for it is left to the sweep (MUT-2032), because adding replaced words now would fail the lint on shipped strings.
5. The phone vendored glossary copy re-syncs from this branch (`node scripts/i18n/sync-glossary.mjs <dir>`) when the phone tickets start.

## Notifications rows (MUT-2061, APPROVED by Basel in chat 2026-12-16; supersedes `notifRowInquiry` above)

Approved by Basel in the session chat on 2026-12-16 (Review Desk item text-MUT-2061). Shipped in the portal bell (MUT-2084) and the phone (MUT-2061). Hebrew stays open to the native review (MUT-689).

Basel's picks of 2026-12-16 (session chat) for the two rows the table below did not fit:

| row | en | ar | he |
|---|---|---|---|
| `period_ready` (to the accountant; `{client}` = the row's profile name, in bidi isolates) | {client}: period ready for review | {client}: فترة جاهزة للمراجعة | {client}: תקופה מוכנה לבדיקה |
| Connection request (`request` rows; reuses shipped `hosted.invites.request.title`, phone `notifRowRequest`) | Connection request from {name} | طلب ربط من {name} | בקשת חיבור מ{name} |

This line replaces `notifRowPeriodReady` in the table below ("{period} is ready to send"): the server's `period_ready` row goes to the accountant. The phone keeps the key name `notifRowPeriodReady` with the `{client}` placeholder; the portal key is `hosted.notifications.reminder.period_ready`. `arabic-copy-pass` check (2026-12-16): checker clean; the request line's Hebrew «מ{name}» has no maqaf where the other rows write «מ־{accountant}» (shipped wording kept, as Basel picked).

| key | en | ar | he |
|---|---|---|---|
| `notifRowMessage` | Message from {accountant} | رسالة من {accountant} | הודעה מ־{accountant} |
| `notifRowInquiry` | {accountant} asked about a document | سؤال من {accountant} عن مستند | שאלה מ־{accountant} על מסמך |
| `notifRowReceiptsReady` | Receipts read | قُرئت الإيصالات | הקבלות נקראו |
| `notifRowReceiptsAsked` | Receipts requested | طُلبت إيصالات | התבקשו קבלות |
| `notifRowPeriodReady` | {period} is ready to send | {period} جاهزة للإرسال | התקופה {period} מוכנה לשליחה |
| `notifRowAccepted` | Invite accepted · {accountant} | قُبلت الدعوة · {accountant} | ההזמנה אושרה · {accountant} |

### Notes per key

- `notifRowMessage`: The server sends only the name, so the line says what the row is. Noun form: the accountant's gender is unknown. Glossary `messages`. Opens the thread.
- `notifRowInquiry`: Replaces the 2061 draft «Question about {document}» (the server never sends document text). English uses the verb, Arabic and Hebrew the noun form (gender). Glossary `document`. Opens the document with the inquiry.
- `notifRowReceiptsReady`: The scan finished. Same words as the shipped push title (remindersNotifReceiptsReadV3Title). The 2061 draft «تمت قراءة الإيصالات» is longer for the same meaning. Opens Expenses › To review.
- `notifRowReceiptsAsked`: The accountant asked; no name needed (the 2061 draft stays). Opens the request. Hebrew matches the shipped «התבקשו».
- `notifRowPeriodReady`: Adds «to send»: "ready" alone does not say for what. Same words as the shipped push (remindersNotifPeriodCompleteV3Title). {period} is the period's name (month or range). Glossary `period`. Opens the period.
- `notifRowAccepted`: Unchanged from 2061; glossary `invite`.

### Reused, unchanged

`notificationsTitle`, `notificationsEmpty`, `a11yBell`, `a11yBellUnread` (approved), and the accountant-request row `cardAccountantRequest` when the server sends the name and a count.

### For the phone ticket (MUT-2061)

Replace `notifRowInquiry` («Question about {document}») and change `notifRowReceiptsReady`, `notifRowPeriodReady` to the wording above; add `notifRowMessage`. The `{accountant}` placeholder is the name as the server sends it.
