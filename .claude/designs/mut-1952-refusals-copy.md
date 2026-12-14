# MUT-1952 part 2: refusal copy deck (APPROVED, ar / en / he)

**Status: APPROVED (Basel, 2026-12-14). **Copy APPROVED by Basel, 2026-12-14** (the whole deck, including the lines added for his answers: Ask the accountant, Show original error, the option B result card). New lines a builder must add still go through arabic-copy-pass and are listed in its report.** Was: Arabic and Hebrew wait for Basel or a native reviewer; the Arabic went through `arabic-copy-pass` (MSA, glossary: Tax Authority = سلطة الضرائب, allocation number = رقم التخصيص, زبون for a business's customer). Hebrew: רשות המסים, מספר הקצאה, plural imperatives as the portal uses. English was read against `/slopmonster` (no prose, only UI lines).

Rules applied: one line on what happened, then the action; every Arabic sentence has a verb; no explainers; "Nothing was issued" only where it is true and the person needs it; the draft is always kept, so it has no line of its own (the footer's existing "The draft is kept." stays where it is). Western digits. Existing keys are reused where the sentence is already right.

Keys: `hosted.issue.refusals.<GROUP>` (portal `src/hosted/i18n/{ar,en,he}.json`); phone `issueRefusal<Group>` in `app_{ar,en,he}.arb`. `GROUP` below is the key; many codes share one.

## 1. The Tax Authority (first)

| Group (codes) | When it happens (server) | Line (ar / en / he) | Actions (ar / en / he) |
|---|---|---|---|
| `ALLOCATION_REFUSED` (`ALLOCATION_REFUSED`) | The Tax Authority answered the approval request with coded errors that are not "held" (400, codes other than 460/461). 422 `VALIDATION_FAILED`, `details.errors[{code,message,param}]`. Nothing issued. | ar: رفضت سلطة الضرائب طلب رقم التخصيص. راجِع رقم الزبون والمبالغ.<br>en: The Tax Authority refused the allocation number. Check the client's number and the amounts.<br>he: רשות המסים סירבה לתת מספר הקצאה. בדקו את מספר הלקוח ואת הסכומים. | 1. راجِع الزبون / Check the client / בדקו את הלקוח (opens the client's number)<br>2. أدخِل رقماً يدوياً / Enter a number by hand / הזנת מספר ידנית (MUT-711)<br>3. Ask for help |
| `ALLOCATION_HELD` (`ALLOCATION_HELD`) | The Tax Authority held the number (460 or 461): 409 `CONFLICT`, `details.choices` = CANCEL, CONTINUE, FURTHER_OBJECTION. Nothing issued; the held request stays open there. | ar: علّقت سلطة الضرائب رقم التخصيص. لم يصدر المستند.<br>en: The Tax Authority put the allocation number on hold. Nothing was issued.<br>he: רשות המסים עצרה את מספר ההקצאה. המסמך לא הופק. | 1. أصدِر بلا رقم / Issue without a number / הפקה ללא מספר (CONTINUE, then issue again with `withoutAllocation.heldKey`; confirm first)<br>2. أوقف الفاتورة / Cancel the invoice / ביטול החשבונית (CANCEL)<br>3. اطلب مراجعة / Ask for a review / בקשת בחינה מחדש (FURTHER_OBJECTION)<br>4. Ask for help |
| `TAX_AUTHORITY_UNAVAILABLE` (`TAX_AUTHORITY_UNAVAILABLE`) | No token answer, a network failure, a 5xx or a timeout from the Tax Authority: 502. Nothing issued; the same request may be sent again (same key, no second approval if one was already granted). | ar: لا ترد سلطة الضرائب الآن. لم يصدر المستند.<br>en: The Tax Authority isn't answering. Nothing was issued.<br>he: רשות המסים לא עונה כרגע. המסמך לא הופק. | 1. حاول مجدداً / Try again / נסו שוב (existing `hosted.issue.fx.tryAgain`)<br>2. أدخِل رقماً يدوياً / Enter a number by hand / הזנת מספר ידנית<br>3. Ask for help |
| `ALLOCATION_GRANT_NUMBER_MOVED` (`ALLOCATION_GRANT_NUMBER_MOVED`) | A retry of the same request would take another document number than the one the Tax Authority already granted a number for (another document was issued in between): 409. Nothing issued; the granted number is the operator's to settle (ADR-556). | ar: سبق أن منحت سلطة الضرائب رقماً لهذه الفاتورة بترقيم آخر. لم يصدر المستند.<br>en: A number was already granted for this invoice under another document number. Nothing was issued.<br>he: מספר הקצאה כבר ניתן לחשבונית הזו תחת מספר מסמך אחר. המסמך לא הופק. | Ask for help only (support first; the draft and the reference go with it) |
| `TAX_AUTHORITY_NOT_CONNECTED` (own line exists; also an expired or revoked connection: the token is missing or the answer is "unauthorized") | 409. | existing line, unchanged. | 1. اربط بسلطة الضرائب / Connect to the Tax Authority / חיבור לרשות המסים (starts the connect flow; the draft is kept)<br>2. أدخِل رقماً يدوياً / Enter a number by hand / הזנת מספר ידנית<br>3. Ask for help |

Held: the Tax Authority's own message (`details.message`) is not shown (it is not translated). Open question 5 in the brief.

## 2. Our own checks

| Group (codes) | When it happens | Line (ar / en / he) | Action |
|---|---|---|---|
| `LINES_COUNT` (`LINES_REQUIRED`, `TOO_MANY_LINES`) | No lines, or more than 200. | ar: أضِف بنداً واحداً إلى 200 بند.<br>en: Add 1 to 200 lines.<br>he: הוסיפו בין שורה אחת ל-200 שורות. | Go to the lines (focus) |
| `DESCRIPTION` (`DESCRIPTION_REQUIRED`, `DESCRIPTION_TOO_LONG`) | A line with no description, or over 300 characters. | ar: اكتب وصفاً لكل بند، حتى 300 حرف.<br>en: Describe every line, up to 300 characters.<br>he: כתבו תיאור לכל שורה, עד 300 תווים. | Go to the line (focus) |
| `PRICE_NEGATIVE` (`AMOUNT_INVALID`) | A negative unit price. | ar: لا يجوز أن يكون السعر أقل من صفر.<br>en: A price can't be below zero.<br>he: מחיר לא יכול להיות שלילי. | Go to the line |
| `CURRENCY` (`CURRENCY_NOT_SUPPORTED`, `CURRENCY_MISMATCH`) | A currency the rules don't issue in (foreign currency off for this profile). | ar: تصدر المستندات بالشيكل فقط.<br>en: Documents are issued in shekels only.<br>he: מסמכים מופקים בשקלים בלבד. | Change to shekels |
| `FX_RATE_FORMAT` (`FX_RATE_INVALID`) | The person's own rate: not above 0, or more than 6 digits before the point or 4 after. | ar: أدخِل سعراً أكبر من صفر، بأربع خانات عشرية على الأكثر.<br>en: Enter a rate above 0 with at most 4 decimals.<br>he: הזינו שער גדול מאפס, עם עד 4 ספרות אחרי הנקודה. | Edit the rate (opens the rate row) |
| `CHEQUE_DETAILS` (`CHEQUE_DETAILS_REQUIRED`) | A receipt for a cheque without its number, bank, branch and date. | ar: أضِف رقم الشيك ومصرفه وفرعه وتاريخه.<br>en: Add the cheque's number, bank, branch and date.<br>he: הוסיפו את מספר השיק, הבנק, הסניף והתאריך. | Go to the cheque fields |
| `PAID_BY` (`REFERENCE_REQUIRED`) | Paid by "Other" without saying how. | ar: اذكر طريقة الدفع، مثل Bit.<br>en: Say how it was paid, for example Bit.<br>he: ציינו איך שולם, למשל Bit. | Go to the field |
| `VAT_ID` (`VAT_ID_INVALID`) | The business's own number fails the check (setup route). | ar: هذا ليس رقماً ضريبياً أو رقم شركة صالحاً.<br>en: That isn't a valid VAT or company number.<br>he: זה אינו מספר עוסק או מספר חברה תקין. | Open the invoicing setup (existing `hosted.issue.openSetup`) |

## 3. Codes the person cannot cause from the drawer (envelope and rules the form never sends)

They get **one line plus Ask for help**; they are listed so the map test knows them. The key is `NOT_ISSUED`.

| Group | Codes | Why the UI can't cause it | Line (ar / en / he) | Actions |
|---|---|---|---|---|
| `NOT_ISSUED` | `FEATURE_OFF`, `FIELD_NOT_ALLOWED_FOR_TYPE`, `PAID_PART_NOT_ALLOWED`, `PAYMENT_OR_PAYMENTS`, `FX_RATE_NOT_APPLICABLE`, `FX_RATE_FIXED_BY_ORIGINAL`, `VAT_TREATMENT_NOT_APPLICABLE`, `VAT_TREATMENT_FIXED_BY_ORIGINAL`, `COUNTRY_LOCKED`, `JURISDICTION_NOT_LIVE`, `VALIDATION_FAILED`, `CONFLICT`, `NOT_FOUND`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `INSUFFICIENT_SCOPE` | The form only sends what the rules allow (a field hidden for the type, a flag-gated field, a rate for a base-currency document, the setup's country and number are set on the setup page, headers are the client's). A hit means a client bug, a stale app or a flag out of step. | ar: لم يصدر المستند.<br>en: The document wasn't issued.<br>he: המסמך לא הופק. | Ask for help (+ the reference) |

## 4. The session, the server and the network

| Group (codes) | When it happens | Line (ar / en / he) | Actions |
|---|---|---|---|
| `SESSION` (`UNAUTHENTICATED`, `SESSION_EXPIRED`) | The session ended while the drawer was open. | ar: انتهت جلستك. سجّل الدخول من جديد.<br>en: Your session ended. Sign in again.<br>he: ההתחברות פגה. התחברו שוב. | Sign in (existing `hosted.auth.submit`); no Ask (signed out); the draft stays |
| `ROLE` (`READ_ONLY_PROFILE` with reason ROLE) | The person's role on the profile doesn't issue. | ar: دورك في هذا الملف لا يتيح إصدار المستندات.<br>en: Your role on this profile doesn't issue documents.<br>he: התפקיד שלך בפרופיל הזה אינו מאפשר להפיק מסמכים. | Ask for help |
| `PERIOD_CLOSED` (`PERIOD_CLOSED`) | The document's date falls in a closed month (409, `details.month`). | ar: شهر {month} مُغلق. اختر تاريخاً لاحقاً.<br>en: {month} is closed. Choose a later date.<br>he: {month} סגור. בחרו תאריך מאוחר יותר. | Change the date (focus). Month through `getLocale` (Levantine). |
| `RATE_LIMITED` (`RATE_LIMITED`) | Too many requests (429, Retry-After). | ar: محاولات كثيرة. حاول بعد {seconds} ثانية.<br>en: Too many attempts. Try again in {seconds} s.<br>he: יותר מדי ניסיונות. נסו שוב בעוד {seconds} שניות. | Try again (enabled when the wait ends) |
| `IN_PROGRESS` (`OPERATION_IN_PROGRESS`) | The same request is still running. | ar: المستند قيد الإصدار. لن يصدر مرتين.<br>en: The document is being issued. It won't be issued twice.<br>he: המסמך בהפקה. הוא לא יופק פעמיים. | Try again (same key shows the result) |
| `SERVER` (`INTERNAL`, `UNKNOWN`) | A 5xx, or a code the map doesn't know. The same key replays, so trying again is safe. | existing `hosted.issue.failed`, reworded: ar: حدث خطأ عندنا. المسودة محفوظة ولن يصدر المستند مرتين.<br>en: Something went wrong on our side. Trying again won't issue it twice.<br>he: אירעה תקלה אצלנו. ניסיון חוזר לא יפיק את המסמך פעמיים. | Try again; Ask for help |
| `OFFLINE` (`NETWORK`) | No connection. | ar: لا يوجد اتصال.<br>en: No connection.<br>he: אין חיבור. | Try again (phone: existing `issueOfflineTitle`, `issueOfflineBody`) |

## 5. Codes that already have a line (part 1): the action only

| Code | Action to add |
|---|---|
| `ISSUING_SETUP_INCOMPLETE`, `ISSUER_DETAILS_REQUIRED` | Open the invoicing setup (exists) |
| `ALLOCATION_NUMBER_REQUIRED`, `ALLOCATION_NUMBER_INVALID`, `ALLOCATION_NUMBER_MOVED`, `ALLOCATION_NOT_NEEDED` | Focus the number field; the open-allocation-page link exists |
| `DATE_BEFORE_LAST_DOCUMENT`, `DATE_BEFORE_ORIGINAL`, `DATE_BEFORE_CREDIT_NOTE` | Change the date |
| `ORIGINAL_PAID`, `EXCEEDS_OUTSTANDING`, `CREDIT_EXCEEDS_ORIGINAL`, `TOTAL_NOT_POSITIVE`, `QUANTITY_INVALID`, `DISCOUNT_INVALID` | Go to the amount |
| `ORIGINAL_CHANGED` | Try again |
| `MATTER_REQUIRED`, `PROJECT_CUSTOMER_MISMATCH` | Focus the matter |
| `ENTRY_MISMATCH`, `EXTERNAL_INVOICE_ATTACHED`, `EXEMPT_DEALER_TAX_INVOICE`, `ZERO_RATED_NEEDS_FOREIGN_CUSTOMER` | Change the type or the client; the entry's own page |
| `FX_RATE_UNAVAILABLE` | Try again, Set a rate (exists) |

Every one of these also offers Ask for help.

## 6. Ask for help (all new, approved)

| Key | ar | en | he |
|---|---|---|---|
| ask (existing `hosted.support.banner.ask`) | اطلب المساعدة | Ask for help | בקשת עזרה |
| to accountant | إلى المحاسب | To your accountant | אל רואה החשבון |
| to several | إلى {name} | To {name} | אל {name} |
| to support | إلى دعم MTB3A | To MTB3A support | אל התמיכה של MTB3A |
| attach the draft | أرفق المسودة | Attach the draft | צירוף הטיוטה |
| reference (existing `hosted.issue.reference`) | المرجع | Reference | מזהה |
| copy (existing `hosted.copyField.copy`) | نسخ | Copy | העתקה |
| send (existing `hosted.issue.send.go`) | أرسل | Send | שליחה |
| sent | أُرسلت. | Sent. | נשלח. |
| not sent (existing `hosted.support.err.send`) | لم تُرسل. | Not sent. | לא נשלח. |
| ended (accountant's access ended, falls to support) | انتهى وصول المحاسب. | Your accountant no longer has access. | לרואה החשבון אין עוד גישה. |
| other recipient link, when both exist | اسأل دعم MTB3A | Ask MTB3A instead | לפנות לתמיכה של MTB3A |

The message the person can edit before sending (a template, not a string shown elsewhere):

- ar: لم أستطع إصدار {docType} للزبون {customer} بمبلغ {amount}.⏎الرمز: {code}⏎المرجع: {requestId}⏎— {line} {amount} (one row per line, at most 10)
- en: I couldn't issue a {docType} to {customer} for {amount}.⏎Code: {code}⏎Reference: {requestId}⏎- {line} {amount}
- he: לא הצלחתי להפיק {docType} ללקוח {customer} על סך {amount}.⏎קוד: {code}⏎מזהה: {requestId}⏎- {line} {amount}

`{docType}` uses the existing `hosted.issue.types.*`. No email, no phone number, no free-text note from the draft except line descriptions the person typed.

## 7. Checks run

- `arabic_deslop.py` (Western digits) on the 23 Arabic strings: 7 of 8 categories clean; one hit (tashkeel on «تُصدَر») fixed by dropping the marks. The second-model pass (`cleanse.sh`) was not run in this planning pass, so the Arabic has had the checker and a hand review only; run it before the copy goes to the Review Desk.
- RTL: numbers and `{month}`, `{seconds}`, `MTB3A`, `Bit` are placeholders or Latin tokens inside Arabic; check them isolated (`bidi-text.md`) in the screenshots.
- Unresolved: `[verify]` the confirm text for "Issue without a number" (what the person loses: the client can't claim VAT on it, needs the accountant's wording, nothing invented here); Hebrew for FURTHER_OBJECTION («בקשת בחינה מחדש» is a placeholder for the Tax Authority's own term "השגה/ערר", verify on the authority's page).
