# Reminder copy deck (MUT-602)

Generated from the keys in `src/hosted/i18n/{ar,en}.json` (`hosted.reminders`, `rhythm`, `period`, `invite`, `backoff`, `checkin`, `mailPrefs`, `tips`) and the phone ARB files (`reminders*` keys, `mutaba3a-flutter`).
Arabic first; English written natively. Title at most 40, body at most 100 (with the longest sample values). Tone rules: `DESIGN.md` › Reminder voice.
Status: draft for Basel to sign off in a comment on MUT-602. No reminder ships before that comment.

Placeholders: `{period}` Levantine month pair, `{date}` day and month, `{day}` weekday or day number, `{since}` date, `{count}` a number (plural forms ar one/two/few/many/other, en one/other), `{oldest}` a formatted number of days (`reminders.unit.days`), `{accountant}`, `{profile}`, `{note}`.
Lock-screen notifications (`reminders.notif.*`) carry only count, period, date, day, since, oldest: never a name or an amount.

## `reminders.notif`

| Key | Arabic | English |
|---|---|---|
| reminders.notif.periodEnded.v1.title | انتهت {period} | {period} is over |
| reminders.notif.periodEnded.v1.body | one: إيصال واحد للترتيب · الموعد {date} / two: إيصالان للترتيب · الموعد {date} / few: {count} إيصالات للترتيب · الموعد {date} / many: {count} إيصالًا للترتيب · الموعد {date} / other: {count} إيصال للترتيب · الموعد {date} | 1: {count} receipt to file · due {date} / n: {count} receipts to file · due {date} |
| reminders.notif.periodEnded.v2.title | ما بقي في {period} | What’s left in {period} |
| reminders.notif.periodEnded.v2.body | one: إيصال واحد للترتيب · الموعد {date} / two: إيصالان للترتيب · الموعد {date} / few: {count} إيصالات للترتيب · الموعد {date} / many: {count} إيصالًا للترتيب · الموعد {date} / other: {count} إيصال للترتيب · الموعد {date} | 1: {count} receipt to file · due {date} / n: {count} receipts to file · due {date} |
| reminders.notif.periodEnded.v3.title | one: إيصال واحد للترتيب / two: إيصالان للترتيب / few: {count} إيصالات للترتيب / many: {count} إيصالًا للترتيب / other: {count} إيصال للترتيب | 1: {count} receipt to file / n: {count} receipts to file |
| reminders.notif.periodEnded.v3.body | انتهت {period} · الموعد {date} | {period} is over · due {date} |
| reminders.notif.periodComplete.v1.title | {period} مكتملة | {period} is complete |
| reminders.notif.periodComplete.v1.body | جاهزة للإرسال إلى محاسبك | Ready to send to your accountant |
| reminders.notif.periodComplete.v2.title | {period}: لا شيء للترتيب | {period}: nothing left to file |
| reminders.notif.periodComplete.v2.body | يمكنك إرسالها إلى محاسبك | You can send it to your accountant |
| reminders.notif.periodComplete.v3.title | {period} جاهزة للإرسال | {period} is ready to send |
| reminders.notif.periodComplete.v3.body | إلى محاسبك بلمسة | To your accountant in one tap |
| reminders.notif.periodClosing.v1.title | موعد محاسبك {day} | Due to your accountant {day} |
| reminders.notif.periodClosing.v1.body | one: {period}: إيصال واحد للترتيب / two: {period}: إيصالان للترتيب / few: {period}: {count} إيصالات للترتيب / many: {period}: {count} إيصالًا للترتيب / other: {period}: {count} إيصال للترتيب | 1: {period}: {count} receipt to file / n: {period}: {count} receipts to file |
| reminders.notif.periodClosing.v2.title | one: إيصال واحد للترتيب / two: إيصالان للترتيب / few: {count} إيصالات للترتيب / many: {count} إيصالًا للترتيب / other: {count} إيصال للترتيب | 1: {count} receipt to file / n: {count} receipts to file |
| reminders.notif.periodClosing.v2.body | موعد محاسبك {day} · {period} | Due to your accountant {day} · {period} |
| reminders.notif.periodClosing.v3.title | {day}: موعد {period} | {period} is due {day} |
| reminders.notif.periodClosing.v3.body | one: إيصال واحد للترتيب / two: إيصالان للترتيب / few: {count} إيصالات للترتيب / many: {count} إيصالًا للترتيب / other: {count} إيصال للترتيب | 1: {count} receipt to file / n: {count} receipts to file |
| reminders.notif.periodEndedFirm.v1.title | فترة {period} | Period {period} |
| reminders.notif.periodEndedFirm.v1.body | one: قيد واحد دون إيصال · الموعد {date} / two: قيدان دون إيصال · الموعد {date} / few: {count} قيود دون إيصال · الموعد {date} / many: {count} قيدًا دون إيصال · الموعد {date} / other: {count} قيد دون إيصال · الموعد {date} | 1: {count} entry without a receipt · due {date} / n: {count} entries without a receipt · due {date} |
| reminders.notif.periodEndedFirm.v2.title | one: قيد واحد دون إيصال / two: قيدان دون إيصال / few: {count} قيود دون إيصال / many: {count} قيدًا دون إيصال / other: {count} قيد دون إيصال | 1: {count} entry without a receipt / n: {count} entries without a receipt |
| reminders.notif.periodEndedFirm.v2.body | فترة {period} · الموعد {date} | Period {period} · due {date} |
| reminders.notif.periodClosingFirm.v1.title | {period} تنتهي {day} | Period {period} ends {day} |
| reminders.notif.periodClosingFirm.v1.body | one: قيد واحد دون إيصال / two: قيدان دون إيصال / few: {count} قيود دون إيصال / many: {count} قيدًا دون إيصال / other: {count} قيد دون إيصال | 1: {count} entry without a receipt / n: {count} entries without a receipt |
| reminders.notif.periodClosingFirm.v2.title | one: قيد واحد دون إيصال / two: قيدان دون إيصال / few: {count} قيود دون إيصال / many: {count} قيدًا دون إيصال / other: {count} قيد دون إيصال | 1: {count} entry without a receipt / n: {count} entries without a receipt |
| reminders.notif.periodClosingFirm.v2.body | موعد {period}: {date} | {period} is due {date} |
| reminders.notif.periodMulti.v1.title | one: فترة واحدة هذا الأسبوع / two: فترتان هذا الأسبوع / few: {count} فترات هذا الأسبوع / many: {count} فترةً هذا الأسبوع / other: {count} فترة هذا الأسبوع | 1: {count} period this week / n: {count} periods this week |
| reminders.notif.periodMulti.v1.body | للترتيب في أكثر من ملف | To file in more than one profile |
| reminders.notif.periodMulti.v2.title | أكثر من ملف بانتظارك | More than one profile to look at |
| reminders.notif.periodMulti.v2.body | one: فترة واحدة هذا الأسبوع / two: فترتان هذا الأسبوع / few: {count} فترات هذا الأسبوع / many: {count} فترةً هذا الأسبوع / other: {count} فترة هذا الأسبوع | 1: {count} period this week / n: {count} periods this week |
| reminders.notif.periodStale.v1.title | الموعد {date} | Due {date} |
| reminders.notif.periodStale.v1.body | {period} · ألقِ نظرة على ما بقي | {period} · Take a look at what’s left |
| reminders.notif.periodStale.v2.title | موعد محاسبك {date} | Due to your accountant {date} |
| reminders.notif.periodStale.v2.body | {period} · راجع ما بقي للترتيب | {period} · Check what’s left to file |
| reminders.notif.periodStale.v3.title | اقترب موعد محاسبك | Your accountant’s date is near |
| reminders.notif.periodStale.v3.body | {period} · {date} | {period} · {date} |
| reminders.notif.receiptsRead.v1.title | one: إيصال واحد للمراجعة / two: إيصالان للمراجعة / few: {count} إيصالات للمراجعة / many: {count} إيصالًا للمراجعة / other: {count} إيصال للمراجعة | 1: {count} receipt to check / n: {count} receipts to check |
| reminders.notif.receiptsRead.v1.body | المبلغ والتاريخ معبّآن | Amount and date are filled in |
| reminders.notif.receiptsRead.v2.title | one: إيصال واحد بانتظار المراجعة / two: إيصالان بانتظار المراجعة / few: {count} إيصالات بانتظار المراجعة / many: {count} إيصالًا بانتظار المراجعة / other: {count} إيصال بانتظار المراجعة | 1: {count} receipt waiting for a check / n: {count} receipts waiting for a check |
| reminders.notif.receiptsRead.v2.body | مراجعة سريعة وتُحفظ | A quick check and they’re filed |
| reminders.notif.receiptsRead.v3.title | إيصالات قُرئت | Receipts read |
| reminders.notif.receiptsRead.v3.body | one: إيصال واحد للمراجعة / two: إيصالان للمراجعة / few: {count} إيصالات للمراجعة / many: {count} إيصالًا للمراجعة / other: {count} إيصال للمراجعة | 1: {count} receipt to check / n: {count} receipts to check |
| reminders.notif.bankTexts.v1.title | one: دفعة واحدة بالبطاقة بلا ترتيب / two: دفعتان بالبطاقة بلا ترتيب / few: {count} دفعات بالبطاقة بلا ترتيب / many: {count} دفعةً بالبطاقة بلا ترتيب / other: {count} دفعة بالبطاقة بلا ترتيب | 1: {count} card payment not sorted / n: {count} card payments not sorted |
| reminders.notif.bankTexts.v1.body | من رسائل البنك التي شاركتها | From the bank texts you shared |
| reminders.notif.bankTexts.v2.title | one: دفعة واحدة بالبطاقة للترتيب / two: دفعتان بالبطاقة للترتيب / few: {count} دفعات بالبطاقة للترتيب / many: {count} دفعةً بالبطاقة للترتيب / other: {count} دفعة بالبطاقة للترتيب | 1: {count} card payment to sort / n: {count} card payments to sort |
| reminders.notif.bankTexts.v2.body | تفاصيلها ما زالت حاضرة | The details are still fresh |
| reminders.notif.bankTexts.v3.title | دفعات من رسائل البنك | Payments from bank texts |
| reminders.notif.bankTexts.v3.body | one: دفعة واحدة بالبطاقة بانتظار الترتيب / two: دفعتان بالبطاقة بانتظار الترتيب / few: {count} دفعات بالبطاقة بانتظار الترتيب / many: {count} دفعةً بالبطاقة بانتظار الترتيب / other: {count} دفعة بالبطاقة بانتظار الترتيب | 1: {count} card payment waiting to be sorted / n: {count} card payments waiting to be sorted |
| reminders.notif.quietStretch.v1.title | لا مصروفات منذ {since} | Nothing logged since {since} |
| reminders.notif.quietStretch.v1.body | صورة الإيصال تكفي | A receipt photo is enough |
| reminders.notif.quietStretch.v2.title | آخر تسجيل في {since} | Last entry: {since} |
| reminders.notif.quietStretch.v2.body | تكفي صورة إيصال لأي دفعة للعمل | A receipt photo covers any work payment |
| reminders.notif.quietStretch.v3.title | أي دفعة للعمل منذ {since}؟ | Any work payments since {since}? |
| reminders.notif.quietStretch.v3.body | تكفي صورة الإيصال | A receipt photo is enough |
| reminders.notif.moneyOwed.v1.title | one: المستحق: عميل واحد بعد موعد الدفع / two: المستحق: عميلان بعد موعد الدفع / few: المستحق: {count} عملاء بعد موعد الدفع / many: المستحق: {count} عميلًا بعد موعد الدفع / other: المستحق: {count} عميل بعد موعد الدفع | 1: Owed: {count} client past due / n: Owed: {count} clients past due |
| reminders.notif.moneyOwed.v1.body | التفاصيل في المستحق | Details are in Owed |
| reminders.notif.moneyOwed.v2.title | one: عميل واحد بعد موعد الدفع / two: عميلان بعد موعد الدفع / few: {count} عملاء بعد موعد الدفع / many: {count} عميلًا بعد موعد الدفع / other: {count} عميل بعد موعد الدفع | 1: {count} client past due / n: {count} clients past due |
| reminders.notif.moneyOwed.v2.body | أقدمها منذ {oldest} | The oldest is {oldest} late |
| reminders.notif.moneyOwed.v3.title | مستحقات بانتظار التحصيل | Owed, waiting to be collected |
| reminders.notif.moneyOwed.v3.body | one: عميل واحد بعد موعد الدفع / two: عميلان بعد موعد الدفع / few: {count} عملاء بعد موعد الدفع / many: {count} عميلًا بعد موعد الدفع / other: {count} عميل بعد موعد الدفع | 1: {count} client past due / n: {count} clients past due |
| reminders.notif.accountantAccepted.v1.title | قبل محاسبك الدعوة | Your accountant accepted |
| reminders.notif.accountantAccepted.v1.body | يرى الآن هذا الملف دون تعديل | They see this profile read-only |
| reminders.notif.accountantAccepted.v2.title | انضم محاسبك | Your accountant joined |
| reminders.notif.accountantAccepted.v2.body | اطّلاع فقط، والإلغاء من «المشاركة» | Read-only. Remove access in Sharing |
| reminders.notif.accountantAccepted.v3.title | قُبلت الدعوة | Invite accepted |
| reminders.notif.accountantAccepted.v3.body | يطّلع محاسبك على هذا الملف | Your accountant can view this profile |
| reminders.notif.accountantAsks.v1.title | محاسبك يطلب إيصالات | Your accountant asks for receipts |
| reminders.notif.accountantAsks.v1.body | {period} | {period} |
| reminders.notif.accountantAsks.v2.title | طلب من محاسبك · {period} | A request from your accountant · {period} |
| reminders.notif.accountantAsks.v2.body | الإيصالات المطلوبة: {count} | Receipts asked for: {count} |
| reminders.notif.accountantAsks.v3.title | إيصالات {period} | Receipts for {period} |
| reminders.notif.accountantAsks.v3.body | المطلوب: {count} | Asked for: {count} |
| reminders.notif.dailyCheckin.v1.title | شيء للتسجيل من اليوم؟ | Anything to log from today? |
| reminders.notif.dailyCheckin.v1.body | صورة الإيصال تكفي | A receipt photo is enough |
| reminders.notif.dailyCheckin.v2.title | دفعت شيئًا للعمل اليوم؟ | Paid for anything for work today? |
| reminders.notif.dailyCheckin.v2.body | سجّله الآن والإيصال بين يديك | Log it while the receipt is at hand |
| reminders.notif.dailyCheckin.v3.title | دقيقة لدفاتر اليوم | A minute for today’s books |
| reminders.notif.dailyCheckin.v3.body | شيء للتسجيل أم لا شيء اليوم؟ | Something to log, or nothing today? |
| reminders.notif.appLock.v1.title | متابعة | MTB3A |
| reminders.notif.appLock.v1.body | تذكير بخصوص دفاترك | A reminder about your books |
| reminders.notif.appLock.v2.title | متابعة | MTB3A |
| reminders.notif.appLock.v2.body | شيء بانتظارك في دفاترك | Something is waiting in your books |
| reminders.notif.streak.v1.title | one: يوم واحد متتالٍ / two: يومان متتاليان / few: {count} أيام متتالية / many: {count} يومًا متتاليًا / other: {count} يوم متتالٍ | 1: {count} day in a row / n: {count} days in a row |
| reminders.notif.streak.v1.body | سجّل اليوم لتستمر السلسلة | Log today to continue it |
| reminders.notif.streak.v2.title | سلسلة تسجيلك | Your logging streak |
| reminders.notif.streak.v2.body | one: يوم واحد · صورة إيصال تكفي لتستمر / two: يومان · صورة إيصال تكفي لتستمر / few: {count} أيام · صورة إيصال تكفي لتستمر / many: {count} يومًا · صورة إيصال تكفي لتستمر / other: {count} يوم · صورة إيصال تكفي لتستمر | 1: {count} day · A receipt photo continues it / n: {count} days · A receipt photo continues it |
| reminders.notif.streak.v3.title | سجّل شيئًا اليوم | Log something today |
| reminders.notif.streak.v3.body | تستمر السلسلة بتسجيل واحد | One entry continues your streak |
| reminders.notif.actions.log | سجّل | Log |
| reminders.notif.actions.nothingToday | لا شيء اليوم | Nothing today |
| reminders.notif.actions.later | لاحقًا اليوم | Later today |
| reminders.notif.actions.fewer | أقل من هذا | Fewer like this |
| reminders.notif.actions.off | أوقفه | Turn off |

## `reminders.ask`

| Key | Arabic | English |
|---|---|---|
| reminders.ask.title | تذكير قبل يوم {day}؟ | A heads-up before the {day}? |
| reminders.ask.body | عند انتهاء الفترة إن بقي شيء للترتيب | When a period ends and something is left to file |
| reminders.ask.yes | ذكّرني | Remind me |
| reminders.ask.notNow | ليس الآن | Not now |

## `reminders.unit`

| Key | Arabic | English |
|---|---|---|
| reminders.unit.days | one: يوم واحد / two: يومان / few: {count} أيام / many: {count} يومًا / other: {count} يوم | 1: {count} day / n: {count} days |

## `rhythm`

| Key | Arabic | English |
|---|---|---|
| rhythm.title | كل كم يحتاج محاسبك سجلاتك؟ | How often does your accountant need it? |
| rhythm.monthly | كل شهر | Every month |
| rhythm.bimonthly | كل شهرين | Every two months |
| rhythm.yearly | مرة في السنة | Once a year |
| rhythm.unsure | لست متأكدًا | Not sure |
| rhythm.day | بحلول أي يوم من الشهر التالي؟ | By which day of the next month? |
| rhythm.save | احفظ | Save |
| rhythm.later | لاحقًا | Later |
| rhythm.row | موعد المحاسب | Accountant’s schedule |
| rhythm.value | {rhythm} · بحلول {day} | {rhythm} · by the {day} |
| rhythm.setBy | حدّده {accountant} | Set by {accountant} |
| rhythm.accountant | محاسبك | your accountant |
| rhythm.saveFailed | تعذّر الحفظ. حاول مرة أخرى. | Couldn’t save. Try again. |

## `period`

| Key | Arabic | English |
|---|---|---|
| period.closing.title | {period} تنتهي {day} | {period} ends {day} |
| period.closing.body | one: إيصال واحد للترتيب / two: إيصالان للترتيب / few: {count} إيصالات للترتيب / many: {count} إيصالًا للترتيب / other: {count} إيصال للترتيب | 1: {count} receipt to file / n: {count} receipts to file |
| period.ended.title | انتهت {period} | {period} is over |
| period.ended.body | one: إيصال واحد للترتيب · الموعد {date} / two: إيصالان للترتيب · الموعد {date} / few: {count} إيصالات للترتيب · الموعد {date} / many: {count} إيصالًا للترتيب · الموعد {date} / other: {count} إيصال للترتيب · الموعد {date} | 1: {count} receipt to file · due {date} / n: {count} receipts to file · due {date} |
| period.complete.title | {period} مكتملة | {period} is complete |
| period.complete.body | one: مصروف واحد · بإيصال: {withReceipt} / two: مصروفان · بإيصال: {withReceipt} / few: {count} مصاريف · بإيصال: {withReceipt} / many: {count} مصروفًا · بإيصال: {withReceipt} / other: {count} مصروف · بإيصال: {withReceipt} | 1: {count} expense · with receipt: {withReceipt} / n: {count} expenses · with receipt: {withReceipt} |
| period.sent.title | أُرسلت إلى {accountant} | Sent to {accountant} |
| period.sent.body | بانتظار المحاسب | Waiting for your accountant |
| period.confirmed.title | {period} مؤكَّدة | {period} is confirmed |
| period.confirmed.body | أكّدها {accountant} | Confirmed by {accountant} |
| period.asks.title | {accountant} يطلب إيصالات | {accountant} asks for receipts |
| period.asks.body | one: إيصال واحد · {period} / two: إيصالان · {period} / few: {count} إيصالات · {period} / many: {count} إيصالًا · {period} / other: {count} إيصال · {period} | 1: {count} receipt · {period} / n: {count} receipts · {period} |
| period.asks.note | «{note}» | “{note}” |
| period.stale.title | الموعد {date} | Due {date} |
| period.stale.body | {period} · ألقِ نظرة على ما بقي | {period} · Take a look at what’s left |
| period.firm.title | فترة {period} | Period {period} |
| period.firm.body | one: قيد واحد دون إيصال · الموعد {date} / two: قيدان دون إيصال · الموعد {date} / few: {count} قيود دون إيصال · الموعد {date} / many: {count} قيدًا دون إيصال · الموعد {date} / other: {count} قيد دون إيصال · الموعد {date} | 1: {count} entry without a receipt · due {date} / n: {count} entries without a receipt · due {date} |
| period.action.file | رتّب ما بقي | File what’s left |
| period.action.send | أرسلها إلى محاسبك | Send to my accountant |
| period.action.sendAsIs | أرسلها كما هي | Send as it is |
| period.action.sendAgain | أرسلها مجددًا | Send again |
| period.action.dontHave | ليست عندي | I don’t have them |
| period.offline | غير متصل · سيُرسل عند الاتصال | Offline · Sends when you’re back online |
| period.failed | تعذّر الإرسال. حاول مرة أخرى. | Couldn’t send. Try again. |

## `invite`

| Key | Arabic | English |
|---|---|---|
| invite.title | دع محاسبك يرى {period} | Let your accountant see {period} |
| invite.body | اطّلاع فقط | Read-only |
| invite.action.invite | ادعُ محاسبك | Invite |
| invite.action.notNow | ليس الآن | Not now |
| invite.action.none | ليس لدي محاسب | I don’t have an accountant |
| invite.pending | بانتظار قبول {accountant} | Waiting for {accountant} to accept |
| invite.download | نزّل الفترة | Download the period |

## `backoff`

| Key | Arabic | English |
|---|---|---|
| backoff.title | هل هذه التذكيرات مفيدة؟ | Are these reminders useful? |
| backoff.keep | أبقِها | Keep |
| backoff.fewer | أقل | Fewer |
| backoff.off | أوقفها | Turn off |
| backoff.toastFewer | سنرسل أقل | Fewer from now on |
| backoff.toastOff | أُوقفت | Turned off |

## `checkin`

| Key | Arabic | English |
|---|---|---|
| checkin.sheet.title | سؤال آخر اليوم: شيء للتسجيل؟ | End of day: anything to log? |
| checkin.sheet.why | ما يُسجَّل في يومه يبقى إيصاله بين يديك | Logged the same day, the receipt is still at hand |
| checkin.sheet.on | شغّله | Turn on |
| checkin.sheet.notNow | ليس الآن | Not now |
| checkin.time | الوقت | Time |
| checkin.days | الأيام | Days |
| checkin.daysDefault | الأحد – الخميس | Sun – Thu |
| checkin.email | بالبريد أيضًا | Also by email |
| checkin.portal.title | سؤال آخر اليوم بالبريد؟ | A daily check-in by email? |
| checkin.portal.body | شيء للتسجيل من اليوم؟ | Anything to log from today? |
| checkin.portal.on | شغّله | Turn on |
| checkin.portal.notNow | ليس الآن | Not now |
| checkin.mail.subject.v1 | شيء للتسجيل من اليوم؟ | Anything to log from today? |
| checkin.mail.subject.v2 | دفعت شيئًا للعمل اليوم؟ | Paid for anything for work today? |
| checkin.mail.subject.v3 | دقيقة لدفاتر اليوم | A minute for today’s books |
| checkin.mail.lead | سجّل مصروف اليوم والإيصال بين يديك. | Log today’s expense while the receipt is at hand. |
| checkin.mail.button | سجّل مصروفًا | Log an expense |
| checkin.denied.title | الإشعارات مطفأة لـ«متابعة» | Notifications are off for MTB3A |
| checkin.denied.open | افتح الإعدادات | Open Settings |
| checkin.denied.email | أو بالبريد | Or by email |

## `reminders.settings`

| Key | Arabic | English |
|---|---|---|
| reminders.settings.page | الإشعارات | Notifications |
| reminders.settings.phoneGroup | تذكيرات الهاتف | Phone reminders |
| reminders.settings.phones | one: مفعّلة على هاتف واحد / two: مفعّلة على هاتفين / few: مفعّلة على {count} هواتف / many: مفعّلة على {count} هاتفًا / other: مفعّلة على {count} هاتف | 1: On for {count} phone / n: On for {count} phones |
| reminders.settings.noPhone | لا هاتف | No phone |
| reminders.settings.kind.periodDate | موعد المحاسب | Accountant’s date |
| reminders.settings.kind.receiptsRead | إيصالات للمراجعة | Receipts to check |
| reminders.settings.kind.bankTexts | رسائل البنك | Bank texts |
| reminders.settings.kind.quietDays | أيام بلا تسجيل | Quiet days |
| reminders.settings.kind.owed | عملاء متأخرون | Clients past due |
| reminders.settings.bestTime.label | أفضل وقت | Best time |
| reminders.settings.bestTime.learn | دع متابعة تتعلّم | Let MTB3A learn |
| reminders.settings.bestTime.morning | صباحًا | Mornings |
| reminders.settings.bestTime.afternoon | بعد الظهر | Afternoons |
| reminders.settings.bestTime.evening | مساءً | Evenings |
| reminders.settings.daysOff | أيام بلا تذكير | Days off |
| reminders.settings.emailGroup | البريد | Email |
| reminders.settings.checkinGroup | سؤال آخر اليوم | Daily check-in |
| reminders.settings.kind.streak | سلسلة التسجيل | Logging streak |
| reminders.settings.tips | نصائح | Tips |
| reminders.settings.neverAsked | الإشعارات غير مفعّلة | Notifications aren’t on |
| reminders.settings.turnOn | شغّلها | Turn on |
| reminders.settings.offline | غير متصل | Offline |
| reminders.settings.saveFailed | تعذّر الحفظ. حاول مرة أخرى. | Couldn’t save. Try again. |

## `mailPrefs`

| Key | Arabic | English |
|---|---|---|
| mailPrefs.kind.accountantNotices | إشعارات المحاسب | Accountant notices |
| mailPrefs.kind.periodNotices | الفترات | Periods |
| mailPrefs.kind.monthlySummary | الملخّص الشهري | Monthly summary |
| mailPrefs.kind.dailyCheckin | سؤال آخر اليوم | Daily check-in |
| mailPrefs.unsubscribed | أُلغي من البريد | Unsubscribed |
| mailPrefs.turnBackOn | أعِد تشغيله | Turn back on |
| mailPrefs.footer | لا أريد هذه الرسائل | Stop these emails |
| mailPrefs.accepted.subject | قبل {accountant} الدعوة | {accountant} accepted your invite |
| mailPrefs.asks.subject | {accountant} يطلب إيصالات {period} | {accountant} asks for receipts for {period} |
| mailPrefs.ready.subject | {profile} أرسل {period} | {profile} sent {period} |
| mailPrefs.ended.subject | انتهت {period} | {period} is over |
| mailPrefs.ready.lead | one: مصروف واحد · بإيصال: {withReceipt} / two: مصروفان · بإيصال: {withReceipt} / few: {count} مصاريف · بإيصال: {withReceipt} / many: {count} مصروفًا · بإيصال: {withReceipt} / other: {count} مصروف · بإيصال: {withReceipt} | 1: {count} expense · with receipt: {withReceipt} / n: {count} expenses · with receipt: {withReceipt} |
| mailPrefs.ready.button | افتح {period} | Open {period} |
| mailPrefs.asks.button | أضف الإيصالات | Add the receipts |
| mailPrefs.ended.button | رتّب ما بقي | File what’s left |
| mailPrefs.off.done | أُلغي هذا النوع من الرسائل | You won’t get these emails |

## `tips`

| Key | Arabic | English |
|---|---|---|
| tips.scan.title | احفظ الإيصال مع المصروف | Keep the receipt with the expense |
| tips.scan.body | المسح يقرأ المبلغ والتاريخ من الصورة | Scan reads the amount and date from a photo |
| tips.bankTexts.title | دفعات البطاقة بلا كتابة | Card payments, without typing |
| tips.bankTexts.body | شارك رسالة البنك مع متابعة | Share a bank text with MTB3A |
| tips.portal.title | مراجعة شهرين أسهل على شاشة كبيرة | Two months are easier on a big screen |
| tips.portal.body | دفاترك على {host} | Your books are at {host} |
| tips.widgets.title | سجّل من الشاشة الرئيسية | Log from your home screen |
| tips.widgets.body | أضف أداة متابعة، أو اطلب من سيري تسجيل مصروف | Add the MTB3A widget, or ask Siri to log an expense |
| tips.malafat.title | للعمل القانوني مكانه | Legal work has its own place |
| tips.malafat.body | Malafat تجمع الملفات والمواعيد والفوترة | Malafat keeps files, deadlines and billing together |
| tips.coOwners.title | أضف شريكًا مالكًا لهذا الملف | Add a co-owner to this profile |
| tips.coOwners.body | يرى الشريك الملف ويديره معك | A partner sees it and manages it with you |
| tips.taxAuthority.title | اربط سلطة الضرائب | Connect the Tax Authority |
| tips.taxAuthority.body | اربطها مرة واحدة ثم أصدر الفواتير من متابعة | Connect once, then issue invoices from MTB3A |
| tips.claude.title | استخدم متابعة من Claude | Use MTB3A from Claude |
| tips.claude.body | اربط Claude واسأل عن دفاترك | Connect Claude to ask about your books |
| tips.invoicing.title | أصدر أول فاتورة | Issue your first invoice |
| tips.invoicing.body | الفوترة جاهزة لديك | Invoicing is set up and ready |
| tips.showMe | أرني كيف | Show me how |
| tips.notNow | ليس الآن | Not now |

## Added 2026-12-03 (Basel, via the inbox: "add copy to the deck, then build")

- **Streak reminder** (MUT-608, opt-in, Personal profiles, evening): `reminders.notif.streak.v1..v3` above. States the count and offers one action; no "ends tonight", no loss framing. `v3` is the count-free variant (stale counts, App Lock off).
- **Six more feature prompts** (MUT-611): `tips.widgets|malafat|coOwners|taxAuthority|claude|invoicing`. Banner copy and monthly tip notification are the same strings: the notification takes `tips.<id>.title` and `tips.<id>.body`; with App Lock on it is the generic App Lock line.
- **Tips switch** label: `reminders.settings.tips`; the streak switch: `reminders.settings.kind.streak`.
- **Accountant accepted** (Basel's rule, 2026-12-03): the lock screen never names the profile; `reminders.notif.accountantAccepted.*` carries no `{profile}`. The profile name appears only in-app.
- Hebrew for the portal dictionary is written (`he.json` needs parity) and is a draft for a native read; the phone has no Hebrew reminder copy yet (`app_he.arb` pending).
