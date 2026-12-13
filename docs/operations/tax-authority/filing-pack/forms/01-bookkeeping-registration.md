<!-- Bookkeeping software registration (Instruction 36, Appendix E; unified file 1.31), filed under MUT-567. The full answers are in ../../registration/form-511-draft.md; this sheet keeps the applicant block in step with ../applicant.md. -->

# רישום תוכנה לניהול חשבונות (הוראה 36, נספח ה'; מבנה אחיד 1.31): פרטי המבקש

הבקשה עצמה, טופס 511 (טופס נילווה), נמצאת ב-`docs/operations/tax-authority/registration/form-511-draft.md` ומוגשת במסגרת MUT-567. אין לשכפל אותה כאן. בעת ההגשה, בלוק הפרטים בה חייב להיות זהה לבלוק זה.

## פרטי בית התוכנה (טופס 511, סעיף ב')

| שדה | ערך |
|---|---|
| שם בית התוכנה | נאראבנד סטודיו בע"מ |
| מספר העוסק לצורך מע"מ | ⚠[vat_number] |
| מספר התיק במס הכנסה | ⚠[income_tax_file_number] |
| רחוב | א-זהרא |
| מספר בית | 18 |
| עיר | ירושלים |
| מיקוד | ⚠[address_postcode] |
| כתובת אתר בית התוכנה | WWW.MTB3A.COM |
| דוא"ל להתקשרות (באותיות גדולות) | ⚠[applicant_email] |

## פרטי התוכנה (טופס 511, סעיף א')

| שדה | ערך |
|---|---|
| שם התוכנה בעברית | מתאבעה |
| שם התוכנה בלועזית | MTB3A |
| מהדורה | 1.0.0 |
| מספר לקוחות | ⚠[customers_count] |

## אנשי קשר וחותם (טופס 511, סעיף ג')

| | אחראי מטעם בית התוכנה | חותם התצהיר (תוספת 1) | איש קשר נוסף |
|---|---|---|---|
| שם | ⚠[contact1_name] | ⚠[signatory_name] | ⚠[contact2_name] |
| תפקיד | ⚠[contact1_role] | ⚠[signatory_role] | ⚠[contact2_role] |
| טלפון | ⚠[contact1_phone] | | ⚠[contact2_phone] |
| טלפון נוסף | ⚠[contact1_phone2] | | ⚠[contact2_phone2] |

דוא"ל להתקשרות: ⚠[contact1_email] ; ⚠[contact2_email]

## מודול הנהלת חשבונות (טופס 511, סעיף ה'; MUT-1886)

- מערכת חשבונות על פי שיטת החשבונאות הכפולה: A000 שדה 1013 = 2, שדה 1014 = 1 (יתרה לפי תנועה).
- קבצים: INI.TXT ו-BKMVDATA.TXT עם הרשומות A100, B100, B110, C100, D110, D120, M100, Z900.
- מצורף: דוח הסימולטור מ-2026-12-04 (`../../uniform-file/simulator-report-2026-12-04-summary.png`, `-checks.png`, `-totals.png`).

## מצב

ראו `../register.md`: הדוח המסכם של הסימולטור (2026-12-04), תשובות רואה החשבון, והדרישה להריץ מחדש אחרי MUT-1156.
