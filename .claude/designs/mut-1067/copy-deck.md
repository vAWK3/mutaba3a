# MUT-1067 Receipts by email: copy deck (ar / en / he)

ux-architect, 2026-12-02. Minimal copy: only what a person needs to act. Arabic is formal MSA, Hebrew formal and gender-neutral (plural imperative / action nouns), per MUT-682. Dates use `getLocale` with Levantine months in Arabic («1 كانون الثاني»).
Brand in email: «متابعة» (ar), MTB3A (en, he), as in the existing templates.

Marks: **[n]** = needs a native check (Arabic or Hebrew speaker), **[reuse]** = existing key, unchanged.
Keys are suggestions (phone `app_*.arb` camelCase `emailIn*`; portal `hosted.emailIn.*`).

---

## 1. Settings, sheet and strip

| Key | ar | en | he |
|---|---|---|---|
| emailInTitle | الإيصالات بالبريد [n] | Receipts by email | קבלות במייל |
| emailInFeatureLine | أعِد توجيهها، والباقي علينا. | Just forward. | פשוט מעבירים. |
| emailInAddressLabel | عنوان الإيصالات [n] | Receipts address | הכתובת לקבלות [n] |
| emailInCopy | نسخ | Copy | העתקה |
| emailInCopied | نُسخ | Copied | הועתק |
| emailInSaveContact | احفظه في جهات الاتصال | Save as contact | שמירה באנשי הקשר |
| emailInContactName (vCard) | إيصالات متابعة | MTB3A receipts | קבלות MTB3A |
| emailInLandsIn | يصل إلى «للمراجعة». | Lands in To review. | מגיע ל«לבדיקה». |
| emailInCount | {used} من {cap} هذا الشهر | {used} of {cap} this month | {used} מתוך {cap} החודש |
| emailInAtCap | اكتمل حدّ هذا الشهر · يتجدّد {date} | This month's limit is reached · Resets {date} | המכסה החודשית נוצלה · מתאפסת ב-{date} [n] |
| emailInSeePlans | اطّلع على برامج الاشتراك [reuse portal] | See plans | לתוכניות |
| emailInLastReceived | آخر رسالة {time} | Last received {time} | התקבל לאחרונה {time} |
| emailInStripOpen (a11y) | الإيصالات بالبريد، فتح | Receipts by email, open | קבלות במייל, פתיחה |
| emailInFromEmailMenu (Capture add menu) | من البريد | From email | מהמייל |
| emailInPaidOnly (Starter row) | في الخطط المدفوعة | On paid plans | בתוכניות בתשלום |

`emailInLandsIn` appears only on the first-run card (A/B) or step 1 (C). It is the outcome promise people need before they forward the first time (research §3: nobody else says it), not an explanation; it never repeats elsewhere.

## 2. Your addresses

| Key | ar | en | he |
|---|---|---|---|
| emailInSenders | عناوينك | Your addresses | הכתובות שלכם |
| emailInAccountEmail | بريد الحساب | Account email | המייל של החשבון |
| emailInVerified | موثَّق [n] | Verified | מאומתת |
| emailInPending | بانتظار التأكيد | Waiting for confirmation | ממתינה לאישור |
| emailInExpired | انتهت صلاحية الرابط | Link expired | פג תוקף הקישור |
| emailInPaused | متوقّف | Paused | מושהית |
| emailInPausedReadOnly | «{profile}» للقراءة فقط | {profile} is read-only | «{profile}» לקריאה בלבד |
| emailInPausedNoAccess | لا وصول إلى «{profile}» | No access to {profile} | אין גישה ל«{profile}» |
| emailInChooseProfile | اختر ملفًا | Choose a profile | בחירת פרופיל |
| emailInProfile | الملف [reuse receiptsProfile] | Profile | פרופיל |
| emailInAddedBy | أضافه {name} [n: gender-neutral alternative «أُضيف بواسطة {name}»] | Added by {name} | נוספה על ידי {name} |
| emailInResend | أعِد إرسال الرابط | Resend link | שליחה חוזרת של הקישור |
| emailInResendLimited | حاول بعد قليل | Try again shortly | אפשר לנסות שוב בעוד רגע |
| emailInRemove | إزالة | Remove | הסרה |
| emailInRemoved | أُزيل {email} | {email} removed | {email} הוסרה |
| emailInUndo | تراجع | Undo | ביטול |
| emailInOn (a11y, switch) | استقبال من {email} | Receive from {email} | קבלה מ-{email} |

## 3. Add an address

| Key | ar | en | he |
|---|---|---|---|
| emailInAdd | أضف عنوانًا | Add address | הוספת כתובת |
| emailInEmailField | البريد الإلكتروني | Email | מייל |
| emailInSendLink | أرسِل الرابط | Send link | שליחת קישור |
| emailInLinkSent | أُرسل الرابط إلى {email} | Link sent to {email} | הקישור נשלח אל {email} |
| emailInInvalid | تحقّق من العنوان. | Check the address. | יש לבדוק את הכתובת. |
| emailInAlreadyListed | موجود في قائمتك. | Already on your list. | כבר ברשימה. |
| emailInSendFailed | تعذّر الإرسال. حاول مرة أخرى. | Couldn't send. Try again. | השליחה נכשלה. אפשר לנסות שוב. |
| emailInOffline | أنت غير متصل. [reuse receiptsOffline] | You're offline. | אין חיבור לאינטרנט. |

## 4. Recent emails (history)

| Key | ar | en | he |
|---|---|---|---|
| emailInRecent | آخر الرسائل | Recent emails | מיילים אחרונים |
| emailInRecentEmpty | لا رسائل بعد. | No emails yet. | עדיין לא התקבלו מיילים. |
| emailInUpdatedAt (offline) | آخر تحديث {time} | Updated {time} | עודכן {time} |
| outcome.toReview | للمراجعة [reuse] | To review | לבדיקה |
| outcome.duplicate | موجود مسبقًا | Already here | כבר קיימת |
| outcome.overCap | تجاوز حدّ الشهر | Over this month's limit | מעבר למכסה החודשית |
| outcome.notReceipt | ليس إيصالًا · {reason} | Not a receipt · {reason} | לא קבלה · {reason} |
| reason.shipping | تحديث شحن | Shipping update | עדכון משלוח |
| reason.refund | استرداد | Refund | החזר כספי |
| reason.cancel | إلغاء | Cancellation | ביטול הזמנה |
| outcome.noReceipt | لا إيصال فيها | No receipt in it | לא נמצאה קבלה |
| outcome.notFiledPending | لم يُسجَّل · أكِّد {email} أولًا | Not filed · Confirm {email} first | לא נשמר · יש לאשר קודם את {email} |
| outcome.notFiledReadOnly | لم يُسجَّل · الملف للقراءة فقط | Not filed · The profile is read-only | לא נשמר · הפרופיל לקריאה בלבד |
| outcome.notFiledPlan | لم يُسجَّل · ليس في خطتك | Not filed · Not on your plan | לא נשמר · לא כלול בתוכנית |
| outcome.tooLarge | ملف أكبر من 10 م.ب [n] | File over 10 MB | קובץ מעל 10MB |
| outcome.partial | {n} من {total} · {outcome} | {n} of {total} · {outcome} | {n} מתוך {total} · {outcome} |
| emailInOpenReceipt | فتح [reuse receiptsOpen] | Open | פתיחה |

"Filed" from the planner's outcome list is shown as **To review**: «مُسجَّل»/Filed already means approved (`receiptsStatusFiled`).

## 5. Receipts list and review

| Key | ar | en | he |
|---|---|---|---|
| receiptSourceEmail | من البريد | From email | מהמייל |
| receiptFromLine | من البريد · {sender} · {date} | From email · {sender} · {date} | מהמייל · {sender} · {date} |
| receiptOriginalEmail | الرسالة الأصلية | Original email | המייל המקורי |
| receiptAttachmentOf | {n} من {total} من هذه الرسالة | {n} of {total} from this email | {n} מתוך {total} מהמייל הזה |
| receiptOriginalBack | رجوع إلى الإيصال | Back to the receipt | חזרה לקבלה |
| receiptOriginalOffline | اتصل بالإنترنت لفتح هذا الإيصال. [reuse receiptViewerNotOnPhone] | — | — |
| receiptsRowSemantics (a11y, extended) | {vendor}، {amount}، {date}، {status}، من البريد | {vendor}, {amount}, {date}, {status}, from email | {vendor}, {amount}, {date}, {status}, מהמייל |

## 6. Empty states and onboarding

| Key | ar | en | he |
|---|---|---|---|
| receiptsEmptyToReview | لا شيء للمراجعة. [reuse] | Nothing to review. | אין מה לבדוק. |
| emailInEmptyLine (A) | أعِد توجيه الإيصالات إلى {address} | Forward receipts to {address} | אפשר להעביר קבלות אל {address} [n] |
| emailInCardTitle (B/C) | أعِد توجيهها، والباقي علينا. | Just forward. | פשוט מעבירים. |
| emailInSetUp (C) | إعداد | Set up | הגדרה |
| emailInLater (C) | لاحقًا | Later | אחר כך |
| emailInStep1 (C) | انسخ العنوان | Copy the address | העתקת הכתובת |
| emailInStep2 (C) | أعِد توجيه رسالة واحدة الآن | Forward one email now | העברת מייל אחד עכשיו |
| emailInStep3 (C) | إعادة توجيه تلقائية | Forward automatically | העברה אוטומטית |
| emailInWaiting (C) | بانتظار أول رسالة… | Waiting for your first email… | ממתינים למייל הראשון… |
| emailInArrived (C) | وصلت | Arrived | התקבל |
| emailInDone (C) | تمّ | Done | סיום |

## 7. Automatic forward and Gmail confirmation

| Key | ar | en | he |
|---|---|---|---|
| emailInAuto | إعادة توجيه تلقائية | Forward automatically | העברה אוטומטית |
| emailInAutoGmail | Gmail | Gmail | Gmail |
| emailInAutoOutlook | Outlook | Outlook | Outlook |
| emailInGmailAsk | يطلب Gmail تأكيد إعادة التوجيه من {email} | Gmail asks to confirm forwarding from {email} | Gmail מבקש לאשר העברה מ-{email} |
| emailInGmailConfirm | أكِّد في Gmail | Confirm in Gmail | אישור ב-Gmail |
| emailInGmailConfirmed | تمّ تأكيد إعادة التوجيه | Forwarding confirmed | ההעברה אושרה |
| push.gmail.title | الإيصالات بالبريد | Receipts by email | קבלות במייל |
| push.gmail.body | يطلب Gmail تأكيد إعادة التوجيه من {email} | Gmail asks to confirm forwarding from {email} | Gmail מבקש לאשר העברה מ-{email} |

Provider buttons open the help page anchor (MUT-1079) for that provider; no steps in the UI.

## 8. Emails we send

Only to verified senders or the account email; never to an unknown or unverified From (no backscatter).

### 8.1 Verify an address (to the address being added)
| | ar | en | he |
|---|---|---|---|
| Subject | أكِّد {email} لإيصالات متابعة | Confirm {email} for MTB3A receipts | אישור {email} לקבלות ב-MTB3A |
| Line 1 | أضاف {name} هذا العنوان لإرسال الإيصالات إلى «{profile}». | {name} added this address to send receipts to {profile}. | {name} הוסיפו את הכתובת הזו לשליחת קבלות אל «{profile}». [n: gender] |
| Line 2 | الرابط صالح 7 أيام. إن لم تكن أنت، تجاهل هذه الرسالة. [n: gender-neutral «إن لم يكن هذا طلبك»] | The link works for 7 days. Not you? Ignore this email. | הקישור בתוקף 7 ימים. לא ביקשתם? אפשר להתעלם מהמייל. |
| Button | أكِّد العنوان | Confirm address | אישור הכתובת |

### 8.2 Address already used by another account (same trigger, sent instead of 8.1)
| | ar | en | he |
|---|---|---|---|
| Subject | {email} مضاف إلى حساب آخر | {email} is on another account | {email} כבר משויכת לחשבון אחר |
| Line | هذا العنوان يرسل الإيصالات إلى حساب آخر في متابعة. أزِله من هناك أولًا. | This address already sends receipts to another MTB3A account. Remove it there first. | הכתובת הזו כבר שולחת קבלות לחשבון אחר ב-MTB3A. יש להסיר אותה שם קודם. |
| Button | — | — | — |

### 8.3 Verification landing page (portal)
| State | ar | en | he |
|---|---|---|---|
| Confirmed | تمّ التوثيق · {email} ← {profile} | Confirmed · {email} → {profile} | אומתה · {email} ← {profile} |
| Expired | انتهت صلاحية الرابط. اطلب رابطًا جديدًا من التطبيق. | This link has expired. Ask for a new one in the app. | פג תוקף הקישור. אפשר לבקש קישור חדש באפליקציה. |
| Already | هذا العنوان موثَّق. | This address is already confirmed. | הכתובת כבר אומתה. |
| Button | فتح متابعة | Open MTB3A | פתיחת MTB3A |

### 8.4 Cap notice (to the account owner of the profile; once per month)
| | ar | en | he |
|---|---|---|---|
| Subject | اكتمل حدّ الإيصالات بالبريد لشهر {month} | Receipts by email: {month}'s limit is reached | קבלות במייל: המכסה של {month} נוצלה |
| Line (Q-B1 = held) | {used} من {cap}. ما تُعيد توجيهه الآن يصل في {date}. | {used} of {cap}. What you forward now lands on {date}. | {used} מתוך {cap}. מה שיועבר עכשיו יגיע ב-{date}. |
| Line (Q-B1 = not filed) | {used} من {cap}. لن يُسجَّل ما يصل حتى {date}. | {used} of {cap}. Nothing more is filed until {date}. | {used} מתוך {cap}. עד {date} לא יישמרו קבלות נוספות. |
| Button | اطّلع على برامج الاشتراك | See plans | לתוכניות |

### 8.5 Not on your plan (Starter account email forwarded; once per month)
| | ar | en | he |
|---|---|---|---|
| Subject | الإيصالات بالبريد في الخطط المدفوعة | Receipts by email is on paid plans | קבלות במייל זמינות בתוכניות בתשלום |
| Line | لم نسجّل الرسالة التي أعدت توجيهها. [n] | The email you forwarded wasn't filed. | המייל שהועבר לא נשמר. |
| Button | اطّلع على برامج الاشتراك | See plans | לתוכניות |

### 8.6 Slots in existing emails
| Email | Slot | ar | en | he |
|---|---|---|---|---|
| Welcome (paid trial) | one line + address as text | أعِد توجيه الإيصالات إلى receipts@mtb3a.com | Forward receipts to receipts@mtb3a.com | אפשר להעביר קבלות אל receipts@mtb3a.com |
| Upgrade confirmed | feature line + address | أعِد توجيهها، والباقي علينا. receipts@mtb3a.com | Just forward. receipts@mtb3a.com | פשוט מעבירים. receipts@mtb3a.com |
| Upgrade confirmed (C only) | button | إعداد | Set up | הגדרה |
| Header art | D3 (design brief) | | | |

## 9. Errors (shared)

| Key | ar | en | he |
|---|---|---|---|
| emailInLoadFailed | تعذّر التحميل. | Couldn't load. | הטעינה נכשלה. |
| emailInRetry | أعِد المحاولة | Try again | ניסיון חוזר |
| emailInSaveFailed | تعذّر الحفظ. حاول مرة أخرى. [reuse receiptAiSaveFailed pattern] | Couldn't save. Try again. | השמירה נכשלה. אפשר לנסות שוב. |

## 10. Marketing slots (not translated here)

Arabic marketing copy is written fresh later by a native-Arabic-briefed agent (memory rule); only slots and picked lines are listed.

| Slot | Picked line |
|---|---|
| Landing hero (umbrella) | en "Paid. Filed. Done." · ar «ادفع أينما شئت، ونحن نتابع.» · he «שילמתם? זה כבר בספרים.» |
| Landing feature block (email) | en "Just forward." · ar «أعِد توجيهها، والباقي علينا.» · he «פשוט מעבירים.» |
| Landing feature block: supporting line | slot, to author |
| Store screenshot caption (email) | slot, to author; frame D6 |
| Store "What's new" | slot, release scribe |
| Help page title (MUT-1079) | slot; must not claim tax validity |

## Native-check list
- ar: «الإيصالات بالبريد» vs «إيصالات البريد» for the feature name; «موثَّق» vs «مؤكَّد» for a verified address; «أضافه {name}» (gendered) vs «أُضيف بواسطة»; «م.ب» abbreviation; «أعِد توجيه» as the imperative across Gmail/Outlook ar.
- he: «הכתובת לקבלות» (research [kn]); «המכסה החודשית נוצלה · מתאפסת ב-»; «{name} הוסיפו» (plural-neutral form for a named person reads oddly; alternative «נוספה על ידי {name}» everywhere); «אפשר להעביר קבלות אל».
