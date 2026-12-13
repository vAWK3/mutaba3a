import { createHash } from 'node:crypto';

/**
 * MUT-1902 (rules ב.2.ה–ו): the Tax Authority's words, verbatim. The declaration is signed in Hebrew in every UI
 * language, with the employer's name in place of «שם המעסיק»; the aids in Arabic and English are the portal's, never
 * stored here. Nobody edits these strings: a change of wording is a rules update (FORM_101_RULES_VERSION).
 */
export const DECLARATION_HE_TEMPLATE =
  'אני מצהיר/ה בזאת כי הפרטים שמסרתי בטופס זה הינם מלאים ונכונים. ידוע לי כי נכונות ואמיתות המידע שמולא בטופס הינן באחריותי האישית והמלאה בלבד. ידוע לי שהשמטה או מסירת פרטים לא נכונים הינה עבירה על פקודת מס הכנסה, ואני מתחייב/ת להודיע ל‑{employer} על כל שינוי שיחול בפרטי האישיים ובפרטים שמולאו על ידי בטופס לא יאוחר משבוע ימים מתאריך השינוי';

/** The line on the employee's copy (rule ב.2.ו). */
export const EMPLOYEE_COPY_LINE_HE = 'מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק';

export function declarationText(employerName: string): string {
  return DECLARATION_HE_TEMPLATE.replace('{employer}', employerName.trim());
}

/** SHA-256 (hex) of the exact text the employee agreed to: the archive proves what was signed. */
export function declarationHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
