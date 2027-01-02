import { describe, expect, it } from 'vitest';
import type { SupportAlertMailVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { mailDay } from '../templates/copy.js';
import { readable } from '../../test/mail-text.js';

/**
 * MUT-1374 (ADR-476): the support desk's four mails in ar, en and he: the reply-by in 24-hour time with the locale's own
 * months (Levantine in Arabic), no promise sentence, the team's name or the staff's, a link only for a signed-in person, RTL
 * for ar and he, operator mails with no message text.
 */
const REPLY_BY = { day: { year: 2026, month: 12, day: 9 }, time: '14:30' };
const LOCALES = ['ar', 'en', 'he'] as const;
const ALERT: SupportAlertMailVars = { category: 'security', priority: 'P1', replyBy: REPLY_BY, minutesLeft: 40, link: 'https://portal.example.test/operator/support/abc', incidentProcedure: 'docs/operations/incident-procedure.md' };

describe('support-received', () => {
  it.each(LOCALES)('names the reply-by day and the 24-hour time in %s', (locale) => {
    const mail = renderMail('support-received', locale, { replyBy: REPLY_BY });
    expect(readable(mail.text)).toContain(mailDay(REPLY_BY.day, locale));
    expect(readable(mail.text)).toContain('14:30');
    expect(mail.text).not.toMatch(/\b(am|pm)\b/i);
  });

  it('writes the Arabic month the Levantine way, never the Gulf one', () => {
    const text = renderMail('support-received', 'ar', { replyBy: REPLY_BY }).text;
    expect(text).toContain('كانون الأول');
    expect(text).not.toContain('ديسمبر');
  });

  it('carries no promise sentence, no button and no link', () => {
    for (const locale of LOCALES) {
      const mail = renderMail('support-received', locale, { replyBy: REPLY_BY });
      expect(mail.html).not.toContain('<a ');
      expect(mail.text).not.toMatch(/https?:/);
    }
    expect(renderMail('support-received', 'en', { replyBy: REPLY_BY }).text).not.toMatch(/promise|guarantee|within/i);
  });

  it('renders right to left for Arabic and Hebrew, left to right for English', () => {
    expect(renderMail('support-received', 'ar', { replyBy: REPLY_BY }).html).toContain('dir="rtl"');
    expect(renderMail('support-received', 'he', { replyBy: REPLY_BY }).html).toContain('dir="rtl"');
    expect(renderMail('support-received', 'en', { replyBy: REPLY_BY }).html).toContain('dir="ltr"');
  });
});

describe('support-reply', () => {
  const lines = ['Please sign out and in again.', 'Tell us if it still fails.'];

  it.each(LOCALES)('carries the reply as plain lines and the thread link in %s', (locale) => {
    const mail = renderMail('support-reply', locale, { staffName: null, lines, link: 'https://portal.example.test/support/abc' });
    for (const line of lines) expect(readable(mail.text)).toContain(line);
    expect(readable(mail.text)).toContain('https://portal.example.test/support/abc');
  });

  it('says the team when there is no name, the name when there is one, and keeps the subject free of the text', () => {
    expect(renderMail('support-reply', 'en', { staffName: null, lines, link: null }).subject).toBe('Reply from MTB3A support');
    expect(renderMail('support-reply', 'ar', { staffName: null, lines, link: null }).subject).toBe('رد من دعم MTB3A');
    expect(renderMail('support-reply', 'he', { staffName: null, lines, link: null }).subject).toBe('תשובה מהתמיכה של MTB3A');
    expect(renderMail('support-reply', 'en', { staffName: 'Sara', lines, link: null }).subject).toBe('Reply from Sara');
    for (const locale of LOCALES) expect(renderMail('support-reply', locale, { staffName: 'Sara', lines, link: null }).subject).not.toContain('sign out');
  });

  it('a signed-out person gets the text only: no link, no button', () => {
    const mail = renderMail('support-reply', 'en', { staffName: null, lines, link: null });
    expect(mail.html).not.toContain('<a ');
    expect(mail.text).not.toMatch(/https?:/);
  });

  it('escapes HTML in the reply', () => {
    const mail = renderMail('support-reply', 'en', { staffName: null, lines: ['<script>alert(1)</script>'], link: null });
    expect(mail.html).not.toContain('<script>');
  });
});

describe('support-alert-p1 and support-nudge', () => {
  it.each(LOCALES)('carry the category, priority, time and console link in %s, and the incident procedure for security', (locale) => {
    for (const mail of [renderMail('support-alert-p1', locale, ALERT), renderMail('support-nudge', locale, { ...ALERT, stage: 'due_soon' }), renderMail('support-nudge', locale, { ...ALERT, stage: 'late' })]) {
      expect(readable(mail.text)).toContain('P1');
      expect(readable(mail.text)).toContain('14:30');
      expect(readable(mail.text)).toContain(ALERT.link);
      expect(readable(mail.text)).toContain('docs/operations/incident-procedure.md');
    }
  });

  it('names the working time left only while a reply is due soon', () => {
    expect(renderMail('support-nudge', 'en', { ...ALERT, stage: 'due_soon' }).text).toContain('about 40 minutes');
    expect(renderMail('support-nudge', 'en', { ...ALERT, stage: 'late', minutesLeft: null }).text).not.toContain('Time left');
  });

  it('leaves the incident line out of a thread that is not security', () => {
    expect(renderMail('support-alert-p1', 'en', { ...ALERT, category: 'signin', incidentProcedure: null }).text).not.toContain('Incident procedure');
  });

  it('subjects tell the stage and the category', () => {
    expect(renderMail('support-alert-p1', 'en', ALERT).subject).toBe('New P1 message · Security');
    expect(renderMail('support-nudge', 'en', { ...ALERT, stage: 'late' }).subject).toBe('Reply late · Security');
    expect(renderMail('support-nudge', 'he', { ...ALERT, stage: 'late' }).html).toContain('dir="rtl"');
  });
});

/** MUT-1246 (ADR-478): Monday's numbers: this week against last, dashes for what could not be measured, nothing but numbers. */
describe('support-weekly', () => {
  const none = { opened: 0, withinPromisePercent: null, p1MedianMinutes: null, threadsPerCustomer: null, costPerCustomerMinor: null, outcomes: { product_fix: 0, guide: 0, answer: 0 } };
  const WEEK = {
    from: { year: 2026, month: 12, day: 1 },
    to: { year: 2026, month: 12, day: 7 },
    last: { opened: 12, withinPromisePercent: 92, p1MedianMinutes: 95, threadsPerCustomer: 0.4, costPerCustomerMinor: 250, outcomes: { product_fix: 2, guide: 4, answer: 6 } },
    before: none,
  };

  it.each(LOCALES)('names the week and puts each number beside the week before in %s', (locale) => {
    const mail = renderMail('support-weekly', locale, WEEK);
    expect(readable(mail.text)).toContain(mailDay(WEEK.from, locale));
    expect(readable(mail.text)).toContain(mailDay(WEEK.to, locale));
    expect(mail.text).toMatch(/12 · \S+ 0/);
    expect(readable(mail.text)).toContain('92% · ');
    expect(readable(mail.text)).toContain('0.4 · ');
    expect(readable(mail.text)).toContain('₪2.5 · ');
    expect(readable(mail.text)).toContain('2 · 4 · 6 · ');
    expect(readable(mail.text)).toContain('– ');
  });

  it('writes minutes and a dash for what is not measured, in English', () => {
    const text = readable(renderMail('support-weekly', 'en', WEEK).text);
    expect(text).toContain('P1 median first reply: 95 min · was –');
    expect(text).toContain('Within promise: 92% · was –');
  });

  it('is right to left in Arabic and Hebrew, carries no link and no button, and never a name or a text', () => {
    expect(renderMail('support-weekly', 'ar', WEEK).html).toContain('dir="rtl"');
    expect(renderMail('support-weekly', 'he', WEEK).html).toContain('dir="rtl"');
    for (const locale of LOCALES) {
      const mail = renderMail('support-weekly', locale, WEEK);
      expect(mail.html).not.toContain('<a ');
      expect(mail.text).not.toMatch(/https?:/);
    }
  });

  it('writes the Arabic month the Levantine way', () => {
    expect(renderMail('support-weekly', 'ar', WEEK).text).toContain('كانون الأول');
  });
});
