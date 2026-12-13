# Form 511 (טופס נילווה לבקשה לרישום תוכנה): draft answers, Basel Sader (individual software house)

Source form: `~/Downloads/טופס-נלווה-לבקשה-טופס-511-מונגש-1.pdf` (accessible version, updated 1.2024; flat PDF, no form fields).
Copy each answer into the form. **⚠ = Basel fills in or confirms.** Prepared 2026-12-03 (MUT-567); rewritten 2026-12-13 for Basel as the applicant, not Narabnd Studio Ltd (decision 2026-12-08, MUT-700). Applicant facts match `../filing-pack/applicant.md`; `⚠[id_number]` is Basel's ID number (it is also his VAT and income-tax file number).

**File it after MUT-1156 (B100 journal) is merged and the simulator re-run**, because section ה declares double-entry
books and the attachments must come from that run.

## א. פרטי התוכנה

| שדה | תשובה |
|---|---|
| שם התוכנה בעברית | מתאבעה (Basel, 2026-12-06, ADR-459) |
| שם התוכנה בלועזית | MTB3A |
| מהדורה | 1.0.0 (the issuing core's version, the same as A000 1008 in the uniform file; accountant Q1 decides how versions are counted) |
| מספר לקוחות | ⚠ the number of businesses issuing documents on the date of filing |
| ייעוד ענפי 1 | נותני שירותים מקצועיים ועסקים קטנים ובינוניים |
| ייעוד ענפי 2 | משרדי הנהלת חשבונות ורואי חשבון ולקוחותיהם |
| ייעוד ענפי 3 | עסקי מסחר קטנים (מכירת טובין ללא ניהול מלאי) |

## ב. פרטי בית התוכנה

| שדה | תשובה |
|---|---|
| שם בית התוכנה | באסל סאדר (Basel Sader), an individual |
| מספר העוסק לצורך מע"מ | ⚠[id_number] |
| מספר התיק במס הכנסה | ⚠[id_number] |
| כתובת (כפי שמופיעה בתוספת 1): רחוב | הארון אל-רשיד |
| מספר בית | 10 |
| עיר | ירושלים |
| מיקוד | 9591310 |
| כתובת למשלוח דואר | the same address |
| כתובת אתר בית התוכנה | ⚠ WWW.MTB3A.COM (confirm) |

## ג. פרטי אנשי קשר

| | אחראי מטעם בית התוכנה | חותם התצהיר (תוספת 1) | איש קשר נוסף |
|---|---|---|---|
| שם | באסל סאדר | באסל סאדר | הית'ם ג'ראר |
| תפקיד | בעלים ומפתח | בעלים | רואה חשבון |
| טלפון | 054-7979595 | 054-7979595 | 054-6269981 |
| טלפון נוסף | אין | אין | אין |
| פקס | — | — | — |

דוא"ל להתקשרות: INFO@MTB3A.COM (the applicant's address; the two contacts' addresses are in `../filing-pack/applicant.md`)

## ד. חומר מצורף

| Item | Status |
|---|---|
| תוספת 1: הבקשה לרישום ותצהיר | Legal: see `legal-prompt.md` |
| התחייבות יצרן תוכנה בעת בקשה לרישום תוכנה | Legal: see `legal-prompt.md` |
| הצהרה בדבר החלת מודול קבצים במבנה אחיד, גירסה 1.31 | Legal wording; the facts are in `../uniform-file/README.md` |
| דוח מסכם (תקין), סימולטור 1.31 | The 2026-12-03 run (receipt 031220261230) passes everything except A000 1006, which only registration provides. The form asks for a "תקין" report: confirm with the Tax Authority that this one is accepted (legal-prompt.md, Q2). Re-run after MUT-1156. |
| פלט מודפס לפי סעיף 2.6 | The export's `report.html` (documents report §2.6b; trial balance §2.6a arrives with MUT-1156). Print in **Hebrew** from the final run. |
| פלט מודפס של נספח 4 (סעיף 5.4) | The production summary in the same `report.html`, Hebrew, final run. |

## ה. מרכיבים במערכת החשבונות

- הנהלת חשבונות וספרי חשבון: **☑ מערכת חשבונות על פי שיטת החשבונאות הכפולה** (Basel 2026-12-03; built in MUT-1156). ☐ חד-צידית.
- מסמכים המנוהלים במערכת:
  - **שיווק:** ☑ חשבונית / חשבונית עסקה (code 300, MTB3A's payment request) · ☑ חשבונית מס (305) · ☑ חשבונית מס / קבלה (320) · ☑ חשבונית מס / זיכוי (330). ☐ הזמנה, תעודת משלוח, תעודת החזרה, חשבונית ריכוז, חשבונית שריון.
  - **תנועות כספיות:** ☑ קבלה (400). ☐ קבלה על תרומות, יציאה מקופה, הפקדת בנק.
  - **רכש:** none issued (expenses are recorded from suppliers' documents, not issued).
  - **מלאי, ייצור:** none (items are listed in M100 with no stock management).
- **מודול הנהלת חשבונות מוצהר (MUT-1886):** the file declares it in A000: field 1013 = 2 (double entry), field 1014 = 1 (balanced per transaction); without books (a closed profile's archive) 1013 = 0. The files produced: INI.TXT and BKMVDATA.TXT with A100, B100, B110, C100, D110, D120, M100, Z900. Attachment: the simulator report of 2026-12-04, `../uniform-file/simulator-report-2026-12-04-summary.png`, `-checks.png`, `-totals.png`; a fresh run replaces it once the certificate number is set. Field 1006 comes from `UNIFORM_FILE_REGISTRATION_NUMBER` (zeros until the certificate arrives).

## ו. מאפייני התוכנה

| שדה | תשובה |
|---|---|
| עבודה ברשת תקשורת | ☑ תומכת: אינטרנט (HTTPS) |
| מערכת ההפעלה של תחנת העבודה | ☑ אינה מחייבת התקנה (דפדפן). Optional phone app: iOS and Android |
| קונפיגורציה מיוחדת | לא |
| דרישות חומרה מינימליות | Any device with a current browser (Chrome, Safari, Edge, Firefox), or iOS 16+ / Android 8+ for the app. ⚠ check the minimum OS against the store builds |
| שפת התכנות | TypeScript (server and web), Dart / Flutter (mobile app) |
| בסיס הנתונים | PostgreSQL 16 (Google Cloud SQL, אזור me-west1, תל אביב, ישראל) |
| מיקום המערכת והנתונים | Google Cloud, אזור me-west1 (תל אביב, ישראל): שרתי היישום, מסד הנתונים, הקבצים השמורים (קבלות, מקורות מסמכים שהופקו) והגיבוי היומי. ⚠ Live only after the move (MUT-1212); until then the system is in europe-west1 and this row must not be filed. |
| מיקום הגיבוי הנוסף | Amazon Web Services, אזור il-central-1 (תל אביב, ישראל), חשבון של Barmajiyat (הוחלט 2026-12-06, MUT-1211). עותק מוצפן, ללא גישה של הספק למפתח (age), מ-Object Lock. |
| תדירות הגיבוי | גיבוי יומי ב-me-west1 (שמירה 14 ימים, שחזור לכל רגע ב-7 הימים האחרונים); עותק שבועי מוצפן ל-AWS il-central-1 (שמירה 5 שבועות; ⚠ עותק רבעוני ל-7 שנים, MUT-1211). |
| עיבוד מחוץ לישראל | קריאת קבלות בבינה מלאכותית, רק אם העסק הפעיל זאת: שירות Vertex AI של Google באיחוד האירופי מעבד את תמונת הקבלה ואינו שומר אותה. ⚠ Lawyer Q9 (MUT-732, legal-prompt.md Q9). |
| מאובטח | ☑ מאובטח. Encrypted at rest; encrypted connections only (TLS, `ENCRYPTED_ONLY`); each business sees only its own records; passwords hashed with argon2id, passkeys, two-step sign-in (MUT-710); Tax Authority tokens sealed with AES-256-GCM; audit log of sign-ins and changes |

## ז. מאפיינים נוספים

| שדה | תשובה |
|---|---|
| תוכנה מגויירת | לא (developed for Israel by Barmajiyat Ltd, UK, which owns it; Basel registers it personally: legal-prompt.md Q4 and MUT-748 on how to describe this) |
| מסופונים | ☑ לא |
| קופה רושמת ממוחשבת (POS) | ☑ לא |
| משלוח מסמכים ממוחשבים | ☑ כן. 1: all issued documents (חשבונית עסקה, חשבונית מס, חשבונית מס/קבלה, חשבונית מס/זיכוי, קבלה), as a PDF by email and by link. 2: ☑ כן, electronic signature of the issued PDF (MUT-641; whose name the production certificate carries is open, MUT-700) |
| תוכנה אינטרנטית (WEB) | ☑ כן |
| התוכנה חינמית / לניסיון | ☑ כן. Condition: the free Starter plan issues up to 3 documents a month and has no Tax Authority connection; allocation numbers need a paid plan (MUT-731, MUT-736) |

## ח. התאמה למודל חשבוניות ישראל

☑ כן: MTB3A requests allocation numbers for tax invoices above the threshold (MUT-571), and lets a Starter-plan user enter one by hand. Production use of the Open API waits for MUT-638.

## Signature block

תאריך / שם החותם / תפקיד / חתימה: ⚠ date; באסל סאדר, בעלים; his signature. No company stamp: an individual signs (whether an individual stamp is needed is MUT-710 gap 7).
