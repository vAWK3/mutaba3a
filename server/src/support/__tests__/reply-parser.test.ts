import { describe, expect, it } from 'vitest';
import { stripReply } from '../reply-parser.js';

/** MUT-1242 (ADR-477): quoted history and signatures cut, in Gmail, Outlook and Apple Mail, in ar, en and he. */
const HISTORY_EN = 'Open Settings.\nThen tap Save.';

describe('stripReply', () => {
  it('Gmail, en: cuts at "On … wrote:" and drops the > lines', () => {
    const mail = `Thanks, that worked.\nOne more thing.\n\nOn Tue, 8 Dec 2026 at 10:00, MTB3A Support <support@mtb3a.com> wrote:\n> ${HISTORY_EN.split('\n').join('\n> ')}\n`;
    expect(stripReply(mail)).toBe('Thanks, that worked.\nOne more thing.');
  });

  it('Gmail, en: a header that wraps onto the next line', () => {
    const mail = 'Works now.\n\nOn Tue, 8 Dec 2026 at 10:00, MTB3A Support <reply+0123456789abcdef0123456789abcdef@mtb3a.cloud>\nwrote:\n> Open Settings.';
    expect(stripReply(mail)).toBe('Works now.');
  });

  it('Gmail, ar: cuts at "كتب …:" behind bidi marks', () => {
    const mail = 'شكراً، اشتغل الحل.\n\n‫في الثلاثاء، 8 كانون الأول 2026 في 10:00، كتب دعم MTB3A <support@mtb3a.com>:‬\n> افتح الإعدادات.';
    expect(stripReply(mail)).toBe('شكراً، اشتغل الحل.');
  });

  it('Gmail, he: cuts at "כתב …:"', () => {
    const mail = 'תודה, זה עבד.\n\n‫ב-יום ג׳, 8 בדצמ׳ 2026 ב-10:00 ‪תמיכה MTB3A‬ ‏<‪support@mtb3a.com‬>‏ כתב:‬\n> פתח הגדרות.';
    expect(stripReply(mail)).toBe('תודה, זה עבד.');
  });

  it('Outlook, en: cuts at the From/Sent header block and the signature before it', () => {
    const mail = 'It still fails.\n\nSent from Outlook for Android\n________________________________\nFrom: MTB3A Support <support@mtb3a.com>\nSent: Tuesday, December 8, 2026 10:00 AM\nTo: me\nSubject: Reply from MTB3A support\n\nOpen Settings.';
    expect(stripReply(mail)).toBe('It still fails.');
  });

  it('Outlook, ar and he: the localized header block', () => {
    expect(stripReply('ما زال لا يعمل.\n\nمن: دعم MTB3A\nتم الإرسال: الثلاثاء\nإلى: أنا\nالموضوع: رد\n\nافتح الإعدادات.')).toBe('ما زال لا يعمل.');
    expect(stripReply('עדיין לא עובד.\n\nמאת: תמיכה MTB3A\nנשלח: יום שלישי\nאל: אני\nנושא: תשובה\n\nפתח הגדרות.')).toBe('עדיין לא עובד.');
  });

  it('Outlook: -----Original Message-----', () => {
    expect(stripReply('Yes please.\n\n-----Original Message-----\nFrom: x\nSent: y\n\nOpen Settings.')).toBe('Yes please.');
  });

  it('Apple Mail: "On <date>, at <time>, <name> wrote:" in en, ar and he', () => {
    expect(stripReply('Done.\n\nOn Dec 8, 2026, at 10:00, MTB3A Support <support@mtb3a.com> wrote:\n\n> Open Settings.')).toBe('Done.');
    expect(stripReply('تم.\n\nفي ٨ ديسمبر ٢٠٢٦، في ١٠:٠٠ ص، كتب دعم MTB3A <support@mtb3a.com>:\n\n> افتح الإعدادات.')).toBe('تم.');
    expect(stripReply('בוצע.\n\nב-8 בדצמ׳ 2026, בשעה 10:00, ‏תמיכה MTB3A <support@mtb3a.com>‏ כתב:\n\n> פתח הגדרות.')).toBe('בוצע.');
  });

  it('cuts a signature: "-- ", "Sent from my iPhone" and the ar and he equivalents', () => {
    expect(stripReply('Thanks\n-- \nBasel\n0501234567')).toBe('Thanks');
    expect(stripReply('Thanks\n\nSent from my iPhone')).toBe('Thanks');
    expect(stripReply('شكراً\n\nتم الإرسال من جهاز iPhone')).toBe('شكراً');
    expect(stripReply('תודה\n\nנשלח מה-iPhone שלי')).toBe('תודה');
  });

  it('keeps a plain reply whole and is empty only when it is all history', () => {
    expect(stripReply('Line one\n\nLine two')).toBe('Line one\n\nLine two');
    expect(stripReply('> only quoted\n> history')).toBe('');
  });

  it('keeps a body of a thousand lines to the desk\'s message limit', () => {
    expect(stripReply('x'.repeat(9000)).length).toBe(5000);
  });
});
