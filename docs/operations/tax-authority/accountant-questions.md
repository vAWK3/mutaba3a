# Questions for the accountant: Tax Authority registrations

Date: 2026-12-13. Epic MUT-1884. Owner: Basel Sader, personally as the software house (not Narabnd; Basel 2026-12-13).

This is the one question list for the accountant. Answers go to the register (`filing-pack/register.md`, Q-table) with the date and who answered. Questions 1–5 are the open questions of MUT-567. Questions 6–9 were added on 2026-12-13.

## Summary

| # | Question | Ticket | Blocks |
|---|---|---|---|
| 1 | What counts as a changed version of continuously deployed software (Appendix E (c)(2)); can a stable "issuing core" be registered? | MUT-567 | The registration request; the release rule for future versions |
| 1b | May the originals of issued documents be kept in a separate service of ours in Tel Aviv, without registering that service? | MUT-567, MAKH-45 | Moving issued documents to Makhzan; what the filing says about where they are kept |
| 2 | Are B100/B110 ledger records required for a product that is not double-entry? | MUT-567 | The scope of the unified-file declaration in the registration |
| 3 | Instruction 18B: who owes prior notice and signing for documents sent digitally? | MUT-567 | The sending flow and the terms of service |
| 4 | What is the registration fee, and what is the real turnaround? | MUT-567 | The date for the registration and the plan around it |
| 5 | May a business issue its own invoices with self-built software before registration? | MUT-567, MUT-639 | Whether Barmajiyat issues its own invoices before the certificate |
| 6 | May Basel's personal certificate sign Form 101 for the employer, or must each employer have its own approved signature? | MUT-1887 (register Q1) | The signing design (brief §10, options A/B/C); the spec document |
| 7 | For tax year 2027 (deadline 2026-08-31, passed): what is the late-application procedure and what must be attached? | MUT-1888 | Basel's decision between late acceptance for 2027 and 2028; the filing |
| 8 | Can Barmajiyat Ltd (UK) open an Israeli VAT file (עוסק / תיק מע"מ), and what does that require? | MUT-700 (no own ticket yet) | Who invoices Israeli clients and in whose VAT file |
| 9 | Reseller or agent model, the cost-plus-5% licence and its VAT, who issues the Israeli tax document, and licence wording under the SHAAM no-sub-licensing rule | MUT-700, MUT-748 | The licence agreement and the entity switch |
| 10 | Which annual reports and appendices (Instruction 6/2002) should MTB3A produce first for the clients you file for? | MUT-1891 | The annual-reports scope; the list in the 6/2002 application (MUT-1892) |
| 11 | Should a 1.31 uniform file carry the allocation number anywhere (e.g. C100 1235), or is PCN874 enough? | MUT-1925 | A follow-up ticket in MUT-566 that writes it, if yes |

## A. Software registration (MUT-567, Instruction 36, Appendix E)

1. **Changed versions.** For a service that is deployed continuously, what counts as a new version that needs re-registration or notice under Appendix E (c)(2), and can we register a stable "issuing core" version and change the rest without a new registration?
   *Why:* decides how often we must go back to the Tax Authority after each release.
   **1b. Where the files are kept** (added 2026-12-24, Basel). MTB3A would go on issuing, numbering and signing the documents and keeping the books. May the originals of the issued documents be kept in a separate service we also run (Makhzan, on Google Cloud in Tel Aviv, with a backup in Israel), without that service becoming part of the registered software? Does the answer change if Makhzan keeps only a copy and MTB3A keeps the original?
   *Why:* decides whether issued documents can ever move to Makhzan (MAKH-45), and what the registration and the notice to the assessing officer say about where they are kept. Ask before filing. Today MTB3A keeps the originals.
2. **B100/B110.** Are the B100 and B110 ledger records required for a product that is not a double-entry ledger, and does the unified-file declaration need them?
   *Why:* sets what the registration declares and what the simulator must pass.
3. **Instruction 18B.** For PDFs sent by e-mail or by link and signed electronically, does the duty of prior notice and signing sit with the issuing business or with the software, and what must the terms of service say?
   *Why:* decides the sending flow and the wording we owe customers.
4. **Fee and turnaround.** What is the registration fee, and how long does a registration take in practice?
   *Why:* sets the date and the budget for the registration.
5. **Self-built software before registration.** May a business issue its own invoices with software it built itself before the software is registered? If not, what is allowed in the meantime?
   *Why:* decides whether Barmajiyat can issue its own invoices before the certificate (MUT-639).
6. **Allocation number in the uniform file.** Spec 1.31 has no allocation number field in C100. Should a 1.31 file carry the number anywhere (for example 1235, reserved), or is the PCN874 file enough? (Also for openformat@mh.shaam.gov.il.)
   *Why:* if yes, a follow-up ticket in MUT-566 writes it; today the field stays empty (MUT-1925).

## B. Electronic Form 101 (MUT-1887, MUT-1888)

6. **Who signs.** The 2026 rules require the employer to sign the locked PDF with an approved electronic signature. May Basel's personal certificate sign on the employer's behalf, or must each employer have its own approved signature?
   *Why:* it decides the signing design; the spec document cannot be written until this is answered (register Q1).
7. **Tax year 2027.** The filing deadline for tax year 2027 was 2026-08-31 and has passed. Basel wants a late acceptance for 2027. What is the procedure and the Tax Authority's practice for a late application, and what must we attach?
   *Why:* decides whether the first filing is late acceptance for 2027 or the 2028 filing (deadline 2027-08-31).

## B2. Annual reports (MUT-1891, MUT-1892)

10. **First reports.** Which annual reports and appendices (for example form 1301/1214 appendices, the profit-and-loss and balance-sheet forms 6111) should MTB3A produce first for the clients you file for, and in which order?
    *Why:* sets the scope of MUT-1891 and the list attached to the 6/2002 application (MUT-1892). Added 2026-12-13 by the epic planner; not yet in the Hebrew version below.

## C. Entity, VAT and licence (MUT-700, MUT-748)

8. **VAT file.** Basel's understanding is that Barmajiyat Ltd (a UK company) is an Israeli tax resident because an Israeli resident controls it. Can it open an Israeli VAT file (עוסק / תיק מע"מ), and what does that require?
   *Why:* decides whether Barmajiyat can invoice or charge VAT in Israel at all. This question has no ticket of its own; MUT-700 is the closest.
9. **Reseller or agent, licence and VAT.** For Israeli clients: (a) is Narabnd a reseller or an agent, and which fits; (b) how is the cost-plus-5% intercompany licence between Barmajiyat and Narabnd treated for VAT; (c) who issues the Israeli tax document to the client; and (d) how must the licence be worded so that it is not a sub-licence of the Tax Authority services, given clause 5(2) of the SHAAM commitment letter?
   *Why:* sets the licence agreement (MUT-748) and the entity switch (MUT-700).

---

## Hebrew version (DRAFT for Basel's review, not to be sent until approved)

> **טיוטה. טרם נשלח. נדרש אישור של באסל סדר, ניסוח ושמות לפני שליחה. כל עובדה בטקסט נלקחה ממסמכי הפרויקט; מה שלא נקבע שם מסומן בשאלה.**

שלום [שם רואה החשבון],

להלן שאלות בנוגע לרישום התוכנה מול רשות המסים ולטופס 101 האלקטרוני של באסל סאדר, בית תוכנה (יחיד). אודה לתשובה לכל שאלה לפי מספרה.

**סיכום**

| מס' | שאלה | משימה | חוסמת |
|---|---|---|---|
| 1 | מהו שינוי גרסה שמחייב רישום מחדש או הודעה בשירות מתעדכן באופן רציף (נספח ה' (ג)(2)), והאם ניתן לרשום "ליבת הפקה" יציבה? | MUT-567 | בקשת הרישום וכלל הגרסאות הבאות |
| 1ב | האם ניתן לשמור את המקור של המסמכים שהופקו בשירות נפרד שלנו בתל אביב, בלי לרשום גם אותו? | MUT-567, MAKH-45 | העברת המסמכים שהופקו ל-Makhzan ומה שנכתב ברישום על מקום שמירתם |
| 2 | האם נדרשות רשומות B100 ו-B110 לתוכנה שאינה מנהלת פנקס בשיטה כפולה? | MUT-567 | היקף ההצהרה על קובץ מבנה אחיד |
| 3 | הוראה 18ב: מי חייב בהודעה מוקדמת ובחתימה למסמך שנשלח בדרך דיגיטלית? | MUT-567 | זרימת השליחה ותנאי השימוש |
| 4 | מהי האגרה לרישום, ומהו זמן הטיפול בפועל? | MUT-567 | מועד הרישום והתכנון סביבו |
| 5 | האם עסק רשאי להפיק חשבוניות בתוכנה שפיתח בעצמו לפני רישומה? | MUT-567, MUT-639 | האם Barmajiyat מפיקה חשבוניות משלה לפני אישור הרישום |
| 6 | האם התעודה האישית של באסל סאדר יכולה לחתום טופס 101 בשם המעסיק, או שלכל מעסיק חייבת להיות חתימה אלקטרונית מאושרת משלו? | MUT-1887 | תכנון החתימה והמפרט |
| 7 | שנת המס 2027 (המועד 31.8.2026 חלף): מהו נוהל הגשה מאוחרת, ומה יש לצרף? | MUT-1888 | ההחלטה בין קבלה מאוחרת לשנת 2027 לבין שנת 2028 |
| 8 | האם Barmajiyat Ltd (חברה בריטית) יכולה לפתוח תיק מע"מ בישראל (עוסק), ומה נדרש לשם כך? | MUT-700 (אין משימה ייעודית) | מי מפיק חשבוניות ללקוחות בישראל ובאיזה תיק מע"מ |
| 9 | מודל מוכר או סוכן, רישיון בין החברות בתמחור עלות + 5% ומע"מ עליו, מי מנפיק מסמך המס בישראל, וניסוח הרישיון לאור האיסור על תת-רישיון של שע"ם | MUT-700, MUT-748 | הסכם הרישיון והחלפת הישות |

**א. רישום התוכנה (הוראה 36, נספח ה')**

1. מהו שינוי גרסה שמחייב רישום מחדש או הודעה לרשות, לפי נספח ה' (ג)(2), בשירות שמתעדכן באופן רציף? האם ניתן לרשום גרסה יציבה של "ליבת הפקה" ולשנות את השאר ללא רישום חדש?
   1ב. MTB3A תמשיך להפיק את המסמכים, למספר אותם, לחתום עליהם ולנהל את הספרים. האם ניתן לשמור את המקור של המסמכים שהופקו בשירות נפרד שגם אותו אנו מפעילים (Makhzan, ב-Google Cloud בתל אביב, עם גיבוי בישראל), בלי שהשירות הזה ייחשב חלק מהתוכנה הרשומה? האם התשובה שונה אם Makhzan שומר רק עותק, והמקור נשאר ב-MTB3A?
2. האם נדרשות רשומות B100 ו-B110 לתוכנה שאינה מנהלת פנקס בשיטה כפולה, ואם כן, האם הן נכללות בהצהרה על קובץ מבנה אחיד?
3. הוראה 18ב: בשליחת מסמכים בדואר אלקטרוני או בקישור, החתומים בחתימה אלקטרונית, על מי מוטלת חובת ההודעה המוקדמת והחתימה, על העסק המנפיק או על התוכנה? מה צריכים לכלול תנאי השימוש?
4. מהי האגרה לרישום, ומה זמן הטיפול בפועל?
5. האם עסק רשאי להפיק חשבוניות בתוכנה שפיתח בעצמו לפני שהתוכנה נרשמה? אם לא, מה מותר עד הרישום?

**ב. טופס 101 אלקטרוני**

6. לפי כללי 2026 המעסיק חותם על טופס ה-PDF הנעול בחתימה אלקטרונית מאושרת. האם התעודה האישית של באסל סאדר יכולה לחתום בשם המעסיק, או שלכל מעסיק חייבת להיות חתימה מאושרת משלו?
7. מועד ההגשה לשנת המס 2027 היה 31.8.2026 וחלף. באסל מבקש קבלה מאוחרת לשנת 2027. מהו הנוהל ומהי פרקטיקת רשות המסים בבקשה מאוחרת, ומה יש לצרף?

**ג. ישות, מע"מ ורישיון**

8. Barmajiyat Ltd היא חברה בריטית שנשלטת על ידי תושב ישראל; לפי הבנתנו היא תושבת ישראל לצורכי מס. האם יכולה לפתוח תיק מע"מ בישראל (עוסק), ומה נדרש לשם כך? [לאימות: מעמד התושבות]
9. לגבי לקוחות בישראל: (א) האם נאראבנד משמשת כמוכרת או כסוכנת, ואיזה מודל מתאים; (ב) כיצד מטופל מע"מ ברישיון בין החברות בתמחור עלות + 5%; (ג) מי מנפיק את מסמך המס ללקוח; (ד) כיצד לנסח את הרישיון כך שלא יהיה תת-רישיון של שירותי שע"ם, לאור סעיף 5(2) במכתב ההתחייבות.
10. חשבונית שדווחה בקובץ PCN874 וקיבלה מספר הקצאה רק לאחר ההגשה: האם די בקובץ מתוקן לאותה תקופה, או שנדרשות שורות ביטול ודיווח מחדש? וכשמספר המע"מ של הלקוח לא הודפס על החשבונית, האם נכון לדווח את השורה עם מספרו?
11. חשבונית ייצוא במע"מ בשיעור אפס בקובץ PCN874: היום היא מדווחת כשורת S או L. האם יש לדווח אותה כשורת Y (ייצוא), ובשירות לתושב חוץ: האם בשדה הצד שכנגד רושמים 999999999 או אפסים (נספח ג' לחוזר אומר את שניהם בהערה D), ואיזה תאריך רושמים כשאין רשימון? בייצוא טובין התוכנה אינה רושמת מספר ותאריך רשימון ייצוא: האם חובה לרשום אותם? ואם תקופה כבר הוגשה עם שורות S או L, האם יש לתקן אותה?
12. הוצאה מספק שאינו בישראל: היום, כשנרשמה לספק מדינה אחרת, ההוצאה אינה נכנסת לקובץ PCN874 בכלל. האם נכון, או שיש לדווח חלק מההוצאות האלה (ספק מהרשות הפלסטינית בשורת P, יבוא בשורת R, חשבונית עצמית בשורת C), ואם כן באילו תנאים ואיזה מידע חובה לרשום? לספק בלי מדינה רשומה אנחנו ממשיכים לדווח שורת T לפי מספר שעובר את ספרת הביקורת: האם זה מקובל? ואם תקופה כבר הוגשה עם שורת T לספק זר, האם יש לתקן אותה?

בברכה,
באסל סאדר
[חתימה]

---

## Notes

- Questions 1–5 are copied from MUT-567 (Jira MUT, read 2026-12-13). Questions 6 and 7 come from `filing-pack/register.md` (Q1, and the MUT-1888 decision) and `.claude/designs/mut-1887-electronic-form-101.md` §3 and §10. Question 9 comes from MUT-748, MUT-700, and the SHAAM rule in `registration/legal-prompt.md`.
- Question 8 has no ticket of its own. MUT-700 is the nearest; open a Jira task if Basel wants it tracked separately.
- Question 8's premise (the UK company is an Israeli tax resident) is Basel's understanding, not checked by a source in the repo. The question asks the accountant to confirm it.
- The Hebrew is a draft by the author of this file, not a reviewed text. Basel reviews and approves wording and names before anything is sent.
- Question 10 comes from MUT-2799. Question 11 comes from MUT-2872, question 12 from MUT-2890.
- Decided by Basel on 2027-01-02, so not a question in this list: on our own subscriptions, unused days are credited with the VAT paid on them, as Stripe does it (MUT-2750, `docs/operations/billing-tax.md`). It is his decision, not the accountant's answer; confirm it at the next meeting.
- Nothing in this list has been sent to the accountant or to the Tax Authority.
