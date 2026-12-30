import { describe, expect, it } from 'vitest';
import type { UserLocale } from '../../repositories/ports.js';
import type { TemplateVars } from '../ports.js';
import { MAIL_ART_PATH } from '../templates/look.js';
import { renderMail } from '../templates/index.js';

/** MUT-469: the welcome, in both variants and every language, from the approved deck. */
const PORTAL = 'https://portal.example.test';
const ART = 'https://art.example.test';
const FRAME = { to: 'rana@studio.example', artOrigin: ART, websiteOrigin: 'https://site.example.test' };
const STEPS = { client: `${PORTAL}/start/client?from=welcome`, income: `${PORTAL}/start/income?from=welcome`, owed: `${PORTAL}/start/owed?from=welcome` };
const IOS = 'https://apps.apple.com/app/id1';
const ANDROID = 'https://play.google.com/store/apps/details?id=x';
const vars = (over: Partial<TemplateVars['welcome']> = {}): TemplateVars['welcome'] => ({ variant: 'signup', steps: STEPS, stores: { ios: IOS, android: ANDROID }, ...over });
const render = (locale: UserLocale, v = vars()) => renderMail('welcome', locale, v, FRAME);
const imgs = (html: string) => [...html.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
const attr = (tag: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];

describe('welcome mail (MUT-469)', () => {
  it.each([
    ['ar', 'أهلًا بك في متابعة', 'حسابك جاهز. ابدأ بإضافة زبون.', 'أضف زبونًا', 'ردّ على هذه الرسالة وسيجيبك شخص من فريقنا.'],
    ['en', 'Welcome to MTB3A', 'Your account is ready. Start by adding a client.', 'Add a client', 'Reply to this email and a person will answer.'],
    ['he', 'ברוכים הבאים ל-MTB3A', 'החשבון מוכן. אפשר להתחיל בהוספת לקוח.', 'הוספת לקוח', 'השיבו להודעה זו, ואדם מהצוות יענה לכם.'],
  ] as const)('%s signup: the deck’s subject, preview line, button and sign-off', (locale, subject, preheader, step1, signoff) => {
    const mail = render(locale);
    expect(mail.subject).toBe(subject);
    expect(mail.html).toContain(preheader);
    expect(mail.html).toContain(step1);
    expect(mail.html).toContain(signoff);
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
    expect(mail.html).toContain(`>${signIn}</a>`);
  });

  it('has one button: step 1 in the signup variant, Sign in in the approved one; the other steps are links', () => {
    const buttons = (html: string) => [...html.matchAll(/<a [^>]*padding:14px 28px[^>]*href|<a href="([^"]*)" style="display:inline-block;padding:14px 28px/g)];
    const signup = render('en').html;
    expect(buttons(signup)).toHaveLength(1);
    expect(signup).toMatch(new RegExp(`<a href="${STEPS.client.replace(/[?.]/g, '\\$&')}" style="display:inline-block;padding:14px 28px`));
    const approved = render('en', vars({ variant: 'approved', signInLink: `${PORTAL}/` })).html;
    expect(buttons(approved)).toHaveLength(1);
    expect(approved).toMatch(new RegExp(`<a href="${PORTAL}/" style="display:inline-block;padding:14px 28px`));
    expect(approved).not.toMatch(new RegExp(`<a href="${STEPS.client.replace(/[?.]/g, '\\$&')}" style="display:inline-block`));
  });

  it('numbers the steps as text, so the order survives images off, and prints each link to copy', () => {
    const html = render('en').html;
    expect(html).toMatch(/<span[^>]*>1<\/span>/);
    expect(html).toMatch(/<span[^>]*>2<\/span>/);
    expect(html).toMatch(/<span[^>]*>3<\/span>/);
    for (const link of Object.values(STEPS)) expect(html).toContain(`<bdi dir="ltr">${link}</bdi>`);
  });

  it('shows the official badge of each store with a link and alt text; a store without a link is left out', () => {
    const both = imgs(render('en').html).map((tag) => attr(tag, 'alt'));
    expect(both).toContain('Download on the App Store');
    expect(both).toContain('Get it on Google Play');
    const androidOnly = render('en', vars({ stores: { ios: null, android: ANDROID } })).html;
    expect(imgs(androidOnly).map((tag) => attr(tag, 'alt'))).not.toContain('Download on the App Store');
    expect(androidOnly).toContain(`href="${ANDROID}"`);
    expect(androidOnly).not.toContain(IOS);
  });

  it('uses the English badges and their alt text in every language', () => {
    for (const locale of ['ar', 'en', 'he'] as const) {
      const html = render(locale).html;
      expect(html).toContain('/badge-app-store-en-2x.png');
      expect(html).toContain('/badge-google-play-en-2x.png');
      expect(html).not.toMatch(/badge-(app-store|google-play)-(ar|he)-/);
      const alts = imgs(html).map((tag) => attr(tag, 'alt'));
      expect(alts).toContain('Download on the App Store');
      expect(alts).toContain('Get it on Google Play');
    }
  });

  it('leaves the whole apps row out when no store has a link', () => {
    const none = render('ar', vars({ stores: { ios: null, android: null } }));
    expect(none.html).not.toContain('data-apps');
    expect(none.text).not.toContain('Google Play');
    expect(none.html).not.toContain('badge-');
  });

  it('draws the mirrored header and the rising-line chip in Arabic and Hebrew, the plain ones in English', () => {
    for (const locale of ['ar', 'he'] as const) {
      const html = render(locale).html;
      expect(html).toContain(`${ART}${MAIL_ART_PATH}mail-header-hello-onboarding-rtl-2x.png`);
      expect(html).toContain(`${ART}${MAIL_ART_PATH}chip-insights-hello-rtl-2x.png`);
      expect(html).toContain('dir="rtl"');
    }
    const en = render('en').html;
    expect(en).toContain(`${ART}${MAIL_ART_PATH}mail-header-hello-onboarding-2x.png`);
    expect(en).toContain(`${ART}${MAIL_ART_PATH}chip-insights-hello-2x.png`);
  });

  it('with images off, every picture still has its words (alt text), including the badges', () => {
    for (const locale of ['ar', 'en', 'he'] as const) {
      for (const tag of imgs(render(locale).html)) expect(attr(tag, 'alt')?.trim()).toBeTruthy();
    }
    expect(imgs(render('ar').html).map((t) => attr(t, 'alt'))).toContain('أيقونة زبون');
    expect(imgs(render('ar').html).map((t) => attr(t, 'alt'))).toContain('باب مفتوح ومسار منقّط يؤدي إليه');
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
