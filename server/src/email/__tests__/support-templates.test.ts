import { describe, expect, it } from 'vitest';
import type { SupportAlertMailVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { mailDay } from '../templates/copy.js';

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
    expect(mail.text).toContain(mailDay(REPLY_BY.day, locale));
    expect(mail.text).toContain('14:30');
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
    for (const line of lines) expect(mail.text).toContain(line);
    expect(mail.text).toContain('https://portal.example.test/support/abc');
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
      expect(mail.text).toContain('P1');
      expect(mail.text).toContain('14:30');
      expect(mail.text).toContain(ALERT.link);
      expect(mail.text).toContain('docs/operations/incident-procedure.md');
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
