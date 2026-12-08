# Hebrew glossary (MUT-683)

The one Hebrew vocabulary for the portal, the phone app, the server and the emails (epic MUT-682). Formal Hebrew. The product's Hebrew name is **מתאבעה** (Basel, 2026-12-06, ADR-459; it was MTB3A in Latin letters under MUT-686). The Latin MTB3A stays the English name and the one in the unified file; never "Israel" in marketing copy.

Rules
- Terms marked "Existing" come from the documents and statements Basel has seen (`server/src/issuing/labels.ts`, `server/src/issuing/pdf/labels.ts`, `server/src/statements/pdf/labels.ts`, `src/hosted/pages/statement-link/statementLinkCopy.ts`) and are kept as they are.
- Gender-neutral (D15): buttons are action nouns ("שמירה"), instructions the plural imperative ("נסו שוב"). Never address the reader as "אתה" or "את" and never use the singular imperative ("שמור", "שלח").
- Use only the "he" column for these concepts. A word in "ruled out" must not appear in Hebrew copy.
- Western digits; the amount is an LTR isolate; ₪ for the shekel.
- Machine-readable copy: `docs/i18n/he-glossary.json`. `npm run i18n:glossary` scans `src/hosted/i18n/he.json`, the email copy (`server/src/email/templates/copy.ts`) and `--arb <path>` files, and fails on a ruled-out word or a gendered pronoun. To change a term, edit both files together (`scripts/i18n/glossary-lint.test.mjs` checks they agree).

## Money

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| הוצאה | مصروف | Expense | Plural הוצאות. | עלות, תשלום יוצא |
| הכנסה | دخل | Income | Plural הכנסות. Not profit. | רווח |
| חוב פתוח | المستحق | Owed | Income not yet fully received; a view inside Income (ADR-426); the page title is "חובות פתוחים". The balance on a statement stays "יתרה לתשלום". | חייבים, לקוחות חייבים |
| באיחור | متأخر | Overdue | Owed past its due date. | פיגור |
| התקבל | المستلَم | Received | Money arriving: the nav label, and the column that was "Paid" (ADR-426). Column "סה״כ שהתקבל", date "תאריך התשלום" (existing). | נגבה, הגיע |
| כסף נכנס | الداخل | Money in | The title of the Received page (ADR-426). In-app only; official exports say "תקבולים". | הכנסות כספים |
| מסולק | مسدّد | Settled | Status of an income fully received (was "שולם"); already the Open/Settled tab on the Owed list. Also in exports. |  |
| חויב | المفوتَر | Billed | The gross on an income row (was "סכום"). |  |
| תשלום | دفعة | Payment |  | תשלומית |
| החזר | استرداد | Refund | Existing (statement). | השבה |
| יתרה | الرصيד | Balance | Existing. Opening "יתרת פתיחה". | מאזן |
| סה״כ | المجموع | Total | Existing; written with the gershayim ״. | סך הכל, סכום כולל |
| סכום | المبلغ | Amount | In a table column "סה״כ" (existing). | כמות כסף |
| מטבע | العملة | Currency |  | מטבע חוץ |
| מע״מ | ضريبة القيمة المضافة | VAT | Existing. | מס ערך מוסף |
| שער חליפין | سعر الصرف | Exchange rate |  | שער המרה |
| המרה | تحويل عملة | Conversion | Showing an amount in the base currency ("סכום לאחר המרה"). | קונברסיה |
| החלפת מטבע | صرف العملات | Currency exchange | The trade of one currency for another: the page and its records (ADR-426). | המרות |
| לתשלום עד | تاريخ الاستحقاق | Due date | Existing on documents. A table column may use "תאריך פירעון" (existing, accountant statement). |  |
| אסמכתא | مرجع | Reference | Existing (payment reference). | רפרנס |

## Documents

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| חשבונית מס | فاتورة ضريبية | Tax invoice | Existing. | חשבונית מיסים, חשבונית מע״מ |
| חשבונית מס קבלה | فاتورة ضريبية وإيصال | Tax invoice-receipt | Existing; no slash. | חשבונית מס/קבלה, חשבונית מס-קבלה |
| קבלה | إيصال | Receipt | The document, and the scanned receipt of an expense. | אישור תשלום, קבלת תשלום |
| חשבונית זיכוי | إشعار دائن | Credit note | Existing. | הודעת זיכוי, תעודת זיכוי |
| דרישת תשלום | طلب دفع | Payment request | Existing. Never a tax invoice. | בקשת תשלום |
| מספר הקצאה | رقم التخصيص | Allocation number | Existing; the Tax Authority term. | מספר הקצאת, מספר אישור |
| חשבוניות ישראל | غير مستخدم | Israel Invoices programme | The Tax Authority's programme name, only as that name in Hebrew body text; never in titles or descriptions, never in Arabic or English copy. | |
| חשבון עסקה | فاتورة أولية | Transaction account | The pro-forma document (MUT-694). | |
| טיוטה | مسودة | Draft | Existing. | דראפט |
| מקור | أصل | Original | Existing; the copy is "העתק". |  |
| בוטל | ملغى | Cancelled | Existing. |  |
| דף חשבון | كشف حساب | Statement | Existing on the portal link. The printed ledger is "כרטסת לקוח". | דוח חשבון, תדפיס חשבון |
| מס׳ מסמך | رقم المستند | Document number | Existing abbreviation מס׳ with geresh. | מספר מסמך סידורי |

## People and businesses

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| לקוח | عميل | Client | Plural לקוחות. | קליינט |
| ספק | مورّد | Vendor | The payee of an expense. | מוכר |
| עסק | مكتب / نشاط تجاري | Firm | Any business with firm features on (accounting, shop, agency). Never law-specific. | משרד, חברה, פירמה |
| רואה חשבון | محاسب | Accountant | Use "מנהל חשבונות" only when the English says bookkeeper. | חשב, מנה"ח |
| עוסק מורשה | مشتغل مرخّص | Licensed dealer | Existing. |  |
| עוסק פטור | مشتغل معفى | Exempt dealer | Existing. |  |

## Profiles, groups, categories, plans

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| פרופיל | ملف | Profile | A set of books (personal or firm). In Arabic «ملف» and «الملفات» mean profiles only; Malafat is never typed «ملفات» (see Malafat). | תיק, חשבון משתמש |
| קבוצה | مجموعة | Group | Expense group. | אשכול, גוש |
| קטגוריה | فئة | Category |  | סיווג, תיוג |
| מסלול | برنامج الاشتراك | Plan | Subscription plan; limits stay data. Arabic (Basel, 2026-12-02, ADR-379): «برنامج الاشتراك» where there is room (headings, labels, sentences where «برنامج» alone could read as the app), «برنامج» in compact UI (chips, badges, tight rows), never «خطة» or «باقة»; the plan names stay «البداية، مستقل، تجاري، مؤسسة» («برنامج البداية»). The partner programme stays «برنامج الشركاء». Plan names (Starter, Solo, Business, Firm) stay Latin inside Hebrew text. | תוכנית, חבילה |
| עניין | الملف | Matter | The matter a client's work or money belongs to, as the phone app ships it (MUT-1051). Never law-specific; in Arabic never «القضية» or «ملف قضائي». | תיק |
| Malafat | Malafat | Malafat | The sister product. Arabic copy never types «ملفات» for it: where the surface renders images (portal, landing, email body) show Malafat's own mark or lockup (`public/brand/malafat-mark*.svg`), and in plain text (a string inside a sentence, a store text, a push, an email subject, a document) write "Malafat" in Latin (MUT-1050). | |
| חשבון | حساب | Account | The sign-in account only. A bank account is "חשבון בנק". |  |
| הערות | ملاحظات | Notes | Existing. | הארות |

## Actions (buttons)

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| שמירה | حفظ | Save | Action noun (D15). | שמור, שמרו |
| ביטול | إلغاء | Cancel | Dialogs. | בטל |
| מחיקה | حذف | Delete |  | מחק, מחקו |
| עריכה | تعديل | Edit |  | ערוך |
| הוספה | إضافة | Add | "הוספת הוצאה". | הוסף |
| שליחה | إرسال | Send |  | שלח |
| שיתוף | مشاركة | Share |  | שתף |
| התחברות | تسجيل الدخول | Sign in |  | כניסה, לוגין |
| התנתקות | تسجيل الخروج | Sign out |  | יציאה, לוגאאוט |
| נסו שוב | حاول مجددًا | Try again | Existing; plural imperative. | נסה שוב, נסי שוב, ניסיון חוזר |
| ביטול פעולה | تراجع | Undo | Snackbars; dialogs keep "ביטול". |  |
| סיום | تم | Done |  | גמרתי, הושלם בהצלחה |
| הבא | التالي | Next |  | המשך |
| חזרה | رجوع | Back |  | חזור |
| הורדה | تنزيل | Download | "הורדת PDF" (existing). | דאונלוד |

## States

| he | ar | en | Usage note | Ruled out |
|---|---|---|---|---|
| נטען… | جارٍ التحميل… | Loading | Existing pattern "… נטען…". |  |
| הקישור הזה כבר לא פעיל | هذا الرابط لم يعد فعّالًا | This link is no longer active | Existing. |  |
| אינו מסמך מס | ليس مستندًا ضريبيًا | Not a tax document | Existing. |  |

## Two registers (ADR-426)

In-app text, emails, push and the landing use the ordinary words above. Official exports (ledger card, statements, report PDFs, accountant exports) use accounting words: הכנסות (Revenue), חייבים (Accounts receivable), תקבולים (Cash receipts), מסולק (Settled), החלפת מטבע. The lint scans the app and email copy, not the export labels, so "חייבים" and "תקבולים" stay ruled out for the app only.
