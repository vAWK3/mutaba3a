# MUT-1056 Books check: name, positioning and copy deck (draft for Basel's sign-off)

epic-ops planner, 2026-12-04. Layout **A · The report** and the name are Basel's pick (inbox, 2026-12-02). This deck is what the builders put in the string files (portal `src/hosted/i18n`, phone ARB) and what MUT-1064 uses on the landing, store and help centre. Arabic MSA, Hebrew formal and gender-neutral, English plain. Plan word: «برنامج الاشتراك» / plan / «מסלול» (ADR-379). Never: تدقيق, مراجعة الحسابات, مصالحة, ביקורת, audit, compliance. "Firm" means any business.

## 1. Name (decided)

| ar | en | he |
|---|---|---|
| فحص الدفاتر | Books check | בדיקת הספרים |

## 2. Positioning (for sign-off)

Who: owners of established businesses, and people keeping personal books, on a paid plan. Pairs with the capture promise ("log it before you forget it"): this is the other half, the books stay right.

| Use | ar | en | he |
|---|---|---|---|
| Promise line (landing section, store subtitle line, help page lead) | كل إيصال على مصروفه، ولا شيء مرتين. | Every receipt on its expense. Nothing twice. | כל קבלה על ההוצאה שלה. שום דבר לא פעמיים. |
| Landing section headline | جاهز للمحاسب من المرة الأولى | Accountant-ready the first time | מוכן לרואה החשבון כבר בפעם הראשונה |
| Landing section, what it finds (four labels, no sentences) | نسخ مكررة · إيصالات لمصاريف مسجّلة · مصاريف بلا إيصال · فروق صغيرة | Copies · Receipts for recorded expenses · Expenses with no receipt · Small differences | כפילויות · קבלות להוצאות קיימות · הוצאות ללא קבלה · הפרשים קטנים |
| Landing chip | في برامج الاشتراك المدفوعة | On paid plans | במסלולים בתשלום |
| Store screenshot caption | الدفاتر مرتّبة قبل المحاسب | Books in order before the accountant | ספרים מסודרים לפני רואה החשבון |
| Release note line | فحص الدفاتر: بعد رفع دفعة من الإيصالات، يجد النسخ المكررة والإيصالات التي تخص مصاريف مسجّلة، وتصحّحها من قائمة واحدة. | Books check: after a batch of receipts, it finds copies and receipts for expenses you already recorded. Fix them from one list. | בדיקת הספרים: אחרי העלאת קבוצת קבלות, הבדיקה מוצאת כפילויות וקבלות להוצאות שכבר נרשמו. התיקון נעשה מרשימה אחת. |
| Help centre page title | فحص الدفاتر | Books check | בדיקת הספרים |

Landing gating: the section ships `soon` until the release that turns `BOOKS_CHECK` on, then `public` (MUT-1064). Hebrew landing and store copy stays a draft until MUT-689.

## 3. In-app strings (layout A)

Keys match `wireframes.html`. `{n}` counts, `{d}` Levantine date + time, `{a}`/`{b}` single-record amounts (LTR-isolated). No sentence anywhere except the two error lines.

| Key | ar | en | he |
|---|---|---|---|
| title | فحص الدفاتر | Books check | בדיקת הספרים |
| checked | آخر فحص {d} | Checked {d} | נבדק {d} |
| again | افحص مجددًا | Check again | בדיקה חוזרת |
| now | افحص الآن | Check now | בדיקה עכשיו |
| exactN | {n} تامة | {n} exact | {n} התאמות מדויקות |
| needN | {n} تحتاج إليك | {n} need you | {n} לטיפול |
| fixAll | صحّح التامة · {n} | Fix {n} exact | תיקון המדויקות · {n} |
| exact / possible | تامة / محتملة | Exact / Possible | מדויקת / אפשרית |
| g.copy | نسخ مكررة | Copies and doubles | כפילויות |
| g.match | إيصالات لمصاريف مسجّلة | Receipts for recorded expenses | קבלות להוצאות קיימות |
| g.unfiled | إيصال بلا مصروف | Receipt with no expense | קבלה ללא הוצאה |
| g.noreceipt | مصروف بلا إيصال | Expense with no receipt | הוצאה ללא קבלה |
| g.detail | بيانات للتصحيح | Details to fix | פרטים לתיקון |
| cause.R1 | الملف نفسه | Same file | אותו קובץ |
| cause.R2 | الرقم نفسه · {no} | Same number · {no} | אותו מספר · {no} |
| cause.R5x | بالتحويل المسجّل | By recorded conversion | לפי ההמרה שנרשמה |
| cause.R5s | بسعر صرف تقديري | By estimated rate | לפי שער משוער |
| cause.R6 | المبلغ والتاريخ نفسهما | Same amount and date | אותו סכום ואותו תאריך |
| cause.R7a | المبلغ {a} ← {b} | Amount {a} → {b} | סכום {a} ← {b} |
| cause.R7c | بلا فئة | No category | ללא קטגוריה |
| cause.R7v (vendor) | بلا مورّد | No vendor | ללא ספק |
| cause.R7vat | ض.ق.م في الإيصال فقط | VAT on receipt only | מע״מ בקבלה בלבד |
| cause.R3 / R4 | لا مصروف مطابق / لا إيصال | No matching expense / No receipt | אין הוצאה תואמת / אין קבלה |
| act.R1 | احذف النسخة | Delete copy | מחיקת העותק |
| act.R2 | سجّلهما مصروفًا واحدًا | Record as one expense | רישום כהוצאה אחת |
| act.R3 | وافق وأدرِج | Approve | אישור |
| act.R4 | أضف إيصالًا | Add receipt | הוספת קבלה |
| act.R5 | أرفِقه بالمصروف | File onto expense | צירוף להוצאה |
| act.R6 | احذف الزائد | Delete the extra one | מחיקת הכפולה |
| act.R7a | اعتمد {b} | Use {b} | עדכון ל־{b} |
| act.R7c / R7v | اختر فئة / اختر المورّد | Choose category / Choose vendor | בחירת קטגוריה / בחירת ספק |
| act.R7vat | أضف ض.ق.م | Add VAT | הוספת מע״מ |
| dismiss | تجاهل | Dismiss | התעלמות |
| notMatch | ليست مطابقة | Not a match | אין התאמה |
| undo | تراجع | Undo | ביטול פעולה |
| toast.R1…R7 | حُذفت النسخة · سُجّلا مصروفًا واحدًا · أُدرج · أُرفق الإيصال · أُرفق بالمصروف · حُذف الزائد · صُحّح | Copy deleted · Recorded as one expense · Approved · Receipt added · Filed · Extra one deleted · Updated | העותק נמחק · נרשם כהוצאה אחת · אושר · הקבלה צורפה · צורפה להוצאה · הכפולה נמחקה · עודכן |
| toast.all | صُحّحت {n} | {n} fixed | {n} תוקנו |
| toast.undone / dismissed | تم التراجع / تم التجاهل | Undone / Dismissed | הפעולה בוטלה / הוסתר |
| toast.undoPart | تم التراجع عن {a} من {b} · {c} تغيّر منذ الفحص | Undid {a} of {b} · {c} changed since the check | בוטלו {a} מתוך {b} · {c} השתנו מאז הבדיקה |
| changed | تغيّر منذ الفحص | Changed since the check | השתנה מאז הבדיקה |
| running | جارٍ الفحص… | Checking… | הבדיקה מתבצעת… |
| failed / retry | تعذّر الفحص. / حاول مجددًا | Couldn’t check. / Try again | הבדיקה נכשלה. / ניסיון חוזר |
| offline | أنت غير متصل. | You’re offline. | אין חיבור לאינטרנט. |
| nothing | لا شيء للتصحيح | Nothing to fix | אין מה לתקן |
| dismissedH / restore | المتجاهَلة · {n} / استعِد | Dismissed · {n} / Restore | הוסתרו · {n} / שחזור |
| more | {n} أخرى | {n} more | עוד {n} |
| toFix | {n} للتصحيح | {n} to fix | {n} לתיקון |
| paidOnly / seePlans | في برامج الاشتراك المدفوعة / اطّلع على برامج الاشتراك | On paid plans / See plans | במסלולים בתשלום / צפייה במסלולים |
| banner | {m} مطابقة · {n} تحتاج إليك | {m} matched · {n} need you | {m} הותאמו · {n} לטיפול |
| view | اعرض | View | צפייה |
| sides | الإيصال · المصروف · النسخة · الأصل · الفاتورة | Receipt · Expense · Copy · Original · Invoice | קבלה · הוצאה · עותק · מקור · חשבונית |
| VoiceOver: row | {vendor}، {amount}، {date}، {exact/possible}، {cause} | same order | same order |

Banner `{m}` = the batch's matched count (`BooksCheckBatch.matched`); `{n}` = `needYou`.

## 4. Receipt review flags (MUT-1053/1054/1095)

Drafted for all three review alternatives (`wireframes-review.html`); after Basel's pick only the keys his alternative uses ship (column "Used by"). The recommended alternative is C · One question.

| Key | ar | en | he | Used by |
|---|---|---|---|---|
| q.R5 | هل هو هذا المصروف؟ | Is it this expense? | האם זו ההוצאה? | C |
| q.R1 | رُفع هذا الملف من قبل | This file was uploaded before | הקובץ הזה כבר הועלה | C |
| q.R2 | مستندان للدفعة نفسها | Two documents, one payment | שני מסמכים, תשלום אחד | C (A: phone sheet title) |
| yes | نعم، أرفِقه | Yes, file onto it | כן, צירוף להוצאה | C |
| no | لا، مصروف جديد | No, new expense | לא, הוצאה חדשה | C |
| matchLine | {vendor} · {amount} · {date}؟ | {vendor} · {amount} · {date}? | {vendor} · {amount} · {date}? | C (after No), B |
| showMatch / hide | اعرض المطابقة / إخفاء | Show match / Hide | הצגת ההתאמה / הסתרה | C (after No), B |
| openOriginal | افتح الأصل | Open original | פתיחת המקור | A, B, C |
| filedOn | مُدرج في | Filed on | נרשמה בהוצאה | A, C (label over the original's expense) |
| cause.same | المبلغ نفسه | Same amount | אותו סכום | all (candidate `amountMatch: exact`) |
| cause.close | المبلغ قريب | Close amount | סכום קרוב | all (`amountMatch: slip`) |
| lib.R5x / lib.R5s | مطابقة تامة / مطابقة محتملة | Exact match / Possible match | התאמה מדויקת / התאמה אפשרית | all (card/row chip) |
| lib.R1 | نسخة | Copy | עותק | all |
| lib.R2 | الدفعة نفسها | Same payment | אותו תשלום | all |
| starter.R5 | وُجد مصروف مطابق | Matching expense found | נמצאה הוצאה תואמת | all (counts-only `checks`) |
| starter.R1 | ملف مكرر | Duplicate file | קובץ כפול | all |
| starter.R2 | مستند آخر للدفعة نفسها | Another document for this payment | מסמך נוסף לאותו תשלום | all |
| flag.R1 | رُفع من قبل | Already uploaded | הועלה כבר | A, B (ticket wording) |
| flag.R2 | الدفعة نفسها مع {file} | Same payment as {file} | אותו תשלום כמו {file} | A, B (ticket wording) |
| otherMatches | مطابقات أخرى · {n} | Other matches · {n} | התאמות נוספות · {n} | A, B |
| newExpense | مصروف جديد | New expense | הוצאה חדשה | A |
| warnExact | يطابق مصروفًا مسجّلًا | Matches a recorded expense | תואמת להוצאה קיימת | A, B |
| addAnyway | أضفه مصروفًا جديدًا | Add as new expense | הוספה כהוצאה חדשה | A, B |
| VoiceOver: card | {file}، {status}، {lib flag} | same order | same order | all |
| VoiceOver: pager | المطابقة {i} من {n} | Match {i} of {n} | התאמה {i} מתוך {n} | C |
`{amount}` LTR-isolated, Latin digits; `{date}` Levantine month in Arabic. A label like «مطابقة تامة» is data (the kind), not an explainer.

## 5. Sign-off

Basel signs §2 and §3 (one inbox decision). §4 follows the review-flags pick. Changes he asks for go into this file and the ticket, then the builders take them.
