import { describe, expect, it } from 'vitest';
import type { PilotEndMailVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { pilotDay, savedTime } from '../templates/pilot-end-copy.js';
import { readable } from '../../test/mail-text.js';

/**
 * MUT-1104 (ADR-388): the pilot-end mails in ar, en and he: the date in the locale's own months (Levantine Arabic), the
 * recap's numbers (zero rows hidden), the offer only where the plan puts it, the co-owner variant with no price, the
 * series' own opt-out link.
 */
const BASE: PilotEndMailVars = {
  role: 'creator',
  managerName: null,
  plan: 'business',
  endsOn: { year: 2027, month: 2, day: 28 },
  graceEndsOn: { year: 2027, month: 3, day: 7 },
  starterOn: { year: 2027, month: 3, day: 8 },
  recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 1100 },
  offer: { percentOff: 50, endsOn: { year: 2027, month: 2, day: 28 } },
  link: 'https://portal.example.test/?billing=true&pilot_mail=d7&step=subscribe',
  offLink: 'https://portal.example.test/mail-off?mail=pilot-end#tok',
};
const STAGES = ['d30', 'd14', 'd7', 'd1', 'end', 'grace-over'] as const;
const LOCALES = ['en', 'ar', 'he'] as const;
const render = (stage: (typeof STAGES)[number], locale: (typeof LOCALES)[number], vars: Partial<PilotEndMailVars> = {}) =>
  renderMail(`pilot-end-${stage}`, locale, { ...BASE, ...vars }, { to: 'person@example.test' });

describe('pilot-end mail copy', () => {
  it('names the end date in each language, with Levantine months in Arabic and Gregorian ones in Hebrew', () => {
    expect(pilotDay(BASE.endsOn, 'en')).toBe('Sunday, February 28, 2027');
    expect(pilotDay(BASE.endsOn, 'ar')).toContain('شباط');
    expect(pilotDay(BASE.endsOn, 'ar')).not.toContain('فبراير');
    expect(pilotDay(BASE.endsOn, 'he')).toContain('בפברואר');
    expect(render('d30', 'ar').text).toContain(pilotDay(BASE.endsOn, 'ar'));
    expect(render('d30', 'he').text).toContain(pilotDay(BASE.endsOn, 'he'));
  });

  it.each(LOCALES)('renders all six stages in %s with the recap, one button and the series opt-out', (locale) => {
    for (const stage of STAGES) {
      const mail = render(stage, locale);
      expect(mail.subject.length).toBeGreaterThan(0);
      expect(mail.text).toContain('137');
      expect(mail.text).toContain('41');
      expect(mail.text).toContain('https://portal.example.test/mail-off?mail=pilot-end#tok');
      expect(mail.html).toContain('https://portal.example.test/?billing=true&#38;pilot_mail=d7&#38;step=subscribe');
    }
  });

  it('puts the offer on the creator button from day 7, and not at day 30 or 14', () => {
    expect(render('d7', 'en').text).toContain('Business yearly · 50% off the first year');
    expect(render('d7', 'en').text).toContain('50% off the first year of a yearly plan, until Sunday, February 28, 2027.');
    expect(render('d30', 'en', { offer: null }).text).toContain('Choose a plan');
    expect(render('d30', 'en', { offer: null }).text).not.toContain('50%');
    expect(render('d7', 'ar').text).toContain('تجاري سنوي · خصم 50% على السنة الأولى');
    expect(render('d7', 'he').text).toContain('עסקי שנתי · 50% הנחה על השנה הראשונה');
  });

  it('tells the end-day mail how long the tier stays and when Starter starts', () => {
    const en = render('end', 'en').text;
    expect(en).toContain('Business stays on until Sunday, March 7, 2027. Starter from Monday, March 8, 2027.');
  });

  it('is the co-owner variant: who manages the plan, "View the plan", no price', () => {
    const mail = render('d7', 'en', { role: 'co-owner', managerName: 'Sima Khoury', offer: null });
    expect(mail.text).toContain('Managed by Sima Khoury.');
    expect(mail.text).toContain('View the plan');
    expect(mail.text).not.toContain('50%');
    expect(render('d7', 'ar', { role: 'co-owner', managerName: 'سيما', offer: null }).text).toContain('يديره سيما.');
    expect(render('d7', 'he', { role: 'co-owner', managerName: 'סימה', offer: null }).text).toContain('מנוהל על ידי סימה.');
  });

  it('hides a zero count and all of the recap when the pilot did nothing countable', () => {
    const noAllocations = render('d14', 'en', { recap: { transactions: 5, allocationNumbers: 0, minutesSaved: 0 } });
    expect(readable(noAllocations.text)).toContain('Transactions recorded: 5');
    expect(noAllocations.text).not.toContain('Allocation numbers');
    expect(noAllocations.text).not.toContain('Time saved');
    expect(render('d14', 'en', { recap: null }).text).not.toContain('Transactions recorded');
    expect(render('d14', 'en', { recap: null }).subject).toBe('14 days left in your pilot');
  });

  it('words the saved time as about N hours from an hour, else minutes, rounded down', () => {
    expect(savedTime(1100, 'en')).toBe('about 18 hours');
    expect(savedTime(60, 'en')).toBe('about 1 hour');
    expect(savedTime(59, 'en')).toBe('about 59 minutes');
    expect(savedTime(2 * 60 + 59, 'ar')).toBe('نحو ساعتين');
    expect(savedTime(1100, 'ar')).toBe('نحو 18 ساعة');
    expect(savedTime(5 * 60, 'ar')).toBe('نحو 5 ساعات');
    expect(savedTime(1100, 'he')).toBe('כ-18 שעות');
    expect(savedTime(125, 'he')).toBe('כשעתיים');
  });
});
