import { describe, expect, it } from 'vitest';
import type { UserLocale } from '../../repositories/ports.js';
import type { TemplateVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { WORDS, buttonsOf, hrefsOf, linksOf, picturesOf, preheaderOf, seen } from '../../test/mail-html.js';

/** MUT-469: the welcome, in both variants and every language, from the approved deck. */
const PORTAL = 'https://portal.example.test';
const FRAME = { to: 'rana@studio.example', websiteOrigin: 'https://site.example.test' };
const STEPS = { client: `${PORTAL}/start/client?from=welcome`, income: `${PORTAL}/start/income?from=welcome`, owed: `${PORTAL}/start/owed?from=welcome` };
const IOS = 'https://apps.apple.com/app/id1';
const ANDROID = 'https://play.google.com/store/apps/details?id=x';
const vars = (over: Partial<TemplateVars['welcome']> = {}): TemplateVars['welcome'] => ({ variant: 'signup', steps: STEPS, stores: { ios: IOS, android: ANDROID }, ...over });
const render = (locale: UserLocale, v = vars()) => renderMail('welcome', locale, v, FRAME);

describe('welcome mail (MUT-469)', () => {
  it.each([
    ['ar', 'أهلًا بك في متابعة', 'حسابك جاهز. ابدأ بإضافة زبون.', 'أضف زبونًا', 'ردّ على هذه الرسالة وسيجيبك شخص من فريقنا.'],
    ['en', 'Welcome to MTB3A', 'Your account is ready. Start by adding a client.', 'Add a client', 'Reply to this email and a person will answer.'],
    ['he', 'ברוכים הבאים ל-MTB3A', 'החשבון מוכן. אפשר להתחיל בהוספת לקוח.', 'הוספת לקוח', 'השיבו להודעה זו, ואדם מהצוות יענה לכם.'],
  ] as const)('%s signup: the deck’s subject, preview line, button and sign-off', (locale, subject, preheader, step1, signoff) => {
    const mail = render(locale);
    expect(mail.subject).toBe(subject);
    expect(preheaderOf(mail.html)).toBe(preheader);
    expect(buttonsOf(mail.html)[0]?.label).toContain(step1);
    expect(seen(mail.html)).toContain(signoff);
    expect(mail.text).toContain(signoff);
  });

  it.each([
    ['ar', 'حسابك في متابعة جاهز', 'وافقنا على حسابك، وهو جاهز.', 'تسجيل الدخول'],
    ['en', 'Your MTB3A account is ready', "We approved your account. It's ready.", 'Sign in'],
    ['he', 'החשבון שלכם ב-MTB3A מוכן', 'אישרנו את החשבון שלכם, והוא מוכן.', 'התחברות'],
  ] as const)('%s approved: the approval line and Sign in', (locale, subject, body, signIn) => {
    const mail = render(locale, vars({ variant: 'approved', signInLink: `${PORTAL}/` }));
    expect(mail.subject).toBe(subject);
    expect(mail.text).toContain(body);
    expect(buttonsOf(mail.html).map((b) => b.label)).toEqual([signIn]);
  });

  it('has one button: step 1 in the signup variant, Sign in in the approved one; the other steps are links', () => {
    const signup = render('en').html;
    expect(buttonsOf(signup)).toEqual([{ label: '1. Add a client', href: STEPS.client }]);
    expect(hrefsOf(signup)).toEqual(expect.arrayContaining([STEPS.income, STEPS.owed]));
    const approved = render('en', vars({ variant: 'approved', signInLink: `${PORTAL}/` })).html;
    expect(buttonsOf(approved)).toEqual([{ label: 'Sign in', href: `${PORTAL}/` }]);
  });

  it('numbers the steps as text, so the order survives images off, and gives each link to copy in the text part', () => {
    const mail = render('en');
    Object.values(STEPS).forEach((href, i) => {
      expect(linksOf(mail.html).find((a) => a.href === href)?.label).toMatch(new RegExp(`^${i + 1}\\. \\S`));
      expect(mail.text.split('\n')).toContain(href);
    });
  });

  // The store badges are gone with the shared design (MUT-2849): each store is a link under the store's own name.
  it('links each store by its name, in English in every language; a store without a link is left out', () => {
    for (const locale of ['ar', 'en', 'he'] as const) {
      const links = linksOf(render(locale).html);
      expect(links).toContainEqual({ label: 'Download on the App Store', href: IOS });
      expect(links).toContainEqual({ label: 'Get it on Google Play', href: ANDROID });
    }
    const androidOnly = render('en', vars({ stores: { ios: null, android: ANDROID } }));
    expect(androidOnly.html + androidOnly.text).not.toContain('App Store');
    expect(androidOnly.html + androidOnly.text).not.toContain(IOS);
    expect(hrefsOf(androidOnly.html)).toContain(ANDROID);
  });

  it('leaves the whole apps row out when no store has a link', () => {
    const none = render('ar', vars({ stores: { ios: null, android: null } }));
    expect(none.html + none.text).not.toMatch(/Google Play|App Store/);
    expect(hrefsOf(none.html)).toEqual(Object.values(STEPS));
  });

  it('reads right to left in Arabic and Hebrew, and with pictures off still says who it is from', () => {
    for (const locale of ['ar', 'en', 'he'] as const) {
      const html = render(locale).html;
      expect(html).toContain(`dir="${locale === 'en' ? 'ltr' : 'rtl'}"`);
      expect(seen(html)).toContain(WORDS[locale].signature(locale === 'ar' ? 'متابعة' : 'MTB3A'));
      for (const tag of picturesOf(html)) expect(tag).toContain('alt="');
    }
  });

  it('names the plan and the trial\'s last day only when the account started on a card trial (MUT-2075)', () => {
    const trial = { plan: 'solo' as const, endDate: { year: 2026, month: 12, day: 22 } };
    const expected = {
      ar: ['«احترافي»', 'الثلاثاء، 22 كانون الأول 2026', 'نهاية التجربة المجانية'],
      en: ['Pro', 'Tuesday, December 22, 2026', 'Free trial ends'],
      he: ['מקצועי', 'יום שלישי, 22 בדצמבר 2026', 'הניסיון החינמי מסתיים'],
    } as const;
    for (const locale of ['ar', 'en', 'he'] as const) {
      const mail = render(locale, vars({ trial }));
      for (const fact of expected[locale]) expect(mail.text).toContain(fact);
      expect(mail.subject).toBe(render(locale).subject);
      expect(mail.text).not.toMatch(/\d+(\.\d+)?\s?(₪|ILS|USD|\$)|₪/);
      for (const fact of expected[locale]) expect(render(locale).text).not.toContain(fact);
    }
  });

  it('says nothing of a trial, a price or an amount without one', () => {
    for (const locale of ['ar', 'en', 'he'] as const) {
      const text = render(locale).text.toLowerCase();
      expect(text).not.toMatch(/\b(trial|price|ils|usd)\b|₪|تجرب|سعر|ניסיון|מחיר/);
    }
  });

  it('refuses an approved welcome with no sign-in link', () => {
    expect(() => render('en', vars({ variant: 'approved' }))).toThrow(/sign-in link/);
  });
});
