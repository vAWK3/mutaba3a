# Online software registration (רישום תוכנה חדשה): answers to copy

Form: https://secapp.taxes.gov.il/mm-rishum-tochna/main/new-software-home (מאפייני התוכנה). Applicant: Basel Sader, personally (not Narabnd Studio Ltd; decision 2026-12-08, MUT-700).
Prepared 2026-12-06 (MUT-567). Same facts as `form-511-draft.md`. **⚠ = confirm before submitting.**

## Before you start

- The applicant is an individual: sign in to the Tax Authority's personal area as Basel (registered 2026-12-13, MUT-638 step 1),
  with the authorisation «בקשה לרישום תוכנה להנהלת חשבונות» ticked. No corporate registration or digital authorisation is needed.
- **⚠ The API question below decides timing.** The Tax Authority's guide (תוספת 1, 3.2026) says transmitting the uniform
  file by API "is a condition for registering the software". MTB3A doesn't do it yet (MUT-1321). Production for that API
  isn't open yet, only the sandbox. Recommended: build MUT-1321 against the sandbox, then submit with «כן».
  If you submit now, answer «לא» with the reason given below, and expect the Tax Authority to come back on it.
- ⚠ Whether Barmajiyat Ltd must give Basel a licence or written permission to operate the software (MUT-748) is still open.
- ⚠ Production still runs in europe-west1 (`config/gcp.json`). Don't describe the data as held in Israel yet.

## פרטים כלליים

| שדה | תשובה |
|---|---|
| סביבת העבודה | אינטרנטית |
| התוכנה מופעלת כאפליקציה? | כן |
| התוכנה מופעלת בחינם או לתקופת ניסיון? | כן |
| קיים תנאי מגביל להורדה חינמית? | כן |

פירוט התנאי המגביל להורדה חינמית (⚠ only once the free Starter plan is live, MUT-701):

```
האפליקציה חינמית להורדה. במסלול החינמי: עסק אחד ועד 3 מסמכים בחודש, ומספר הקצאה מוזן ידנית. חיבור ישיר לרשות המסים במסלולים בתשלום.
```

## מהות התוכנה

תיאור כללי של התוכנה:

```
MTB3A היא מערכת ענן להפקת מסמכים ולניהול הכנסות והוצאות לעצמאים, לנותני שירותים, לעסקים קטנים ולמשרדי הנהלת חשבונות. היא מפיקה חשבונית עסקה, חשבונית מס, חשבונית מס/קבלה, קבלה וחשבונית זיכוי, עם מספרי הקצאה מרשות המסים, חתימה דיגיטלית על המסמך וקובץ במבנה אחיד 1.31. היא פועלת בדפדפן ובאפליקציה ל-iOS ול-Android, בעברית, בערבית ובאנגלית.
```

## קובץ במבנה אחיד

האם התוכנה מותאמת לתוספת 1 – שידור API: **לא** for now (⚠ **כן** once MUT-1321 works in the sandbox).

הסיבה לכך שבתוכנה טרם פותחה אפשרות זו:

```
הפקת קובץ במבנה אחיד 1.31 קיימת ונבדקה בסימולטור. שידור הקבצים (INI ו-BKM) בשירות ה-API נמצא בפיתוח מול סביבת ה-Sandbox, ויופעל בייצור עם פתיחת השירות על ידי רשות המסים.
```

## חשבוניות מס

האם התוכנה מותאמת לשינוי בחוק מע"מ המחייב הנפקת מספרי הקצאה: **כן**

If it asks for detail:

```
בקשת מספר הקצאה דרך ה-API בעת הפקת חשבונית מס מעל הסף, או הזנת מספר הקצאה שהתקבל באתר רשות המסים לפני ההפקה.
```

## תרומות ישראל

האם התוכנה מותאמת למערכת התרומות הדיגיטלית: **לא**
הסיבה (dropdown): the option closest to "the software isn't meant for nonprofits / doesn't issue donation receipts".
נא לפרט:

```
התוכנה אינה מפיקה קבלות על תרומות (סעיף 46).
```

## תוכנה שמקורה בחו"ל

מקור התוכנה בתוכנה של יצרן מחו"ל שעברה הסבה: **לא** (leave the two name fields empty). See `legal-prompt.md` Q4.

## נתוני פיתוח

| שדה | בחירה | נא לפרט |
|---|---|---|
| שפת פיתוח עיקרית | TypeScript (else JavaScript / Node.js) | `TypeScript (Node.js, React); Dart/Flutter לאפליקציה` |
| בסיס נתונים עיקרי | PostgreSQL | `PostgreSQL 16, Google Cloud SQL` |
| קיים מודול של הנהלת חשבונות | כן | |
| סוג הנהלת חשבונות | כפולה | |

## נתוני לקוחות

| שדה | בחירה | נא לפרט |
|---|---|---|
| קהל יעד עיקרי | closest to small businesses / licensed dealers | `עצמאים, נותני שירותים ועסקים קטנים; משרדי הנהלת חשבונות` |
| מי מחזיק את נתוני הלקוחות? | בית התוכנה | `בענן (Google Cloud); הלקוח יכול להוריד עותק מלא בכל עת` |
| משך זמן שמירת נתוני הלקוחות | 7 years, or the longest option | `7 שנים ממועד כל מסמך, גם לאחר סגירת החשבון` |

## ענפי התוכנה

| | בחירה |
|---|---|
| ענף ראשי | service providers / professional services |
| ענף משני | accounting firms |
| הוספה + | small trade without inventory |

Don't pick a retail or POS branch.

## מסופונים ומערכת מכירה ממוחשבת

| שדה | תשובה |
|---|---|
| התוכנה מופעלת במסופונים? | לא |
| התוכנה מופעלת כנקודת מכירה קמעונאית (POS)? | לא |

(When Sondok POS, MUT-1175, or the day close, MUT-1274, ships, update the registration.)

## הפקת מסמכים מהמערכת

| שדה | תשובה |
|---|---|
| ניתן להפיק מסמכים מהמערכת? | כן |
| המסמכים הממוחשבים מקיימים את הוראת הביצוע 2004/24? | כן |
| המסמכים כוללים חתימה אלקטרונית מאובטחת או מאושרת? | כן (⚠ run `npm run signing:check` against production first) |

### מסמכים המופקים מהמערכת (the documents popup)

Tick exactly these five, and tick "מאפשרת משלוח מסמך ממוחשב" on each (signed PDF by email and link, MUT-641):

| Tick | Document | Code | משלוח מסמך ממוחשב |
|---|---|---|---|
| ☑ | חשבונית / חשבונית עסקה | 300 | ☑ |
| ☑ | חשבונית - מס | 305 | ☑ |
| ☑ | חשבונית מס / קבלה | 320 | ☑ |
| ☑ | חשבונית מס זיכוי | 330 | ☑ |
| ☑ | קבלה | 400 | ☑ |

Leave every other row empty. MTB3A doesn't issue orders, delivery or return notes, summary, reservation or agent
invoices, donation receipts, cash-out, bank deposit, purchase, opening-balance or inventory documents. Expenses are
recorded from suppliers' documents. Quotes (MUT-1975) have no row here: the uniform file has no quote type, so they
change nothing. When an order (100) or MUT-670 (delivery, return) ships, update the registration. Which types to add
next: `.claude/designs/mut-1325-document-types.md` (MUT-1325): it says which types ever need a registration update; **200 תעודת משלוח must be ticked when `DELIVERY_NOTES` goes on in production** (MUT-2143), and this list of five then becomes six.

## Attachments (from Form 511 section ד, see `form-511-draft.md`)

1. Form 511 (טופס נלווה לבקשה לרישום תוכנה), from `form-511-draft.md`.
2. תוספת 1: the registration request and affidavit (legal, `legal-prompt.md`).
3. התחייבות יצרן תוכנה בעת בקשה לרישום תוכנה (legal).
4. הצהרה בדבר החלת מודול קבצים במבנה אחיד, גירסה 1.31 (legal).
5. The simulator's summary report (`../uniform-file/simulator-report-2026-12-04-*`; only A000 1006 open).
6. Printouts per §2.6 and נספח 4 (§5.4): the fixture's `report.html`, printed in Hebrew.

## Not part of this form

- Connecting Basel (the software house) to the SHAAM Open API for allocation numbers (MUT-638) is a separate process, with its own
  commitment letter and security appendix (MUT-710).
