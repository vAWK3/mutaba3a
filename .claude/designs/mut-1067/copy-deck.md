# MUT-1067 Receipts by email: copy deck (ar / en / he), alternative B

ux-architect, 2026-12-02. **B picked by Basel; refined.**

Style:
- Minimal copy: only what a person needs to act.
- Arabic is formal MSA, never dialect.
- Hebrew is formal and gender-neutral (action nouns on buttons, plural imperative), per the glossary (mini-crm `docs/i18n/he-glossary.md`, MUT-683).
- Dates use `getLocale` with Levantine months in Arabic («1 كانون الثاني»).
- Brand in email: «متابعة» (ar), MTB3A (en, he).

**Cap numbers never appear as literals.** Counts are `{used}` / `{cap}` / `{n}`; limits like the address maximum are `{max}`; sizes are `{mb}`. Caps are plan-limit data: Solo 50 / Business 200 / Firm 1000 today, editable without code.

**Words this deck avoids, and why:**
- «مُسجَّل / سُجِّل / يُسجَّل» for arrival or hold: Filed already means *approved* (`receiptsStatusFiled`).
- «خطة / باقة», «תוכנית / חבילה» for a plan: glossary and ADR-379 use «برنامج الاشتراك» / «מסלול».
- «ביטול» for Undo: the glossary uses «ביטול פעולה».
- «ניסיון חוזר» for Try again: the glossary uses «נסו שוב».

Marks:
- **[n]** = needs a native check.
- **[reuse]** = existing key, unchanged.
- **[new in B]** = added by the refinement.
- **[changed]** = wording changed from the A/B/C draft.

Keys are suggestions (phone `app_*.arb` camelCase `emailIn*`; portal `hosted.emailIn.*`).

---

## 1. Strip, card, sheet

| Key | ar | en | he |
|---|---|---|---|
| emailInTitle | الإيصالات بالبريد [n] | Receipts by email | קבלות במייל |
| emailInFeatureLine (card title) | أعِد توجيهها، والباقي علينا. | Just forward. | פשוט מעבירים. |
| emailInAddressLabel | عنوان الإيصالات [n] | Receipts address | הכתובת לקבלות [n] |
| emailInCopy | نسخ | Copy | העתקה |
| emailInCopied | نُسخ | Copied | הועתק |
| emailInSaveContact (phone, iPad) | احفظه في جهات الاتصال | Save as contact | שמירה באנשי הקשר |
| emailInContactName (vCard) | إيصالات متابعة | MTB3A receipts | קבלות MTB3A |
| emailInLandsIn (card only) | يصل إلى «للمراجعة». | Lands in To review. | מגיע ל«לבדיקה». |
| emailInCount | {used} من {cap} هذا الشهر | {used} of {cap} this month | {used} מתוך {cap} החודש |
| emailInLastReceived | آخر رسالة {date} | Last received {date} | התקבל לאחרונה {date} |
| emailInStripA11y (a11y, one element) | الإيصالات بالبريد، {line}، فتح | Receipts by email, {line}, open | קבלות במייל, {line}, פתיחה |
| emailInCardClose (a11y, ×) | إغلاق | Close | סגירה |
| emailInFromEmailMenu (Capture add menu) | من البريد | From email | מהמייל |

`emailInLandsIn` appears only on the first-run card. It is the outcome promise people need before their first forward (research §3), and it never repeats elsewhere.

## 2. Cap and hold (Basel: held, files itself on the 1st or after an upgrade)

| Key | ar | en | he |
|---|---|---|---|
| emailInAtCap [changed] | اكتمل حدّ هذا الشهر | This month's limit is reached | המכסה החודשית נוצלה [n] |
| emailInHeldCount [new in B] | {n} بالانتظار حتى {date} | {n} held until {date} | {n} ממתינים עד {date} |
| outcome.held [new in B] | بالانتظار حتى {date} | Held until {date} | ממתין עד {date} |
| outcome.heldEnded [new in B] | لم يُضَف · انتهت مدة الانتظار | Not added · Hold ended | לא נוסף · תקופת ההמתנה הסתיימה [n] |
| emailInHeldFiled (mint strip) [new in B] | وصلت الرسائل المنتظرة إلى «للمراجعة» · {n} | Held emails are in To review · {n} | המיילים שהמתינו נמצאים ב«לבדיקה» · {n} |
| emailInSeePlans | اطّلع على برامج الاشتراك [reuse portal seePlans] | See plans [reuse] | צפייה במסלולים |

- `{date}` is the 1st of next month («1 كانون الثاني»).
- `outcome.partial` (§5) combines with `outcome.held`: «2 من 3 · بالانتظار حتى 1 كانون الثاني».
- Basel's own example was «يُسجَّل في 1 كانون الثاني». It is replaced because «مُسجَّل» means approved in Receipts (see header).

## 3. Starter (one settings row, nothing else)

| Key | ar | en | he |
|---|---|---|---|
| emailInTitle | (as §1) | | |
| emailInPaidOnly [changed] | في برامج الاشتراك المدفوعة | On paid plans | במסלולים בתשלום |
| emailInSeePlans | (as §2) | | |

## 4. Your addresses

| Key | ar | en | he |
|---|---|---|---|
| emailInSenders | عناوينك | Your addresses | הכתובות שלכם |
| emailInSendersFor (accountant, *Q-B2 pending*) [new in B] | عناوين «{profile}» | Addresses for {profile} | כתובות עבור «{profile}» |
| emailInAccountEmail | بريد الحساب | Account email | המייל של החשבון |
| emailInVerified | موثَّق [n] | Verified | מאומתת |
| emailInPending | بانتظار التأكيد | Waiting for confirmation | ממתינה לאישור |
| emailInExpired | انتهت صلاحية الرابط | Link expired | פג תוקף הקישור |
| emailInPaused | متوقّف | Paused | מושהית |
| emailInPausedReadOnly | «{profile}» للقراءة فقط | {profile} is read-only | «{profile}» לקריאה בלבד |
| emailInPausedNoAccess | لا وصول إلى «{profile}» | No access to {profile} | אין גישה ל«{profile}» |
| emailInChooseProfile | اختر ملفًا | Choose a profile | בחירת פרופיל |
| emailInProfile | الملف [reuse receiptsProfile] | Profile | פרופיל |
| emailInAddedBy | أضافه {name} [n: gender-neutral «أُضيف بواسطة {name}»] | Added by {name} | נוספה על ידי {name} |
| emailInResend | أعِد إرسال الرابط | Resend link | שליחה חוזרת של הקישור |
| emailInResendLimited | حاول بعد قليل | Try again shortly | נסו שוב בעוד רגע [changed] |
| emailInRemove | إزالة | Remove | הסרה |
| emailInRemoved | أُزيل {email} | {email} removed | {email} הוסרה |
| emailInUndo | تراجع [reuse captureUndo] | Undo | ביטול פעולה [reuse captureUndo] [changed] |
| emailInOn (a11y, switch) | استقبال من {email} | Receive from {email} | קבלה מ-{email} |

## 5. Add an address (pushed inside the sheet)

| Key | ar | en | he |
|---|---|---|---|
| emailInAdd | أضف عنوانًا | Add address | הוספת כתובת |
| emailInEmailField | البريد الإلكتروني | Email | מייל |
| emailInSendLink | أرسِل الرابط | Send link | שליחת קישור |
| emailInSending [new in B] | جارٍ الإرسال… | Sending… | בשליחה… |
| emailInLinkSent | أُرسل الرابط إلى {email} | Link sent to {email} | הקישור נשלח אל {email} |
| emailInInvalid | تحقّق من العنوان. | Check the address. | יש לבדוק את הכתובת. |
| emailInAlreadyListed | موجود في قائمتك. | Already on your list. | כבר ברשימה. |
| emailInSendFailed [changed] | تعذّر الإرسال. | Couldn't send. | השליחה נכשלה. |
| emailInMaxSenders [new in B] | {max} عناوين كحدّ أقصى [n: number agreement for {max} ≥ 11] | Up to {max} addresses | עד {max} כתובות |
| emailInBack | رجوع [reuse] | Back | חזרה |
| emailInOffline | أنت غير متصل. [reuse receiptsOffline] | You're offline. | אין חיבור לאינטרנט. |

`emailInSendFailed` is paired with the toast action `emailInRetry` (§10), so it no longer repeats "Try again".

## 6. Recent emails (history)

| Key | ar | en | he |
|---|---|---|---|
| emailInRecent | آخر الرسائل | Recent emails | מיילים אחרונים |
| emailInRecentEmpty | لا رسائل بعد. | No emails yet. | עדיין לא התקבלו מיילים. |
| emailInUpdatedAt (offline) | آخر تحديث {time} | Updated {time} | עודכן {time} |
| emailInAutoTag [new in B] | تلقائي | Automatic | אוטומטי |
| outcome.toReview | للمراجعة [reuse] | To review | לבדיקה |
| outcome.duplicate | موجود مسبقًا | Already here | כבר קיימת |
| outcome.held | (§2) | | |
| outcome.heldEnded | (§2) | | |
| outcome.notReceipt | ليس إيصالًا · {reason} | Not a receipt · {reason} | לא קבלה · {reason} |
| reason.shipping | تحديث شحن | Shipping update | עדכון משלוח |
| reason.refund | استرداد | Refund | החזר [changed: glossary] |
| reason.cancel | إلغاء | Cancellation | ביטול הזמנה |
| outcome.noReceipt | لا إيصال فيها | No receipt in it | לא נמצאה קבלה |
| outcome.notAddedPending [changed] | لم يُضَف · أكِّد {email} أولًا | Not added · Confirm {email} first | לא נוסף · יש לאשר קודם את {email} |
| outcome.notAddedReadOnly [changed] | لم يُضَف · الملف للقراءة فقط | Not added · The profile is read-only | לא נוסף · הפרופיל לקריאה בלבד |
| outcome.tooLarge | الملف أكبر من {mb} م.ب [n] | File over {mb} MB | קובץ מעל {mb}MB |
| outcome.partial | {n} من {total} · {outcome} | {n} of {total} · {outcome} | {n} מתוך {total} · {outcome} |

## 7. Receipts list, review, original email

| Key | ar | en | he |
|---|---|---|---|
| receiptSourceEmail | من البريد | From email | מהמייל |
| receiptFromLine | من البريد · {sender} · {date} | From email · {sender} · {date} | מהמייל · {sender} · {date} |
| receiptOriginalEmail | الرسالة الأصلية | Original email | המייל המקורי |
| receiptAttachmentOf | {n} من {total} من هذه الرسالة | {n} of {total} from this email | {n} מתוך {total} מהמייל הזה |
| receiptAttachmentPrev / Next (a11y) | السابق / التالي | Previous / Next | הקודם / הבא |
| receiptOriginalBack | رجوع [reuse] | Back | חזרה |
| receiptOriginalOffline | اتصل بالإنترنت لفتح هذا الإيصال. [reuse receiptViewerNotOnPhone] | (existing) | (existing) |
| receiptsRowSemantics (a11y, extended) | {vendor}، {amount}، {date}، {status}، من البريد | {vendor}, {amount}, {date}, {status}, from email | {vendor}, {amount}, {date}, {status}, מהמייל |

## 8. Automatic forward and Gmail confirmation

| Key | ar | en | he |
|---|---|---|---|
| emailInAuto | إعادة توجيه تلقائية | Forward automatically | העברה אוטומטית |
| emailInAutoGmail / Outlook | Gmail / Outlook | Gmail / Outlook | Gmail / Outlook |
| emailInGmailAsk | يطلب Gmail تأكيد إعادة التوجيه من {email} | Gmail asks to confirm forwarding from {email} | Gmail מבקש לאשר העברה מ-{email} |
| emailInGmailConfirm | أكِّد في Gmail | Confirm in Gmail | אישור ב-Gmail |
| push.gmail.title | الإيصالات بالبريد | Receipts by email | קבלות במייל |
| push.gmail.body | يطلب Gmail تأكيد إعادة التوجيه من {email} | Gmail asks to confirm forwarding from {email} | Gmail מבקש לאשר העברה מ-{email} |

The provider rows open the help page anchor (MUT-1079); there are no steps in the UI.

## 9. Emails we send

Only to verified senders or the account email; never to an unknown or unverified From.

### 9.1 Verify an address (to the address being added)
| | ar | en | he |
|---|---|---|---|
| Subject | أكِّد {email} لإيصالات متابعة | Confirm {email} for MTB3A receipts | אישור {email} לקבלות ב-MTB3A |
| Line 1 | أضاف {name} هذا العنوان لإرسال الإيصالات إلى «{profile}». | {name} added this address to send receipts to {profile}. | {name} הוסיפו את הכתובת הזו לשליחת קבלות אל «{profile}». [n: gender] |
| Line 2 [changed: 72 h, plan MUT-1072] | الرابط صالح {hours} ساعة. إن لم يكن هذا طلبك، تجاهل هذه الرسالة. | The link works for {hours} hours. Not you? Ignore this email. | הקישור בתוקף {hours} שעות. לא ביקשתם? אפשר להתעלם מהמייל. |
| Button | أكِّد العنوان | Confirm address | אישור הכתובת |

### 9.2 Address already on another account (sent instead of 9.1)
| | ar | en | he |
|---|---|---|---|
| Subject | {email} مضاف إلى حساب آخر | {email} is on another account | {email} כבר משויכת לחשבון אחר |
| Line | هذا العنوان يرسل الإيصالات إلى حساب آخر في متابعة. أزِله من هناك أولًا. | This address already sends receipts to another MTB3A account. Remove it there first. | הכתובת הזו כבר שולחת קבלות לחשבון אחר ב-MTB3A. יש להסיר אותה שם קודם. |
| Button | — | — | — |

### 9.3 Verification landing page (portal)
| State | ar | en | he |
|---|---|---|---|
| Confirming [new in B] | جارٍ التوثيق… | Confirming… | מאמתים… |
| Confirmed | تمّ التوثيق · {email} ← {profile} | Confirmed · {email} → {profile} | אומתה · {email} ← {profile} |
| Expired | انتهت صلاحية الرابط. اطلب رابطًا جديدًا من التطبيق. | This link has expired. Ask for a new one in the app. | פג תוקף הקישור. אפשר לבקש קישור חדש באפליקציה. |
| Already | هذا العنوان موثَّق. | This address is already confirmed. | הכתובת כבר אומתה. |
| Not active [new in B] | هذا الرابط لم يعد فعّالًا [reuse glossary] | This link is no longer active | הקישור הזה כבר לא פעיל |
| Failed [new in B] | تعذّر التوثيق. | Couldn't confirm. | האימות נכשל. |
| Button | فتح متابعة | Open MTB3A | פתיחת MTB3A |
| Button (failed) | حاول مجددًا | Try again | נסו שוב |

### 9.4 Cap notice (to the account email of the profile's payer; once per month) [changed: hold]
| | ar | en | he |
|---|---|---|---|
| Subject | اكتمل حدّ الإيصالات بالبريد لشهر {month} | Receipts by email: {month}'s limit is reached | קבלות במייל: המכסה של {month} נוצלה |
| Line | {used} من {cap}. ما تُعيد توجيهه الآن ينتظر حتى {date}. | {used} of {cap}. What you forward now waits until {date}. | {used} מתוך {cap}. מה שיועבר עכשיו ימתין עד {date}. |
| Button | اطّلع على برامج الاشتراك | See plans | צפייה במסלולים |

The "not filed" variant from the A/B/C draft is **removed**: Basel chose hold.

### 9.5 Not on your plan (Starter account email forwarded; once per month)
Kept as mail only; see ux.md §8 (Basel said Starter gets "one settings row and nothing else" in the UI).

| | ar | en | he |
|---|---|---|---|
| Subject | الإيصالات بالبريد في برامج الاشتراك المدفوعة [changed] | Receipts by email is on paid plans | קבלות במייל זמינות במסלולים בתשלום [changed] |
| Line | لم تُضَف الرسالة التي أعدت توجيهها. [n] | The email you forwarded wasn't added. | המייל שהועבר לא נוסף. |
| Button | اطّلع على برامج الاشتراك | See plans | צפייה במסלולים |

### 9.6 Slots in existing emails
| Email | Slot | ar | en | he |
|---|---|---|---|---|
| Welcome (paid trial) | one line + address as text | أعِد توجيه الإيصالات إلى receipts@mtb3a.com | Forward receipts to receipts@mtb3a.com | אפשר להעביר קבלות אל receipts@mtb3a.com [n] |
| Upgrade confirmed | feature line + address | أعِد توجيهها، والباقي علينا. receipts@mtb3a.com | Just forward. receipts@mtb3a.com | פשוט מעבירים. receipts@mtb3a.com |
| Header art | D3 (design brief) | | | |

## 10. Errors (shared)

| Key | ar | en | he |
|---|---|---|---|
| emailInLoadFailed | تعذّر التحميل. | Couldn't load. | הטעינה נכשלה. |
| emailInRetry [changed] | حاول مجددًا | Try again | נסו שוב |
| emailInSaveFailed | تعذّر الحفظ. [reuse receiptAiSaveFailed pattern] | Couldn't save. | השמירה נכשלה. |

## 11. Marketing slots (not translated here)

Arabic and Hebrew marketing copy is written fresh later by a native-briefed agent (memory rule).

| Slot | Picked line |
|---|---|
| Landing hero (umbrella) | en "Paid. Filed. Done." · ar «ادفع أينما شئت، ونحن نتابع.» · he «שילמתם? זה כבר בספרים.» |
| Landing feature block (email) | en "Just forward." · ar «أعِد توجيهها، والباقي علينا.» · he «פשוט מעבירים.» |
| Landing feature: supporting line | slot, to author |
| Store screenshot caption (email) | slot, to author; frame D6 |
| Store "What's new" | slot, release scribe |
| Help page title (MUT-1079) | slot; must not claim tax validity |

## 12. Removed or unused (A/C-only, or superseded)

| Key | Why |
|---|---|
| emailInEmptyLine (A) | A not picked. |
| emailInSetUp, emailInLater, emailInStep1-3, emailInWaiting, emailInArrived, emailInDone (C) | C not picked. |
| Upgrade-confirmed "Set up" button (C) | C not picked. |
| emailInGmailConfirmed «تمّ تأكيد إعادة التوجيه» | Removed: we can't see Google's confirmation; the «تلقائي» tag shows it instead. |
| outcome.overCap «تجاوز حدّ الشهر» | Replaced by outcome.held (Basel: hold). |
| outcome.notFiledPlan «لم يُسجَّل · ليس في خطتك» | Starter has no Recent emails (one settings row only). |
| Cap notice "not filed" line | Basel chose hold. |
| Every «لم يُسجَّل …» | Became «لم يُضَف …» (Filed = approved). |

## Native-check list
- **ar**:
  - «الإيصالات بالبريد» vs «إيصالات البريد»
  - «موثَّق» vs «مؤكَّد»
  - «أضافه {name}» vs «أُضيف بواسطة»
  - «م.ب»
  - «لم يُضَف» for an email (feminine «لم تُضَف» if read as «الرسالة»; the row subject is the email, so pick one form and use it everywhere)
  - «{max} عناوين» number agreement
  - «بالانتظار حتى»
- **he**:
  - «הכתובת לקבלות»
  - «המכסה החודשית נוצלה»
  - «{name} הוסיפו» vs «נוספה על ידי {name}»
  - «תקופת ההמתנה הסתיימה»
  - «אפשר להעביר קבלות אל»
  - «ממתין/ממתינים» agreement with «מייל» (masculine)

---

## Builder resolutions (MUT-1069, epic-ops builder, 2026-12-03)

Decided so MUT-1075/1076/1077/1079 build on one wording. Each is the deck's own recommendation; a native reader can still change a string (one i18n value, no code).

| Open point | Used in the build |
|---|---|
| ar «موثَّق» vs «مؤكَّد» | «موثَّق» (Verified), as the verification page uses «تمّ التوثيق». |
| ar «أضافه {name}» | «أُضيف بواسطة {name}» (gender-neutral). |
| ar «لم يُضَف» vs «لم تُضَف» | «لم يُضَف» everywhere (the row's subject is «البريد»). |
| ar «م.ب» | «ميغابايت». |
| ar «{max} عناوين» | «حتى {max} عنوانًا». |
| ar «بالانتظار حتى» | kept. |
| he strings marked [n] | kept as written; the portal has no he.json until MUT-1033, so the Hebrew column goes in with it. |
| Portal key prefix | `hosted.emailIn.*` (portal); phone `emailIn*`. |
| Portal «Sender» in the From line | The sender address is not stored (plan D4); the From line reads «من البريد · {date}» and the date is the arrival day. |

Still open for Basel / a native reader: sign-off on the deck, the [n] terms above, the Arabic and Hebrew marketing lines (slots in section 11, authored fresh later).
