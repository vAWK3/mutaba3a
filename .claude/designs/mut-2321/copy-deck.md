# MUT-2326 · Collections copy: reminder steps, contact log, collection file (draft)

**Status:** DRAFT, not approved; stage templates also need the lawyer (MUT-2326) before the flag goes on.

Source: `.claude/designs/mut-2321/ux.md` sections 9 and 10, epic MUT-2321. Passes run 2026-12-22: `arabic-copy-pass` (UI row and official row for the formal notice), `/slopmonster` on the English. Hebrew aligned by hand, uncertain items flagged in Questions. Sign-off on every message is the business, never MTB3A. Digits Western, months Levantine through `getLocale`.

Placeholders: `{first}` customer's first name or business name, `{business}` profile display name, `{amount}` total in the currency with its symbol, `{due}` oldest due date, `{link}` statement and How to pay link, `{deadline}` today plus the stage's deadline days (data: 7, 7, 30). One fact per line on the page.

## 1. Stage message templates (customer-facing)

| Stage | ar | en | he |
|---|---|---|---|
| Friendly | مرحبًا {first}، تذكير ودّي من {business}: المبلغ {amount} كان موعد دفعه {due}، وربما فاتكم الأمر. كشف الحساب وطرق الدفع: {link} إذا سبق أن دفعتم، تجاهلوا هذه الرسالة. شكرًا لكم. | Hello {first}, a friendly reminder from {business}: {amount} was due on {due}, and it may have slipped past. Statement and ways to pay: {link} If you've already paid, please ignore this message. Thank you. | שלום {first}, תזכורת ידידותית מ{business}: הסכום {amount} היה לתשלום ב-{due}, ואולי זה פשוט התפספס. דף החשבון ודרכי התשלום: {link} אם כבר שילמתם, אפשר להתעלם מההודעה. תודה. |
| Firm | مرحبًا {first}، المبلغ {amount} ما زال غير مدفوع منذ {due}. نرجو الدفع، أو تحديد موعد للدفع، حتى {deadline}. كشف الحساب وطرق الدفع: {link} إذا كان هناك ما يؤخّر الدفع، يسعدنا أن نتحدث معكم. {business} | Hello {first}, {amount} has been unpaid since {due}. Please pay, or tell us a date you will pay, by {deadline}. Statement and ways to pay: {link} If something is holding the payment up, we're happy to talk. {business} | שלום {first}, הסכום {amount} עדיין לא שולם מאז {due}. נבקש לשלם, או לקבוע מועד תשלום, עד {deadline}. דף החשבון ודרכי התשלום: {link} אם משהו מעכב את התשלום, נשמח לדבר. {business} |
| Final | {first}، هذا تذكير أخير بالمبلغ {amount} غير المدفوع منذ {due}، بعد تذكيراتنا السابقة. إذا لم يُدفع حتى {deadline}، سنتخذ الخطوات المناسبة لتحصيله. كشف الحساب: {link} {business} | {first}, this is a final reminder about {amount}, unpaid since {due}, after our earlier reminders. If it is not paid by {deadline}, we will take the appropriate steps to collect it. Statement: {link} {business} | {first}, זו תזכורת אחרונה לגבי הסכום {amount}, שלא שולם מאז {due}, אחרי התזכורות הקודמות. אם הסכום לא ישולם עד {deadline}, נפעל בדרכים המתאימות לגבייתו. דף החשבון: {link} {business} |
| Pre-legal | إلى {first}، الموضوع: إنذار قبل اتخاذ إجراءات قانونية. يستحق لـ{business} مبلغ {amount}، غير مدفوع منذ {due}، مقابل خدمات قُدّمت لكم، رغم تواصلنا معكم. إذا لم يُدفع المبلغ حتى {deadline}، ننوي اتخاذ إجراءات قانونية لتحصيله دون إنذار آخر. كشف الحساب: {link} {business} | To {first}, Subject: Notice before legal action. {business} is owed {amount} since {due} for services provided to you, unpaid despite our reminders. If the amount is not paid by {deadline}, we intend to start legal proceedings to collect it without further notice. Statement: {link} {business} | לכבוד {first}, הנדון: התראה לפני נקיטת הליכים משפטיים. ל{business} מגיע סכום של {amount} מאז {due} עבור שירותים שניתנו לכם, והוא לא שולם למרות פניותינו. אם הסכום לא ישולם עד {deadline}, בכוונתנו לפתוח בהליכים משפטיים לגבייתו, ללא התראה נוספת. דף החשבון: {link} {business} |

Pre-legal Arabic is formal MSA (official row); the others are plain MSA with the polite plural (كم) to the customer. «إنذار» is used only for the pre-legal stage.

## 2. UI strings

| key | ar | en | he |
|---|---|---|---|
| stepsTitle | خطوات التذكير | Reminder steps | שלבי תזכורת |
| startSteps | تذكير على مراحل | Remind in steps | תזכורות בשלבים |
| firstStep | أول خطوة: {0} · {1} | First: {0} · {1} | ראשון: {0} · {1} |
| st0 | تذكير ودّي | Friendly reminder | תזכורת ידידותית |
| st1 | تذكير حازم | Firm reminder | תזכורת נחרצת |
| st2 | تذكير أخير | Final reminder | תזכורת אחרונה |
| st3 | إنذار قبل إجراء قانوني | Pre-legal notice | התראה לפני הליכים |
| stageOf | الخطوة {0} من 4 | Step {0} of 4 | שלב {0} מתוך 4 |
| today / fromDate | اليوم · من {0} | Today · From {0} | היום · מ-{0} |
| send / remind / open | إرسال · تذكير · فتح | Send · Remind · Open | שליחה · תזכורת · פתיחה |
| pause / resume | إيقاف مؤقت · استئناف | Pause · Resume | השהיה · חידוש |
| pausedUntil / pausedR | متوقف حتى {0} · متوقف · {0} | Paused until {0} · Paused · {0} | מושהה עד {0} · מושהה · {0} |
| rPromised / rDisputed / rPlan / rOther | وعد بالدفع · اعتراض على المبلغ · دفع بالتقسيط · غير ذلك | Promised to pay · Disputes the amount · Payment plan · Other | הבטחה לשלם · חולק על הסכום · הסדר תשלומים · אחר |
| stopSteps | إنهاء الخطوات لـ{0} | Stop steps for {0} | הפסקת השלבים ל{0} |
| allSent | أُرسلت كل الخطوات | All steps sent | כל השלבים נשלחו |
| stepsAll | الخطوات لكل الزبائن | Steps for every customer | שלבים לכל הלקוחות |
| afterDays | بعد {0} من موعد الدفع | {0} after the due date | {0} אחרי מועד התשלום |
| autoStart | البدء تلقائيًا لكل زبون متأخر | Start automatically for every late customer | הפעלה אוטומטית לכל לקוח באיחור |
| autoStartHelp (i) | PROPOSED REMOVAL (explains a mechanism). Was: تبدأ الخطوات وحدها لكل زبون يتأخر. كل خطوة تنتظر أن ترسلها أنت. / Steps start by themselves for every late customer. Each step still waits for you to send it. / השלבים מתחילים לבד לכל לקוח באיחור. כל שלב מחכה שתשלחו אותו. | (removed) | (removed) |
| printLetter | طباعة رسالة | Print letter | הדפסת מכתב |
| calledInstead | اتصلت بدلًا من ذلك | I called instead | התקשרתי במקום |
| log / noLog | سجلّ التواصل · لا تواصل بعد | Contact log · No contact yet | יומן פניות · עדיין אין פניות |
| addContact | تسجيل تواصل | Log contact | תיעוד פנייה |
| kCall / kMeeting / kRegistered | مكالمة · لقاء · بريد مسجّل | Call · Meeting · Registered letter | שיחה · פגישה · דואר רשום |
| oNone / promisedBy | دون وعد · وعد بالدفع حتى {0} | No promise · Promised to pay by {0} | בלי הבטחה · הבטחה לשלם עד {0} |
| fileTitle / fileReady / missingN | ملف التحصيل · جاهز · ناقص {0} | Collection file · Ready · {0} missing | תיק גבייה · מוכן · חסרים {0} |
| fAgreement / fProof / fAttempts / fWarning | اتفاق موقّع يذكر السعر · إثبات تقديم الخدمة أو التسليم · محاولات التواصل · إنذار قبل إجراء قانوني | Signed agreement with the price · Proof of service or delivery · Contact attempts · Pre-legal notice | הסכם חתום עם המחיר · הוכחת שירות או מסירה · ניסיונות פנייה · התראה לפני הליכים |
| quoteAccepted | عرض السعر {0} · قُبل · {1} | Quote {0} · accepted · {1} | הצעת מחיר {0} · אושרה · {1} |
| contactsN / ofThree | {0} محاولات · {0} من 3 | {0} attempts · {0} of 3 | {0} ניסיונות · {0} מתוך 3 |
| sentX / readyFrom / notSent | أُرسلت {0} · جاهزة من {0} · لم تُرسل | Sent {0} · Ready from {0} · Not sent | נשלחה {0} · מוכנה מ-{0} · לא נשלחה |
| postal / otherPaper / addPaper | إيصال البريد المسجّل · مستند آخر · إضافة مستند | Registered-mail receipt · Other paper · Add a paper | אישור דואר רשום · מסמך אחר · הוספת מסמך |
| attach / dropHere | إرفاق · اسحب ملفًا هنا أو اختر ملفًا | Attach · Drop a file here or choose one | צירוף · גררו קובץ לכאן או בחרו קובץ |
| download / downloaded / fileLang | تنزيل الملف · نُزّل {0} · لغة الملف | Download file · Downloaded {0} · File language | הורדת התיק · הורד {0} · שפת התיק |
| closeFile / closeAsk | إغلاق الملف · إغلاق الملف؟ تتوقف الخطوات لـ{0}. | Close file · Close the file? Steps stop for {0}. | סגירת התיק · לסגור את התיק? השלבים ל{0} ייעצרו. |
| fileClosed / reopen | الملف مغلق · إعادة فتح | File closed · Reopen | התיק סגור · פתיחה מחדש |
| filesReady (A Home) | ملف تحصيل جاهز | Collection file ready | תיק גבייה מוכן |
| toSend (C Home) | تذكيرات للإرسال | Reminders to send | תזכורות לשליחה |
| tabChasing (B) | المطالبات | Chasing | מעקב גבייה |
| toastRec | سُجّل · {0} · {1} | Recorded · {0} · {1} | נרשם · {0} · {1} |
| toastPaused / toastResumed / toastStopped | الخطوات لـ{0} متوقفة مؤقتًا · استؤنفت الخطوات · أُنهيت الخطوات لـ{0} | Steps paused for {0} · Steps resumed · Steps stopped for {0} | השלבים ל{0} הושהו · השלבים חודשו · השלבים ל{0} הופסקו |
| toastLogged / toastAttached / toastDownloaded / toastClosed | سُجّل التواصل · أُرفق بالملف · نُزّل ملف التحصيل · أُغلق الملف | Contact logged · Added to the file · Collection file downloaded · File closed | הפנייה תועדה · צורף לתיק · תיק הגבייה הורד · התיק נסגר |
| needsConn | يحتاج اتصالًا | Needs a connection | צריך חיבור |
| push (Q3) | تذكيران للإرسال اليوم | 2 reminders to send today | 2 תזכורות לשליחה היום |

Reused W1 strings (Remind, Add mobile number, Add email, offline line, pendingSync, Statement link) are unchanged.
Plural forms needed in code (ICU, ar 1 / 2 / 3-10 / 11+): contactsN (محاولة · محاولتان · محاولات · محاولة), missingN, push (تذكير · تذكيران · تذكيرات · تذكيرًا), the count in afterDays.

## 3. Proposed glossary rows (do not edit glossary.md yet; Basel approves first)

Columns as in docs/i18n/glossary.md: term id | en | ar | he | tier | note.

| term id | en | ar | he | tier | note |
|---|---|---|---|---|---|
| collection-file | Collection file | ملف التحصيل | תיק גבייה | common | The bundle for one customer: agreement, proof, contact attempts, notice. Not «القضية»; «الملف» alone stays a matter, so always say ملف التحصيل. |
| reminder-steps | Reminder steps | خطوات التذكير | שלבי תזכורת | common | Four steps per customer. Reminder (P) is already تذكير / תזכורת. |
| reminder-friendly | Friendly reminder | تذكير ودّي | תזכורת ידידותית | common | Step 1. |
| reminder-firm | Firm reminder | تذكير حازم | תזכורת נחרצת | common | Step 2. Hebrew word needs a native check (alt: תקיפה). |
| reminder-final | Final reminder | تذكير أخير | תזכורת אחרונה | common | Step 3. Replaces the draft «Final notice / إنذار أخير»: «إنذار» is kept for pre-legal only. |
| pre-legal-notice | Pre-legal notice | إنذار قبل إجراء قانوني | התראה לפני הליכים | official | Step 4, the formal notice. Formal term: lawyer confirms the Arabic and Hebrew wording (Tax-Authority-style source rule: copy, not coin). |
| contact-log | Contact log | سجلّ التواصل | יומן פניות | common | List of what the business did to reach the customer. |
| contact-attempt | Contact attempt | محاولة تواصل | ניסיון פנייה | common | One entry: call, meeting, registered letter, or a sent step. Plural محاولات التواصل. |
| registered-letter | Registered letter | بريد مسجّل | דואר רשום | common | Postal receipt is إيصال البريد المسجّل / אישור דואר רשום. |
| chasing | Chasing | المطالبات | מעקב גבייה | common | Tab name (layout B only). Not المتابعة: that is the product's name. |
| promised-to-pay | Promised to pay | وعد بالدفع | הבטחה לשלם | common | Contact outcome. |
| disputes-amount | Disputes the amount | اعتراض على المبلغ | חולק על הסכום | common | Pause reason. |
| payment-plan-instalments | Payment plan | دفع بالتقسيط | הסדר תשלומים | common | Pause reason; «خطة» stays out per the plan-word rule. |

## 4. Changed in the pass (before → after, why)

- **st2 Final notice / إنذار أخير / התראה אחרונה → Final reminder / تذكير أخير / תזכורת אחרונה.** The message body already says "final reminder"; «إنذار» twice (final and pre-legal) blurs the one formal step.
- **autoStart label gains "automatically" (en, ar kept, he).** The (i) line goes, so the label carries the one fact: en "Start for every late customer" → "Start automatically for every late customer"; he הפעלה → הפעלה אוטומטית.
- **autoStartHelp: proposed removal.** It explains a mechanism. Its one useful fact, "each step waits for you to send it", is already shown by the Send button and the firstStep line.
- **Stop vs pause (ar).** إيقاف مؤقت (pause) and إيقاف (stop) differed by one word → stop is «إنهاء الخطوات»; toastPaused «الخطوات لـ{0} متوقفة مؤقتًا»; toastStopped «أُنهيت الخطوات لـ{0}».
- **rDisputed معترض على المبلغ → اعتراض على المبلغ.** Same noun form as the other reasons.
- **kRegistered رسالة مسجّلة → بريد مسجّل.** Matches إيصال البريد المسجّل.
- **oNone بلا وعد → دون وعد.** Common MSA.
- **fAgreement اتفاق موقّع بالسعر → اتفاق موقّع يذكر السعر.** «بالسعر» read as "at the price".
- **sentX / readyFrom / notSent (ar, he) made feminine** to agree with الخطوة / שלב-step. Assumes the subject is the step; revert if the row is the message.
- **Friendly: إذا دفعتم → إذا سبق أن دفعتم.** Natural for "already paid".
- **Firm: يسعدنا الحديث → يسعدنا أن نتحدث معكم.** Warmer, polite plural kept.
- **Final: سننتقل إلى الخطوات المناسبة → سنتخذ الخطوات المناسبة.** "Move to steps" was translationese.
- **Pre-legal: لدى {business} مبلغ → يستحق لـ{business} مبلغ;** «لدى» says the business holds the money. he بעבור → עבור.
- English: only the st2 and autoStart changes; the rest passed `/slopmonster` unchanged.

## 5. Checks

- `arabic_deslop.py --digits western` over every Arabic string: 77 Arabic strings, 6/8 categories clean. Remaining matches: straight quotes and a semicolon in this file's English notes (not product strings), and tashkeel on passive verbs (قُدّمت، سُجّل، نُزّل، أُنهيت), kept because the passive is ambiguous without it.
- `slopmonster` `deslop.py` over the English strings and templates: 5/5 CLEAN (426 words).
- Second-model pass (`cleanse.sh`): not completed, no rival CLI run in this session.
- Arabic and Hebrew stay draft until Basel or a native reviewer approves.

## 6. Questions for the lawyer (from ux.md §9)

- **Pre-legal:** the mandatory content (debt basis, documents, prior contact dates), and whether WhatsApp or mail suffices or only registered mail.
- **Final:** whether "appropriate steps" may be named.
- **All stages:** the deadline days (7 / 7 / 30).
- **Added by this pass:** the template says "services provided"; a goods business (livestock pilot) needs "goods or services". Offer a business-type variant or the neutral «ما قُدّم لكم» / "what was supplied to you"?
- **Added by this pass:** formal Arabic and Hebrew wording of "pre-legal notice" (إنذار قبل إجراء قانوني / התראה לפני הליכים) as used in Israeli practice.

## 7. Unsure, for a native reviewer

- he: תזכורת נחרצת (firm) vs תזכורת תקיפה; תיעוד פנייה vs רישום פנייה; מעקב גבייה for the tab.
- ar: المطالبات as the tab name (readers may take it as "claims").
- ar: تذكير على مراحل as a button (noun form, matches the glossary's تذكير).

## 8. Collection file PDF and printed letter (MUT-2333, DRAFT, added by the builder)

Server strings in `server/src/collections/case-file/labels.ts`; reuse §2's words where they exist. Draft until Basel or a native reviewer approves; the disclaimer and both letters need the lawyer (MUT-2326).

| key | ar | en | he |
|---|---|---|---|
| title | ملف التحصيل | Collection file | תיק גבייה |
| business / customer / currency / printed | المصلحة · الزبون · العملة · طُبع | Business · Customer · Currency · Printed | העסק · הלקוח · מטבע · הודפס |
| debt / document / due / daysLate / outstanding / total | المبالغ المستحقة · المستند · موعد الدفع · أيام التأخير · المتبقي · المجموع | Amounts owed · Document · Due · Days late · Outstanding · Total | סכומים לתשלום · מסמך · מועד תשלום · ימי איחור · יתרה · סה״כ |
| timeline / date / how / step / noContacts | سجلّ التواصل · التاريخ · الطريقة · الخطوة · لا تواصل بعد | Contact log · Date · How · Step · No contact yet | יומן פניות · תאריך · אופן · שלב · עדיין אין פניות |
| checklist / met / missing | ما في الملف · موجود · ناقص | In the file · Yes · Missing | מה בתיק · יש · חסר |
| daysOverdue / attempts / smallClaimsCeiling | أيام منذ أقدم موعد دفع · محاولات التواصل · سقف دعاوى المبالغ الصغيرة | Days since the oldest due date · Contact attempts · Small-claims ceiling | ימים מאז מועד התשלום הראשון · ניסיונות פנייה · תקרת תביעות קטנות |
| channels | واتساب · بريد إلكتروني · نسخ · مكالمة · لقاء · رسالة · بريد مسجّل | WhatsApp · Email · Copied · Call · Meeting · Letter · Registered letter | וואטסאפ · דוא״ל · הועתק · שיחה · פגישה · מכתב · דואר רשום |
| collections.caseFile.disclaimer (lawyer) | هذا الملف ملخّص من سجلات المصلحة نفسها، أعدّته المصلحة. ليس استشارة قانونية. | A summary of the business's own records, prepared by the business. Not legal advice. | סיכום של רישומי העסק עצמו, שהכין העסק. אין בו ייעוץ משפטי. |
| letter subject / signature | الموضوع · التوقيع | Subject · Signature | הנדון · חתימה |

Letters: §1's Final and Pre-legal templates without the statement link and its line (paper), signed by the business; the pre-legal subject is «إنذار قبل اتخاذ إجراءات قانونية» / "Notice before legal action" / «התראה לפני נקיטת הליכים משפטיים».
