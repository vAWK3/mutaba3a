import { inquiryRecord, reasonLabel, shortDate } from '../../support/inquiry-words.js';
import { docTypeName } from '../../issuing/labels.js';
import type { IssuedDocType } from '../../issuing/types.js';
import type { UserLocale } from '../../repositories/ports.js';
import { categoryOptOut } from './opt-out.js';
import { guideMailOf, guideTextOf } from '../../weekly-guide/catalog.js';
import { pilotEndBody } from './pilot-end-copy.js';
import { accountantTrialBody } from './accountant-trial-copy.js';
import { cardTrialChargedBody, cardTrialDay, cardTrialReminderBody, planName } from './card-trial-copy.js';
import { reviewOpenBody } from './review-copy.js';
import { supportAlertBody, supportCallBody, supportDigestBody, supportReceivedBody, supportReplyBody, supportWeeklyBody } from './support-copy.js';
import { formatMinor } from '../../billing/money.js';
import { ARABIC_LOCALE, HEBREW_LOCALE } from '../../dates.js';
import type { CalendarDay, MailMoney, MailOffer, MailSummaryProfile, MailTemplateId, TaxIdentityMailField, TemplateVars, WelcomeTrial } from '../ports.js';
import type { CustomerMailBody, Inline, MailBody } from './layout.js';
import type { CustomerTemplateId } from './look.js';

/**
 * MUT-359: every mail's words, English and Arabic side by side (brief §8.4). Server-generated strings, so a record
 * per language is enough (precedent: PERSONAL_PROFILE_NAME); there is no i18n library on the server. Arabic is the
 * default wherever a caller has no language (ADR-077). No amount, currency or date ever appears (ADR-159 §5), except
 * the deletion day of `account-closing` (MUT-333, ADR-188), never a money date, and the launch offer's percent and
 * last day in the trial mails and the renewal price and day of `offer-renewing-soon` (MUT-525, ADR-237), and the plan,
 * price, days and card digits of the `card-trial-*` mails (MUT-1356, ADR-528).
 *
 * MUT-468 (plan §4): each customer mail also has a headline and an inbox preview line, in the approved mail kit's
 * shape, with the kit's sample facts corrected. Subjects are unchanged.
 */
type Copy<T extends MailTemplateId> = Record<UserLocale, (vars: TemplateVars[T]) => T extends CustomerTemplateId ? CustomerMailBody : MailBody>;

/** "1 hour", "24 hours". */
function enHours(n: number): string {
  return n === 1 ? '1 hour' : `${n} hours`;
}

/** Arabic counted noun: واحدة / مثنى / 3–10 جمع / 11+ مفرد منصوب. */
function arHours(n: number): string {
  if (n === 1) return 'ساعة واحدة';
  if (n === 2) return 'ساعتين';
  if (n >= 3 && n <= 10) return `${n} ساعات`;
  return `${n} ساعة`;
}

/** "1 minute", "10 minutes". */
function enMinutes(n: number): string {
  return n === 1 ? '1 minute' : `${n} minutes`;
}

/** Arabic counted noun: دقيقة واحدة / دقيقتين / 3–10 دقائق / 11+ دقيقة. */
function arMinutes(n: number): string {
  if (n === 1) return 'دقيقة واحدة';
  if (n === 2) return 'دقيقتين';
  if (n >= 3 && n <= 10) return `${n} دقائق`;
  return `${n} دقيقة`;
}

/** "1 day", "3 days". */
function enDays(n: number): string {
  return n === 1 ? '1 day' : `${n} days`;
}

/** Arabic counted noun: يوم واحد / يومين / 3–10 أيام / 11+ يومًا. */
function arDays(n: number): string {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومين';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

/** Hebrew counted nouns: one, dual, then the plural (D9). */
function heHours(n: number): string {
  return n === 1 ? 'שעה אחת' : n === 2 ? 'שעתיים' : `${n} שעות`;
}

function heMinutes(n: number): string {
  return n === 1 ? 'דקה אחת' : n === 2 ? 'שתי דקות' : `${n} דקות`;
}

function heDays(n: number): string {
  return n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : `${n} ימים`;
}

function heEntries(n: number): string {
  return n === 1 ? 'רשומה אחת' : n === 2 ? 'שתי רשומות' : `${n} רשומות`;
}

/** The locale's Intl tag (ADR-253 for Arabic's Levantine months). */
function intlTag(locale: UserLocale): string {
  return locale === 'ar' ? ARABIC_LOCALE : locale === 'he' ? HEBREW_LOCALE : 'en-US';
}

const IGNORE: Record<UserLocale, string> = {
  en: "Didn't ask for this? Ignore this email.",
  ar: 'لم تطلب ذلك؟ تجاهل هذه الرسالة.',
  he: 'לא ביקשתם זאת? התעלמו מהודעה זו.',
};

const finishSignup: Copy<'finish-signup'> = {
  en: ({ link, validHours }) => ({
    subject: 'Finish creating your MTB3A account',
    preheader: 'Set a password and your account is ready.',
    headline: 'One step left: set your password',
    intro: [
      [`Set your password to finish. The link works once and expires in ${enHours(validHours)}.`],
    ],
    action: { label: 'Set your password', href: link },
    outro: [["Didn't sign up? Ignore this email."]],
  }),
  ar: ({ link, validHours }) => ({
    subject: 'أكمل إنشاء حسابك في متابعة',
    preheader: 'عيّن كلمة المرور ويصبح حسابك جاهزًا.',
    headline: 'خطوة أخيرة: عيّن كلمة المرور',
    intro: [
      [`عيّن كلمة المرور لإكمال الحساب. يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arHours(validHours)}.`],
    ],
    action: { label: 'تعيين كلمة المرور', href: link },
    outro: [['لم تطلب إنشاء حساب؟ تجاهل هذه الرسالة.']],
  }),
  he: ({ link, validHours }) => ({
    subject: 'השלמת יצירת חשבון MTB3A',
    preheader: 'הגדירו סיסמה והחשבון יהיה מוכן.',
    headline: 'שלב אחד נותר: הגדרת סיסמה',
    intro: [
      [`הגדירו סיסמה כדי להשלים. הקישור תקף לשימוש חד-פעמי ותוקפו יפוג בעוד ${heHours(validHours)}.`],
    ],
    action: { label: 'הגדרת סיסמה', href: link },
    outro: [['לא נרשמתם? התעלמו מהודעה זו.']],
  }),
};

const accountExists: Copy<'account-exists'> = {
  en: ({ signInLink, recoverLink }) => ({
    subject: 'You already have an MTB3A account',
    preheader: 'Sign in instead of signing up.',
    headline: 'You already have an account',
    intro: [["Someone asked to create an MTB3A account with this email address, but you already have one. If it was you, sign in, or set a new password if you've forgotten it."]],
    action: { label: 'Sign in', href: signInLink },
    secondary: { label: 'Forgot your password?', href: recoverLink },
    outro: [["If this wasn't you, you can ignore this email. Nothing has changed."]],
  }),
  ar: ({ signInLink, recoverLink }) => ({
    subject: 'لديك حساب في متابعة بالفعل',
    preheader: 'سجّل الدخول بدلًا من إنشاء حساب جديد.',
    headline: 'لديك حساب بالفعل',
    intro: [['طلب أحدهم إنشاء حساب في متابعة بعنوان البريد هذا، لكن لديك حساب بالفعل. إن كنت أنت، فسجّل الدخول، أو عيّن كلمة مرور جديدة إذا نسيتها.']],
    action: { label: 'تسجيل الدخول', href: signInLink },
    secondary: { label: 'نسيت كلمة المرور؟', href: recoverLink },
    outro: [['إذا لم تكن أنت، يمكنك تجاهل هذه الرسالة. لم يتغير شيء.']],
  }),
  he: ({ signInLink, recoverLink }) => ({
    subject: 'יש לכם כבר חשבון ב-MTB3A',
    preheader: 'התחברו במקום ליצור חשבון חדש.',
    headline: 'יש לכם כבר חשבון',
    intro: [['מישהו ביקש ליצור חשבון MTB3A בכתובת הדוא״ל הזו, אך כבר יש לכם חשבון. אם הבקשה הגיעה מכם, התחברו, או הגדירו סיסמה חדשה אם שכחתם אותה.']],
    action: { label: 'התחברות', href: signInLink },
    secondary: { label: 'שכחתם את הסיסמה?', href: recoverLink },
    outro: [['אם הבקשה לא הגיעה מכם, התעלמו מהודעה זו. לא השתנה דבר.']],
  }),
};

const resetPassword: Copy<'reset-password'> = {
  en: ({ link, validHours }) => ({
    subject: 'Set a new MTB3A password',
    preheader: `The link works once, for ${enHours(validHours)}.`,
    headline: 'Set a new password',
    intro: [
      ['Someone asked to set a new password for the MTB3A account with this email address.'],
      [`The link works once and expires in ${enHours(validHours)}.`],
    ],
    action: { label: 'Set a new password', href: link },
    outro: [["Didn't ask for this? Ignore this email and your password stays the same."]],
  }),
  ar: ({ link, validHours }) => ({
    subject: 'عيّن كلمة مرور جديدة لحسابك في متابعة',
    preheader: `يعمل الرابط مرة واحدة، لمدة ${arHours(validHours)}.`,
    headline: 'عيّن كلمة مرور جديدة',
    intro: [
      ['طلب أحدهم تعيين كلمة مرور جديدة لحساب متابعة المرتبط بعنوان البريد هذا.'],
      [`يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arHours(validHours)}.`],
    ],
    action: { label: 'تعيين كلمة مرور جديدة', href: link },
    outro: [['لم تطلب ذلك؟ تجاهل هذه الرسالة وستبقى كلمة مرورك كما هي.']],
  }),
  he: ({ link, validHours }) => ({
    subject: 'הגדרת סיסמה חדשה ל-MTB3A',
    preheader: `הקישור תקף לשימוש חד-פעמי, למשך ${heHours(validHours)}.`,
    headline: 'הגדרת סיסמה חדשה',
    intro: [
      ['מישהו ביקש להגדיר סיסמה חדשה לחשבון MTB3A המשויך לכתובת הדוא״ל הזו.'],
      [`הקישור תקף לשימוש חד-פעמי ותוקפו יפוג בעוד ${heHours(validHours)}.`],
    ],
    action: { label: 'הגדרת סיסמה חדשה', href: link },
    outro: [['לא ביקשתם זאת? התעלמו מהודעה זו, והסיסמה שלכם תישאר כפי שהיא.']],
  }),
};

/** `barmajiyat` (MUT-2598, SIGNUP_BARMAJIYAT_ONLY): the link asks for a Barmajiyat account, not a password. */
const finishSetup: Copy<'finish-setup'> = {
  en: ({ link, validHours, barmajiyat }) => ({
    subject: 'Finish setting up your MTB3A account',
    preheader: barmajiyat ? 'Sign in to start.' : 'Set a password to start.',
    headline: 'Your account is almost ready',
    intro: [
      [barmajiyat ? 'Your MTB3A account is waiting for you to sign in with your Barmajiyat account.' : 'Your MTB3A account is waiting for you to set a password.'],
      [`The link works once and expires in ${enHours(validHours)}.`],
    ],
    action: { label: barmajiyat ? 'Sign in' : 'Set your password', href: link },
    outro: [[IGNORE.en]],
  }),
  ar: ({ link, validHours, barmajiyat }) => ({
    subject: 'أكمل إعداد حسابك في متابعة',
    preheader: barmajiyat ? 'سجّل الدخول لتبدأ.' : 'عيّن كلمة المرور لتبدأ.',
    headline: 'حسابك شبه جاهز',
    intro: [
      [barmajiyat ? 'حسابك في متابعة بانتظار أن تدخل بحساب برمجيات.' : 'حسابك في متابعة بانتظار أن تعيّن كلمة المرور.'],
      [`يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arHours(validHours)}.`],
    ],
    action: { label: barmajiyat ? 'تسجيل الدخول' : 'تعيين كلمة المرور', href: link },
    outro: [[IGNORE.ar]],
  }),
  he: ({ link, validHours, barmajiyat }) => ({
    subject: 'השלמת הגדרת חשבון MTB3A',
    preheader: barmajiyat ? 'היכנסו כדי להתחיל.' : 'הגדירו סיסמה כדי להתחיל.',
    headline: 'החשבון שלכם כמעט מוכן',
    intro: [
      [barmajiyat ? 'חשבון MTB3A שלכם ממתין לכניסה עם חשבון Barmajiyat.' : 'חשבון MTB3A שלכם ממתין להגדרת סיסמה.'],
      [`הקישור תקף לשימוש חד-פעמי ותוקפו יפוג בעוד ${heHours(validHours)}.`],
    ],
    action: { label: barmajiyat ? 'כניסה' : 'הגדרת סיסמה', href: link },
    outro: [[IGNORE.he]],
  }),
};

const passwordChanged: Copy<'password-changed'> = {
  en: ({ first, signInLink }) => ({
    subject: first ? 'Your MTB3A password is set' : 'Your MTB3A password was changed',
    preheader: "If this was you, there's nothing to do.",
    headline: first ? 'Your password is set' : 'Your password was changed',
    intro: [
      [first ? 'The password for your MTB3A account was just set. You can sign in with it now.' : 'The password for your MTB3A account was just changed, and your other devices were signed out.'],
      ['If this was you, there is nothing else to do.'],
    ],
    action: { label: 'Sign in', href: signInLink },
    outro: [["If this wasn't you, set a new password from the sign-in page right away, then reply to this email so we can help."]],
  }),
  ar: ({ first, signInLink }) => ({
    subject: first ? 'عُيّنت كلمة مرور حسابك في متابعة' : 'تغيّرت كلمة مرور حسابك في متابعة',
    preheader: 'إن كنت أنت، فلا يلزمك أي إجراء.',
    headline: first ? 'عُيّنت كلمة المرور' : 'تغيّرت كلمة المرور',
    intro: [
      [first ? 'عُيّنت للتو كلمة مرور حسابك في متابعة. يمكنك تسجيل الدخول بها الآن.' : 'تغيّرت للتو كلمة مرور حسابك في متابعة، وسُجّل خروج أجهزتك الأخرى.'],
      ['إذا كنت أنت من فعل ذلك، فلا يلزمك أي إجراء آخر.'],
    ],
    action: { label: 'تسجيل الدخول', href: signInLink },
    outro: [['إذا لم تكن أنت، فعيّن كلمة مرور جديدة من صفحة تسجيل الدخول فورًا، ثم ردّ على هذه الرسالة لنساعدك.']],
  }),
  he: ({ first, signInLink }) => ({
    subject: first ? 'הסיסמה לחשבון MTB3A הוגדרה' : 'הסיסמה לחשבון MTB3A שונתה',
    preheader: 'אם זה בוצע על ידכם, אין צורך לעשות דבר.',
    headline: first ? 'הסיסמה הוגדרה' : 'הסיסמה שונתה',
    intro: [
      [first ? 'הסיסמה לחשבון MTB3A הוגדרה זה עתה. ניתן להתחבר באמצעותה כעת.' : 'הסיסמה לחשבון MTB3A שונתה זה עתה, ונותקו שאר המכשירים.'],
      ['אם זה בוצע על ידכם, אין צורך בפעולה נוספת.'],
    ],
    action: { label: 'התחברות', href: signInLink },
    outro: [['אם הפעולה לא בוצעה על ידכם, הגדירו מיד סיסמה חדשה מדף ההתחברות, ואז השיבו להודעה זו כדי שנוכל לעזור.']],
  }),
};

const accountUnderReview: Copy<'account-under-review'> = {
  en: () => ({
    subject: "We're reviewing your MTB3A account",
    preheader: "We'll email you within two working days.",
    headline: "We're reviewing your account",
    intro: [
      ['Thanks for creating an MTB3A account.'],
      ["We'll email you within two working days."],
    ],
  }),
  ar: () => ({
    subject: 'نراجع حسابك في متابعة',
    preheader: 'سنراسلك خلال يومَي عمل.',
    headline: 'نراجع حسابك',
    intro: [
      ['شكرًا لإنشاء حساب في متابعة.'],
      ['سنراسلك خلال يومَي عمل.'],
    ],
  }),
  he: () => ({
    subject: 'החשבון שלכם ב-MTB3A נמצא בבדיקה',
    preheader: 'נשלח לכם הודעה תוך שני ימי עסקים.',
    headline: 'החשבון שלכם נמצא בבדיקה',
    intro: [
      ['תודה על יצירת חשבון MTB3A.'],
      ['נשלח לכם הודעה תוך שני ימי עסקים.'],
    ],
  }),
};

const accountReady: Copy<'account-ready'> = {
  en: ({ signInLink }) => ({
    subject: 'Your MTB3A account is ready',
    preheader: 'We approved your account.',
    headline: 'Your account is ready',
    intro: [['Good news: we approved your account. Sign in to start.']],
    action: { label: 'Sign in', href: signInLink },
  }),
  ar: ({ signInLink }) => ({
    subject: 'حسابك في متابعة جاهز',
    preheader: 'وافقنا على حسابك.',
    headline: 'حسابك جاهز',
    intro: [['خبر سار: وافقنا على حسابك. سجّل الدخول لتبدأ.']],
    action: { label: 'تسجيل الدخول', href: signInLink },
  }),
  he: ({ signInLink }) => ({
    subject: 'החשבון שלכם ב-MTB3A מוכן',
    preheader: 'אישרנו את החשבון שלכם.',
    headline: 'החשבון שלכם מוכן',
    intro: [['בשורה טובה: אישרנו את החשבון שלכם. התחברו כדי להתחיל.']],
    action: { label: 'התחברות', href: signInLink },
  }),
};

/**
 * MUT-469: the welcome, from the approved Review Desk deck (Basel, 2026-12-12; Arabic and English final, Hebrew a draft
 * until a native reader, MUT-689). No trial facts, prices or amounts (ADR-159 §5). `signup`: step 1 is the one button;
 * `approved`: Sign in is, and the steps are links.
 */
const WELCOME_WORDS = {
  en: {
    signupSubject: 'Welcome to MTB3A',
    signupPreheader: 'Your account is ready. Start by adding a client.',
    signupBody: 'Your account is ready.',
    approvedSubject: 'Your MTB3A account is ready',
    approvedPreheader: 'We approved your account.',
    approvedBody: "We approved your account. It's ready.",
    headline: 'Welcome to MTB3A',
    signIn: 'Sign in',
    steps: { client: 'Add a client', income: 'Record income', owed: "See what's owed" },
    apps: 'Get the app on your phone',
    signoff: 'Reply to this email and a person will answer.',
    signed: 'The MTB3A team',
  },
  ar: {
    signupSubject: 'أهلًا بك في متابعة',
    signupPreheader: 'حسابك جاهز. ابدأ بإضافة زبون.',
    signupBody: 'حسابك جاهز.',
    approvedSubject: 'حسابك في متابعة جاهز',
    approvedPreheader: 'وافقنا على حسابك.',
    approvedBody: 'وافقنا على حسابك، وهو جاهز.',
    headline: 'أهلًا بك في متابعة',
    signIn: 'تسجيل الدخول',
    steps: { client: 'أضف زبونًا', income: 'سجّل دخلًا', owed: 'شاهد المستحق لك' },
    apps: 'تنزيل التطبيق على هاتفك',
    signoff: 'ردّ على هذه الرسالة وسيجيبك شخص من فريقنا.',
    signed: 'فريق متابعة',
  },
  he: {
    signupSubject: 'ברוכים הבאים ל-MTB3A',
    signupPreheader: 'החשבון מוכן. אפשר להתחיל בהוספת לקוח.',
    signupBody: 'החשבון שלכם מוכן.',
    approvedSubject: 'החשבון שלכם ב-MTB3A מוכן',
    approvedPreheader: 'אישרנו את החשבון שלכם.',
    approvedBody: 'אישרנו את החשבון שלכם, והוא מוכן.',
    headline: 'ברוכים הבאים ל-MTB3A',
    signIn: 'התחברות',
    steps: { client: 'הוספת לקוח', income: 'רישום הכנסה', owed: 'צפייה בחוב הפתוח' },
    apps: 'האפליקציה בטלפון',
    signoff: 'השיבו להודעה זו, ואדם מהצוות יענה לכם.',
    signed: 'צוות MTB3A',
  },
} satisfies Record<UserLocale, Record<string, unknown>>;

/** MUT-2075: the card trial's two rows, in the welcome of an account that started on one. */
const WELCOME_TRIAL_LABELS = {
  en: { plan: 'Plan', ends: 'Free trial ends' },
  ar: { plan: 'برنامج الاشتراك', ends: 'نهاية التجربة المجانية' },
  he: { plan: 'מסלול', ends: 'הניסיון החינמי מסתיים' },
} as const;

function welcomeTrialRows(locale: UserLocale, trial: WelcomeTrial): NonNullable<CustomerMailBody['details']> {
  const labels = WELCOME_TRIAL_LABELS[locale];
  const plan = planName(trial.plan, locale);
  return [
    { label: labels.plan, value: locale === 'ar' ? `«${plan}»` : plan },
    { label: labels.ends, value: cardTrialDay(trial.endDate, locale) },
  ];
}

function welcomeBody(locale: UserLocale, vars: TemplateVars['welcome']): CustomerMailBody {
  const w = WELCOME_WORDS[locale];
  const approved = vars.variant === 'approved';
  if (approved && !vars.signInLink) throw new Error('the approved welcome needs a sign-in link');
  const stores = [
    ...(vars.stores.ios ? [{ store: 'app-store' as const, href: vars.stores.ios }] : []),
    ...(vars.stores.android ? [{ store: 'google-play' as const, href: vars.stores.android }] : []),
  ];
  return {
    subject: approved ? w.approvedSubject : w.signupSubject,
    preheader: approved ? w.approvedPreheader : w.signupPreheader,
    headline: w.headline,
    intro: [[approved ? w.approvedBody : w.signupBody]],
    ...(vars.trial ? { details: welcomeTrialRows(locale, vars.trial) } : {}),
    ...(approved ? { action: { label: w.signIn, href: vars.signInLink! } } : {}),
    steps: [
      { chip: 'client', label: w.steps.client, href: vars.steps.client, ...(approved ? {} : { button: true }) },
      { chip: 'receipt', label: w.steps.income, href: vars.steps.income },
      { chip: 'insights', label: w.steps.owed, href: vars.steps.owed },
    ],
    ...(stores.length > 0 ? { apps: { line: w.apps, stores } } : {}),
    signoff: { text: w.signoff, signed: w.signed },
  };
}

const welcome: Copy<'welcome'> = {
  en: (vars) => welcomeBody('en', vars),
  ar: (vars) => welcomeBody('ar', vars),
  he: (vars) => welcomeBody('he', vars),
};

const accountDeclined: Copy<'account-declined'> = {
  en: ({ supportAddress }) => ({
    subject: 'About your MTB3A account request',
    preheader: "We couldn't approve your account request.",
    headline: "We couldn't approve your account",
    intro: [
      ["We couldn't approve your account request."],
      ['If you think this is a mistake, write to us at ', { mailto: supportAddress }, '.'],
    ],
  }),
  ar: ({ supportAddress }) => ({
    subject: 'بخصوص طلب حسابك في متابعة',
    preheader: 'لم نتمكن من الموافقة على طلب حسابك.',
    headline: 'لم نتمكن من الموافقة على حسابك',
    intro: [
      ['لم نتمكن من الموافقة على طلب حسابك.'],
      ['إذا كنت ترى أن هذا خطأ، فراسلنا على ', { mailto: supportAddress }, '.'],
    ],
  }),
  he: ({ supportAddress }) => ({
    subject: 'בנוגע לבקשת החשבון שלכם ב-MTB3A',
    preheader: 'לא הצלחנו לאשר את בקשת החשבון.',
    headline: 'לא הצלחנו לאשר את החשבון',
    intro: [
      ['לא הצלחנו לאשר את בקשת החשבון.'],
      ['אם לדעתכם מדובר בטעות, כתבו אלינו לכתובת ', { mailto: supportAddress }, '.'],
    ],
  }),
};

const reviewDigest: Copy<'review-digest'> = {
  // MUT-460: the portal page when the server knows its origin; the command stays as the fallback.
  en: ({ pending, command, reviewLink }) => ({
    subject: `MTB3A: ${pending} ${pending === 1 ? 'signup is' : 'signups are'} waiting for review`,
    ...(reviewLink
      ? { intro: [[`Signups waiting for your review: ${pending}.`]], action: { label: 'Review signups', href: reviewLink }, outro: [['Or review them with ', { ltr: command }, '.']] }
      : { intro: [[`Signups waiting for your review: ${pending}.`], ['Review them with ', { ltr: command }, '.']] }),
  }),
  ar: ({ pending, command, reviewLink }) => ({
    subject: `متابعة: طلبات تسجيل بانتظار المراجعة (${pending})`,
    ...(reviewLink
      ? { intro: [[`طلبات التسجيل التي تنتظر مراجعتك: ${pending}.`]], action: { label: 'مراجعة الطلبات', href: reviewLink }, outro: [['أو راجعها بالأمر ', { ltr: command }, '.']] }
      : { intro: [[`طلبات التسجيل التي تنتظر مراجعتك: ${pending}.`], ['راجعها بالأمر ', { ltr: command }, '.']] }),
  }),
  he: ({ pending, command, reviewLink }) => ({
    subject: `MTB3A: ${pending} ${pending === 1 ? 'הרשמה ממתינה לבדיקה' : 'הרשמות ממתינות לבדיקה'}`,
    ...(reviewLink
      ? { intro: [[`הרשמות שממתינות לבדיקה: ${pending}.`]], action: { label: 'בדיקת הרשמות', href: reviewLink }, outro: [['או בדקו אותן באמצעות ', { ltr: command }, '.']] }
      : { intro: [[`הרשמות שממתינות לבדיקה: ${pending}.`], ['בדקו אותן באמצעות ', { ltr: command }, '.']] }),
  }),
};

/**
 * MUT-419: the trial reminders (ADR-160 D3: 14 days free, read-only to day 30, then locked). Only to people whose
 * standing the trial alone decides, so "your account" is exactly what the gate does. The portal's words: "free trial",
 * "read-only", "Subscribe", "Download my records" (hosted.billing.gate.*). No amount, price or date (ADR-159 §5); the
 * count of days is a count, always "within" so it never promises more time than there is (D2).
 */
const NOTHING_DELETED: Record<UserLocale, string> = {
  en: 'Nothing is deleted.',
  ar: 'لا يُحذف أي شيء.',
  he: 'לא נמחק דבר.',
};

/**
 * MUT-525 (DD12d): while the launch offer runs, it is the last intro line, right above the action, and the action asks
 * for it (still to Subscribe). Subject and preview line never change. With no offer the mail is exactly as before.
 */
function withOffer<B extends { intro: Inline[][]; action?: { label: string; href: string } }>(body: B, offer: MailOffer | null | undefined, locale: UserLocale): B {
  if (!offer || !body.action) return body;
  const day = mailDay(offer.endsOn, locale);
  const line =
    locale === 'ar'
      ? `عرض الإطلاق: خصم ${offer.percentOff}% على سنتك الأولى في الاشتراك السنوي، حتى ${day}.`
      : locale === 'he'
        ? `מבצע השקה: ${offer.percentOff}% הנחה על השנה הראשונה במנוי שנתי, עד ${day}.`
        : `Launch offer: ${offer.percentOff}% off your first year on a yearly plan, until ${day}.`;
  const label = locale === 'ar' ? `احصل على خصم ${offer.percentOff}%` : locale === 'he' ? `${offer.percentOff}% הנחה לשנה` : `Get ${offer.percentOff}% off a year`;
  return { ...body, intro: [...body.intro, [line]], action: { label, href: body.action.href } };
}

const trialEndingSoon: Copy<'trial-ending-soon'> = {
  en: ({ daysLeft, subscribeLink, offer, starterAfter }) =>
    withOffer({
      subject: `Your MTB3A free trial ends within ${enDays(daysLeft)}`,
      preheader: 'Add a card so nothing stops.',
      headline: `Your free trial ends within ${enDays(daysLeft)}`,
      intro: [
        // MUT-731 (ADR-284): with Starter on, the trial ends on the free plan.
        [starterAfter ? 'After that you move to the free Starter plan.' : 'After that your account becomes read-only until you subscribe.'],
        ['Add a card now so nothing stops.'],
      ],
      action: { label: 'Add a card', href: subscribeLink },
    }, offer, 'en'),
  ar: ({ daysLeft, subscribeLink, offer, starterAfter }) =>
    withOffer({
      subject: `تنتهي تجربتك المجانية في متابعة خلال ${arDays(daysLeft)}`,
      preheader: 'أضف بطاقة كي لا يتوقف شيء.',
      headline: `تنتهي تجربتك المجانية خلال ${arDays(daysLeft)}`,
      intro: [
        [starterAfter ? 'بعدها تنتقل إلى برنامج البداية المجاني.' : 'بعدها يصبح حسابك للقراءة فقط إلى أن تشترك.'],
        ['أضف بطاقة الآن كي لا يتوقف شيء.'],
      ],
      action: { label: 'إضافة بطاقة', href: subscribeLink },
    }, offer, 'ar'),
  he: ({ daysLeft, subscribeLink, offer, starterAfter }) =>
    withOffer({
      subject: `תקופת הניסיון החינמית ב-MTB3A מסתיימת בתוך ${heDays(daysLeft)}`,
      preheader: 'הוסיפו כרטיס כדי שלא ייפסק דבר.',
      headline: `תקופת הניסיון החינמית מסתיימת בתוך ${heDays(daysLeft)}`,
      intro: [
        [starterAfter ? 'לאחר מכן החשבון עובר למסלול Starter החינמי.' : 'לאחר מכן החשבון עובר למצב קריאה בלבד עד להרשמה.'],
        ['הוסיפו כרטיס עכשיו כדי שלא ייפסק דבר.'],
      ],
      action: { label: 'הוספת כרטיס', href: subscribeLink },
    }, offer, 'he'),
};

const trialEnded: Copy<'trial-ended'> = {
  en: ({ subscribeLink, exportLink, offer, starterAfter }) =>
    withOffer(starterAfter ? {
      // MUT-731 (ADR-284): the trial ended on the free Starter plan; nothing is read-only.
      subject: 'Your MTB3A trial has ended',
      preheader: 'You’re on the free Starter plan now.',
      headline: 'You’re on the free Starter plan',
      intro: [
        ['Your free trial has ended, and your account is on the free Starter plan.'],
        ['Subscribe to get your full plan back.'],
      ],
      action: { label: 'Subscribe', href: subscribeLink },
      outro: [[NOTHING_DELETED.en]],
    } : {
      subject: 'Your MTB3A account is read-only',
      preheader: 'You can still see and download everything.',
      headline: 'Your account is read-only',
      intro: [
        ['Your free trial has ended, so your MTB3A account is now read-only.'],
        ['Subscribe to keep adding records.'],
      ],
      action: { label: 'Subscribe', href: subscribeLink },
      secondary: { label: 'Download my records', href: exportLink },
      outro: [[NOTHING_DELETED.en]],
    }, offer, 'en'),
  ar: ({ subscribeLink, exportLink, offer, starterAfter }) =>
    withOffer(starterAfter ? {
      subject: 'انتهت تجربتك في متابعة',
      preheader: 'أنت الآن على برنامج البداية المجاني.',
      headline: 'أنت على برنامج البداية المجاني',
      intro: [
        ['انتهت تجربتك المجانية، وأصبح حسابك على برنامج البداية المجاني.'],
        ['اشترك لتستعيد برنامج اشتراكك الكامل.'],
      ],
      action: { label: 'الاشتراك', href: subscribeLink },
      outro: [[NOTHING_DELETED.ar]],
    } : {
      subject: 'حسابك في متابعة للقراءة فقط',
      preheader: 'ما زال بإمكانك رؤية كل شيء وتنزيله.',
      headline: 'حسابك للقراءة فقط',
      intro: [
        ['انتهت تجربتك المجانية، لذلك أصبح حسابك في متابعة للقراءة فقط.'],
        ['اشترك لتواصل إضافة سجلاتك.'],
      ],
      action: { label: 'الاشتراك', href: subscribeLink },
      secondary: { label: 'تنزيل سجلاتي', href: exportLink },
      outro: [[NOTHING_DELETED.ar]],
    }, offer, 'ar'),
  he: ({ subscribeLink, exportLink, offer, starterAfter }) =>
    withOffer(starterAfter ? {
      subject: 'תקופת הניסיון ב-MTB3A הסתיימה',
      preheader: 'החשבון כעת במסלול Starter החינמי.',
      headline: 'החשבון במסלול Starter החינמי',
      intro: [
        ['תקופת הניסיון החינמית הסתיימה, והחשבון במסלול Starter החינמי.'],
        ['הירשמו כדי לשחזר את המסלול המלא.'],
      ],
      action: { label: 'הרשמה', href: subscribeLink },
      outro: [[NOTHING_DELETED.he]],
    } : {
      subject: 'החשבון ב-MTB3A לקריאה בלבד',
      preheader: 'ניתן עדיין לראות ולהוריד הכול.',
      headline: 'החשבון לקריאה בלבד',
      intro: [
        ['תקופת הניסיון החינמית הסתיימה, לכן החשבון ב-MTB3A לקריאה בלבד כעת.'],
        ['הירשמו כדי להמשיך להוסיף רשומות.'],
      ],
      action: { label: 'הרשמה', href: subscribeLink },
      secondary: { label: 'הורדת הרשומות שלי', href: exportLink },
      outro: [[NOTHING_DELETED.he]],
    }, offer, 'he'),
};

const trialLockingSoon: Copy<'trial-locking-soon'> = {
  en: ({ daysLeft, subscribeLink, exportLink, offer }) =>
    withOffer({
      subject: `Your MTB3A account locks within ${enDays(daysLeft)}`,
      preheader: 'Nothing is deleted when it locks.',
      headline: `Your account locks within ${enDays(daysLeft)}`,
      intro: [
        ['After that you can only subscribe or download your records.'],
      ],
      action: { label: 'Subscribe', href: subscribeLink },
      secondary: { label: 'Download my records', href: exportLink },
      outro: [[NOTHING_DELETED.en]],
    }, offer, 'en'),
  ar: ({ daysLeft, subscribeLink, exportLink, offer }) =>
    withOffer({
      subject: `يُقفَل حسابك في متابعة خلال ${arDays(daysLeft)}`,
      preheader: 'لا يُحذف أي شيء عند الإقفال.',
      headline: `يُقفَل حسابك خلال ${arDays(daysLeft)}`,
      intro: [
        ['بعدها لا يمكنك إلا الاشتراك أو تنزيل سجلاتك.'],
      ],
      action: { label: 'الاشتراك', href: subscribeLink },
      secondary: { label: 'تنزيل سجلاتي', href: exportLink },
      outro: [[NOTHING_DELETED.ar]],
    }, offer, 'ar'),
  he: ({ daysLeft, subscribeLink, exportLink, offer }) =>
    withOffer({
      subject: `החשבון ב-MTB3A יינעל בתוך ${heDays(daysLeft)}`,
      preheader: 'שום דבר לא נמחק כשהחשבון ננעל.',
      headline: `החשבון יינעל בתוך ${heDays(daysLeft)}`,
      intro: [
        ['לאחר מכן ניתן רק להירשם או להוריד את הרשומות.'],
      ],
      action: { label: 'הרשמה', href: subscribeLink },
      secondary: { label: 'הורדת הרשומות שלי', href: exportLink },
      outro: [[NOTHING_DELETED.he]],
    }, offer, 'he'),
};

/**
 * MUT-333: the deletion day in the mail's language, as the portal writes dates (format/dates.ts getLocale): a long
 * calendar date, read in UTC so no zone moves it to another day.
 */
export function mailDay(day: CalendarDay, userLocale: UserLocale): string {
  return new Intl.DateTimeFormat(intlTag(userLocale), { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

const accountClosing: Copy<'account-closing'> = {
  en: ({ deleteOn, signInLink }) => ({
    subject: `Your MTB3A account will be deleted on ${mailDay(deleteOn, 'en')}`,
    preheader: 'You can still sign in and keep it.',
    headline: `Your account will be deleted on ${mailDay(deleteOn, 'en')}`,
    intro: [
      ["You closed your MTB3A account. We'll delete it, with all its records and receipts, on that day."],
      ["Until then you can sign in and keep it. After that it can't be recovered."],
    ],
    details: [{ label: 'Deletion day', value: mailDay(deleteOn, 'en') }],
    action: { label: 'Sign in to keep my account', href: signInLink },
    outro: [["If you didn't close it, sign in, keep your account and change your password."]],
  }),
  ar: ({ deleteOn, signInLink }) => ({
    subject: `سيُحذف حسابك في متابعة بتاريخ ${mailDay(deleteOn, 'ar')}`,
    preheader: 'ما زال بإمكانك تسجيل الدخول والإبقاء عليه.',
    headline: `سيُحذف حسابك بتاريخ ${mailDay(deleteOn, 'ar')}`,
    intro: [
      ['أغلقتَ حسابك في متابعة. سنحذفه مع كل سجلاته وإيصالاته في ذلك اليوم.'],
      ['حتى ذلك الحين يمكنك تسجيل الدخول والإبقاء عليه. بعدها لا يمكن استعادته.'],
    ],
    details: [{ label: 'يوم الحذف', value: mailDay(deleteOn, 'ar') }],
    action: { label: 'تسجيل الدخول للإبقاء على حسابي', href: signInLink },
    outro: [['إذا لم تكن أنت من أغلقه، فسجّل الدخول وأبقِ على حسابك ثم غيّر كلمة المرور.']],
  }),
  he: ({ deleteOn, signInLink }) => ({
    subject: `החשבון שלכם ב-MTB3A יימחק ב-${mailDay(deleteOn, 'he')}`,
    preheader: 'ניתן עדיין להתחבר ולהשאיר את החשבון.',
    headline: `החשבון יימחק ב-${mailDay(deleteOn, 'he')}`,
    intro: [
      ['החשבון ב-MTB3A נסגר. ביום זה הוא יימחק יחד עם כל הרשומות והקבלות שבו.'],
      ['עד אז ניתן להתחבר ולהשאיר את החשבון. לאחר מכן לא ניתן לשחזר אותו.'],
    ],
    details: [{ label: 'יום המחיקה', value: mailDay(deleteOn, 'he') }],
    action: { label: 'התחברות לשמירת החשבון', href: signInLink },
    outro: [['אם החשבון לא נסגר על ידכם, התחברו, השאירו את החשבון ושנו את הסיסמה.']],
  }),
};

/**
 * MUT-559 (ADR-245): an owner invites their accountant to read one profile. Who invited, which profile, that it is
 * read-only, and the last day the link works (ADR-245 override log: a calendar day, never a money date).
 */
/** MUT-306 (D10): one line naming the firm and who invited, one button. */
const firmInvite: Copy<'firm-invite'> = {
  ar: ({ inviterName, firmName, link }) => ({
    subject: `${inviterName} يدعوك إلى «${firmName}» في متابعة`,
    preheader: `دعوة للانضمام إلى «${firmName}».`,
    headline: `انضم إلى «${firmName}»`,
    intro: [[`دعاك ${inviterName} للانضمام إلى «${firmName}» في متابعة.`]],
    action: { label: 'عرض الدعوة', href: link },
  }),
  en: ({ inviterName, firmName, link }) => ({
    subject: `${inviterName} invited you to “${firmName}” on MTB3A`,
    preheader: `An invitation to join “${firmName}”.`,
    headline: `Join “${firmName}”`,
    intro: [[`${inviterName} invited you to join “${firmName}” on MTB3A.`]],
    action: { label: 'View the invitation', href: link },
  }),
  he: ({ inviterName, firmName, link }) => ({
    subject: `הזמנה מ-${inviterName} להצטרף ל«${firmName}» ב-MTB3A`,
    preheader: `הזמנה להצטרף ל«${firmName}».`,
    headline: `הצטרפות ל«${firmName}»`,
    intro: [[`התקבלה מ-${inviterName} הזמנה להצטרף ל«${firmName}» ב-MTB3A.`]],
    action: { label: 'לצפייה בהזמנה', href: link },
  }),
};

const accountantInvite: Copy<'accountant-invite'> = {
  ar: ({ ownerName, profileName, link, expiresOn }) => ({
    subject: `${ownerName} يشاركك ملف «${profileName}» في متابعة`,
    preheader: 'للاطلاع فقط: المصاريف والدخل والإيصالات.',
    headline: `${ownerName} يشاركك ملفًا للاطلاع`,
    intro: [
      [`دعاك ${ownerName} لمراجعة ملف «${profileName}» في متابعة بصفتك محاسبًا.`],
      ['ستطّلع على مصاريفه ودخله وإيصالاته وملخصاته، دون أن تستطيع تغيير أي شيء فيه.'],
    ],
    details: [
      { label: 'الملف', value: profileName },
      { label: 'آخر يوم للقبول', value: mailDay(expiresOn, 'ar') },
    ],
    action: { label: 'قبول الدعوة', href: link },
    outro: [['يمكنك قبولها بحساب على هذا البريد، أو بحساب جديد تنشئه منها. إن لم تكن تتوقع هذه الدعوة فتجاهل هذه الرسالة.']],
  }),
  en: ({ ownerName, profileName, link, expiresOn }) => ({
    subject: `${ownerName} shared “${profileName}” with you on MTB3A`,
    preheader: 'Read only: expenses, income and receipts.',
    headline: `${ownerName} shared a profile with you`,
    intro: [
      [`${ownerName} invited you to review “${profileName}” on MTB3A as their accountant.`],
      ['You’ll see its expenses, income, receipts and summaries. You can’t change anything in it.'],
    ],
    details: [
      { label: 'Profile', value: profileName },
      { label: 'Accept by', value: mailDay(expiresOn, 'en') },
    ],
    action: { label: 'Accept the invite', href: link },
    outro: [['Accept with an account on this address, or create one from the invite. If you weren’t expecting it, ignore this email.']],
  }),
  he: ({ ownerName, profileName, link, expiresOn }) => ({
    subject: `שיתוף הפרופיל «${profileName}» ב-MTB3A מאת ${ownerName}`,
    preheader: 'לקריאה בלבד: הוצאות, הכנסות וקבלות.',
    headline: `שיתוף פרופיל לעיון מאת ${ownerName}`,
    intro: [
      [`התקבלה מ-${ownerName} הזמנה לעיין בפרופיל «${profileName}» ב-MTB3A בתפקיד רואה חשבון.`],
      ['ניתן לראות בו הוצאות, הכנסות, קבלות וסיכומים. אין אפשרות לשנות בו דבר.'],
    ],
    details: [
      { label: 'פרופיל', value: profileName },
      { label: 'היום האחרון לאישור', value: mailDay(expiresOn, 'he') },
    ],
    action: { label: 'אישור ההזמנה', href: link },
    outro: [['ניתן לאשר את ההזמנה בחשבון הקשור לכתובת דוא״ל זו, או ליצור חשבון חדש מההזמנה. אם ההזמנה לא צפויה, ניתן להתעלם מהודעה זו.']],
  }),
};

/**
 * MUT-2001: an accountant's connection request. The subject names the office, never the note. One line (the last day to answer)
 * and one button: open the request, or, for an address with no account yet, create the account that answers it.
 */
const accountantRequest: Copy<'accountant-request'> = {
  ar: ({ officeName, link, expiresOn, newAccount }) => ({
    subject: `طلب ربط من ${officeName} في متابعة`,
    preheader: `آخر يوم للرد: ${mailDay(expiresOn, 'ar')}`,
    headline: `طلب ربط من ${officeName}`,
    intro: [[`آخر يوم للرد: ${mailDay(expiresOn, 'ar')}.`]],
    action: { label: newAccount ? 'إنشاء حساب للرد' : 'فتح الطلب', href: link },
  }),
  en: ({ officeName, link, expiresOn, newAccount }) => ({
    subject: `Connection request from ${officeName}`,
    preheader: `Answer by ${mailDay(expiresOn, 'en')}`,
    headline: `Connection request from ${officeName}`,
    intro: [[`Answer by ${mailDay(expiresOn, 'en')}.`]],
    action: { label: newAccount ? 'Create your account to answer' : 'Open the request', href: link },
  }),
  he: ({ officeName, link, expiresOn, newAccount }) => ({
    subject: `בקשת חיבור מ-${officeName} במתאבעה`,
    preheader: `ניתן לענות עד ${mailDay(expiresOn, 'he')}`,
    headline: `בקשת חיבור מ-${officeName}`,
    intro: [[`ניתן לענות עד ${mailDay(expiresOn, 'he')}.`]],
    action: { label: newAccount ? 'יצירת חשבון כדי לענות' : 'פתיחת הבקשה', href: link },
  }),
};

/**
 * MUT-1098 (ADR-387): a profile's main owner invites a partner to own it with them. Subject, one line, one button
 * (ux.md §8); the line names the last day the link works (ADR-387 override log: a calendar day, never a money date).
 */
const ownerInvite: Copy<'owner-invite'> = {
  ar: ({ inviterName, profileName, link, expiresOn }) => ({
    subject: `دعاك ${inviterName} إلى «${profileName}» في متابعة`,
    preheader: `تنتهي الدعوة في ${mailDay(expiresOn, 'ar')}.`,
    headline: `دعاك ${inviterName} إلى «${profileName}»`,
    intro: [[`تنتهي الدعوة في ${mailDay(expiresOn, 'ar')}.`]],
    action: { label: 'فتح الدعوة', href: link },
  }),
  en: ({ inviterName, profileName, link, expiresOn }) => ({
    subject: `${inviterName} invited you to ${profileName} on MTB3A`,
    preheader: `The invitation ends ${mailDay(expiresOn, 'en')}.`,
    headline: `${inviterName} invited you to ${profileName}`,
    intro: [[`The invitation ends ${mailDay(expiresOn, 'en')}.`]],
    action: { label: 'Open the invitation', href: link },
  }),
  he: ({ inviterName, profileName, link, expiresOn }) => ({
    subject: `${inviterName} הזמינו אותך אל ${profileName} ב-MTB3A`,
    preheader: `ההזמנה בתוקף עד ${mailDay(expiresOn, 'he')}.`,
    headline: `${inviterName} הזמינו אותך אל ${profileName}`,
    intro: [[`ההזמנה בתוקף עד ${mailDay(expiresOn, 'he')}.`]],
    action: { label: 'פתיחת ההזמנה', href: link },
  }),
};

/** MUT-1098: to the main owner, once, when the partner accepts (ux.md §8: a subject and a button, no line). */
const ownerInviteAccepted: Copy<'owner-invite-accepted'> = {
  ar: ({ name, profileName, link }) => ({
    subject: `انضم ${name} إلى «${profileName}»`,
    preheader: `انضم ${name} إلى «${profileName}»`,
    headline: `انضم ${name} إلى «${profileName}»`,
    intro: [],
    action: { label: `فتح «${profileName}»`, href: link },
  }),
  en: ({ name, profileName, link }) => ({
    subject: `${name} joined ${profileName}`,
    preheader: `${name} joined ${profileName}`,
    headline: `${name} joined ${profileName}`,
    intro: [],
    action: { label: `Open ${profileName}`, href: link },
  }),
  he: ({ name, profileName, link }) => ({
    subject: `${name} הצטרפו אל ${profileName}`,
    preheader: `${name} הצטרפו אל ${profileName}`,
    headline: `${name} הצטרפו אל ${profileName}`,
    intro: [],
    action: { label: `פתיחת ${profileName}`, href: link },
  }),
};

/** MUT-834 (Q2 = B): the main owner asks a co-owner to take the profile over (ux.md §8: subject, one line, one button). */
const ownerHandover: Copy<'owner-handover'> = {
  ar: ({ name, profileName, link, expiresOn }) => ({
    subject: `يطلب ${name} نقل ملكية «${profileName}» إليك`,
    preheader: `ينتقل دفع الاشتراك إليك. ينتهي الطلب في ${mailDay(expiresOn, 'ar')}.`,
    headline: `يطلب ${name} نقل ملكية «${profileName}» إليك`,
    intro: [[`ينتقل دفع الاشتراك إليك. ينتهي الطلب في ${mailDay(expiresOn, 'ar')}.`]],
    action: { label: 'فتح الطلب', href: link },
  }),
  en: ({ name, profileName, link, expiresOn }) => ({
    subject: `${name} asks you to take over ${profileName}`,
    preheader: `Billing moves to you. The request ends ${mailDay(expiresOn, 'en')}.`,
    headline: `${name} asks you to take over ${profileName}`,
    intro: [[`Billing moves to you. The request ends ${mailDay(expiresOn, 'en')}.`]],
    action: { label: 'Open the request', href: link },
  }),
  he: ({ name, profileName, link, expiresOn }) => ({
    subject: `${name} מבקשים להעביר אליך את הבעלות על ${profileName}`,
    preheader: `החיוב יועבר אליך. הבקשה בתוקף עד ${mailDay(expiresOn, 'he')}.`,
    headline: `${name} מבקשים להעביר אליך את הבעלות על ${profileName}`,
    intro: [[`החיוב יועבר אליך. הבקשה בתוקף עד ${mailDay(expiresOn, 'he')}.`]],
    action: { label: 'פתיחת הבקשה', href: link },
  }),
};

/** MUT-834: to the old main owner once the handover takes effect (ux.md §8: a subject and a button, no line). */
const ownerHandedOver: Copy<'owner-handed-over'> = {
  ar: ({ name, profileName, link }) => ({
    subject: `أصبح ${name} المالك الرئيسي لـ «${profileName}»`,
    preheader: `أصبح ${name} المالك الرئيسي لـ «${profileName}»`,
    headline: `أصبح ${name} المالك الرئيسي لـ «${profileName}»`,
    intro: [],
    action: { label: `فتح «${profileName}»`, href: link },
  }),
  en: ({ name, profileName, link }) => ({
    subject: `${name} is now the main owner of ${profileName}`,
    preheader: `${name} is now the main owner of ${profileName}`,
    headline: `${name} is now the main owner of ${profileName}`,
    intro: [],
    action: { label: `Open ${profileName}`, href: link },
  }),
  he: ({ name, profileName, link }) => ({
    subject: `${name} הם עכשיו הבעלים הראשיים של ${profileName}`,
    preheader: `${name} הם עכשיו הבעלים הראשיים של ${profileName}`,
    headline: `${name} הם עכשיו הבעלים הראשיים של ${profileName}`,
    intro: [],
    action: { label: `פתיחת ${profileName}`, href: link },
  }),
};

/**
 * MUT-613 (epic MUT-601, ADR-384): the accountant hears once a day, per period, that an owner sent it. Deck: `mailPrefs.ready.*`
 * (MUT-602). The profile name and the period, two counts in a panel, one link to the client's books (its downloads are there).
 * Counts only, never an amount (ADR-159). The footer is the accountant-notices category's way out.
 */
const periodReady: Copy<'period-ready'> = {
  ar: ({ profileName, period, expenses, withReceipt, link, offLink }) => {
    const label = vatPeriodLabel(period, 'ar');
    return {
      subject: `${profileName} أرسل ${label}`,
      preheader: 'يمكنك فتحها أو تنزيل تقرير Excel والإيصالات.',
      headline: `${profileName} أرسل ${label}`,
      intro: [[`أرسل ${profileName} فترة ${label} وهي جاهزة للمراجعة.`]],
      details: [
        { label: 'المصاريف', value: String(expenses) },
        { label: 'بإيصال', value: String(withReceipt) },
      ],
      action: { label: 'فتح الفترة', href: link },
      secondary: { label: 'تنزيل تقرير Excel والإيصالات', href: link },
      optOut: categoryOptOut('ar', offLink),
    };
  },
  en: ({ profileName, period, expenses, withReceipt, link, offLink }) => {
    const label = vatPeriodLabel(period, 'en');
    return {
      subject: `${profileName} sent ${label}`,
      preheader: 'Open it, or download the Excel report and receipts.',
      headline: `${profileName} sent ${label}`,
      intro: [[`${profileName} sent ${label}. It is ready for you to review.`]],
      details: [
        { label: 'Expenses', value: String(expenses) },
        { label: 'With receipt', value: String(withReceipt) },
      ],
      action: { label: 'Open the period', href: link },
      secondary: { label: 'Download the Excel report and receipts', href: link },
      optOut: categoryOptOut('en', offLink),
    };
  },
  he: ({ profileName, period, expenses, withReceipt, link, offLink }) => {
    const label = vatPeriodLabel(period, 'he');
    return {
      subject: `התקופה ${label} התקבלה מ-${profileName}`,
      preheader: 'ניתן לפתוח אותה או להוריד את דוח האקסל והקבלות.',
      headline: `התקופה ${label} התקבלה מ-${profileName}`,
      intro: [[`התקופה ${label} התקבלה מ-${profileName}, והיא מוכנה לעיון.`]],
      details: [
        { label: 'הוצאות', value: String(expenses) },
        { label: 'עם קבלה', value: String(withReceipt) },
      ],
      action: { label: 'פתיחת התקופה', href: link },
      secondary: { label: 'הורדת דוח אקסל וקבלות', href: link },
      optOut: categoryOptOut('he', offLink),
    };
  },
};

/**
 * MUT-614 (epic MUT-601, ADR-384): the owner hears from their accountant, by name, how many receipts are missing on a period.
 * The accountant's own note is quoted; the copy is theirs, not MTB3A's. Counts only, never an amount. Deck: `mailPrefs.asks.*`.
 * Arabic counts are an object noun phrase (dual, plural and singular forms), so no verb has to agree with the number.
 */
function arReceipts(n: number): string {
  if (n === 1) return 'إيصالًا واحدًا';
  if (n === 2) return 'إيصالين';
  return n >= 3 && n <= 10 ? `${n} إيصالات` : `${n} إيصالًا`;
}
const receiptsRequested: Copy<'receipts-requested'> = {
  ar: ({ accountantName, profileName, period, count, note, link, offLink }) => {
    const label = vatPeriodLabel(period, 'ar');
    return {
      subject: `${accountantName} يطلب ${arReceipts(count)} لـ${label}`,
      preheader: 'أضف صورة لكل مصروف بلا إيصال وسيراها.',
      headline: `${accountantName} يطلب إيصالات`,
      intro: [[`يطلب ${accountantName} ${arReceipts(count)} لفترة ${label} في ملف «${profileName}».`], ...(note ? [[`«${note}»`]] : []), ['أضف صورة لكل مصروف بلا إيصال وسيراها.']],
      details: [
        { label: 'الفترة', value: label },
        { label: 'المطلوب', value: String(count) },
      ],
      action: { label: 'فتح الإيصالات', href: link },
      optOut: categoryOptOut('ar', offLink),
    };
  },
  en: ({ accountantName, profileName, period, count, note, link, offLink }) => {
    const label = vatPeriodLabel(period, 'en');
    const receipts = count === 1 ? '1 receipt' : `${count} receipts`;
    return {
      subject: `${accountantName} asks for ${receipts} for ${label}`,
      preheader: 'Add a photo to each expense without a receipt and they’ll see it.',
      headline: `${accountantName} asks for receipts`,
      intro: [[`${accountantName} asks for ${receipts} for ${label} on “${profileName}”.`], ...(note ? [[`“${note}”`]] : []), ['Add a photo to each expense without a receipt and they’ll see it.']],
      details: [
        { label: 'Period', value: label },
        { label: 'Asked for', value: String(count) },
      ],
      action: { label: 'Open the receipts', href: link },
      optOut: categoryOptOut('en', offLink),
    };
  },
  he: ({ accountantName, profileName, period, count, note, link, offLink }) => {
    const label = vatPeriodLabel(period, 'he');
    const receipts = count === 1 ? 'קבלה אחת' : `${count} קבלות`;
    return {
      subject: `${accountantName} מבקש ${receipts} עבור ${label}`,
      preheader: 'ניתן להוסיף תמונה לכל הוצאה ללא קבלה.',
      headline: `${accountantName} מבקש קבלות`,
      intro: [[`${accountantName} מבקש ${receipts} עבור ${label} בפרופיל «${profileName}».`], ...(note ? [[`«${note}»`]] : []), ['ניתן להוסיף תמונה לכל הוצאה ללא קבלה.']],
      details: [
        { label: 'תקופה', value: label },
        { label: 'מבוקשות', value: String(count) },
      ],
      action: { label: 'פתיחת הקבלות', href: link },
      optOut: categoryOptOut('he', offLink),
    };
  },
};

/**
 * MUT-612 (epic MUT-601, ADR-384): the owner hears once when their accountant accepts. Who, which profile, that the access is
 * read-only and where to remove it; one button to Sharing. The accountant's name is fine in a mail, never on a lock screen.
 * Deck: `mailPrefs.accepted.subject` (MUT-602). The footer is the accountant-notices category's own way out.
 */
const accountantAccepted: Copy<'accountant-accepted'> = {
  ar: ({ accountantName, profileName, link, offLink }) => ({
    subject: `قَبِل ${accountantName} الدعوة`,
    preheader: 'يطّلع على الملف دون تعديل.',
    headline: `قَبِل ${accountantName} دعوتك`,
    intro: [
      [`قَبِل ${accountantName} دعوتك إلى ملف «${profileName}».`],
      ['يطّلع على هذا الملف دون تعديل، ويمكنك إلغاء الوصول من «المشاركة».'],
    ],
    details: [{ label: 'الملف', value: profileName }],
    action: { label: 'فتح المشاركة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ accountantName, profileName, link, offLink }) => ({
    subject: `${accountantName} accepted your invite`,
    preheader: 'They see this profile read-only.',
    headline: `${accountantName} accepted your invite`,
    intro: [
      [`${accountantName} accepted your invite to “${profileName}”.`],
      ['They see this profile read-only. You can remove access in Sharing.'],
    ],
    details: [{ label: 'Profile', value: profileName }],
    action: { label: 'Open Sharing', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ accountantName, profileName, link, offLink }) => ({
    subject: `${accountantName} אישר את ההזמנה`,
    preheader: 'לקריאה בלבד.',
    headline: `${accountantName} אישר את ההזמנה`,
    intro: [
      [`${accountantName} אישר את ההזמנה לפרופיל «${profileName}».`],
      ['הוא רואה את הפרופיל לקריאה בלבד. ניתן להסיר את הגישה ב"שיתוף".'],
    ],
    details: [{ label: 'פרופיל', value: profileName }],
    action: { label: 'פתיחת שיתוף', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/**
 * MUT-2010: a customer accepted a quote on its link. Which quote, the name they typed, which profile; one button to the
 * quote. Never called a signature. The footer is the document-notices category's own way out.
 */
const quoteAccepted: Copy<'quote-accepted'> = {
  ar: ({ quoteNumber, acceptedName, profileName, link, offLink }) => ({
    subject: `قُبِل عرض السعر ${quoteNumber}`,
    preheader: `قَبِله ${acceptedName}.`,
    headline: `قُبِل عرض السعر ${quoteNumber}`,
    intro: [[`قَبِل ${acceptedName} عرض السعر ${quoteNumber} من الرابط.`]],
    details: [
      { label: 'عرض السعر', value: quoteNumber },
      { label: 'الاسم', value: acceptedName },
      { label: 'الملف', value: profileName },
    ],
    action: { label: 'فتح عرض السعر', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ quoteNumber, acceptedName, profileName, link, offLink }) => ({
    subject: `Quote ${quoteNumber} was accepted`,
    preheader: `Accepted by ${acceptedName}.`,
    headline: `Quote ${quoteNumber} was accepted`,
    intro: [[`${acceptedName} accepted quote ${quoteNumber} from its link.`]],
    details: [
      { label: 'Quote', value: quoteNumber },
      { label: 'Name', value: acceptedName },
      { label: 'Profile', value: profileName },
    ],
    action: { label: 'Open the quote', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ quoteNumber, acceptedName, profileName, link, offLink }) => ({
    subject: `הצעת המחיר ${quoteNumber} התקבלה`,
    preheader: `אושרה על ידי ${acceptedName}.`,
    headline: `הצעת המחיר ${quoteNumber} התקבלה`,
    intro: [[`${acceptedName} אישר/ה את הצעת המחיר ${quoteNumber} מהקישור.`]],
    details: [
      { label: 'הצעת מחיר', value: quoteNumber },
      { label: 'שם', value: acceptedName },
      { label: 'פרופיל', value: profileName },
    ],
    action: { label: 'פתיחת הצעת המחיר', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/** MUT-2572: a customer asked for changes on a quote's link. Which quote, which profile, one button to it; the note is read there. */
const quoteChangesAsked: Copy<'quote-changes-asked'> = {
  ar: ({ quoteNumber, profileName, link, offLink }) => ({
    subject: `طُلب تعديل عرض السعر ${quoteNumber}`,
    preheader: `طلب الزبون تعديلًا من الرابط.`,
    headline: `طُلب تعديل عرض السعر ${quoteNumber}`,
    intro: [[`طلب الزبون تعديلًا من الرابط.`]],
    details: [
      { label: 'عرض السعر', value: quoteNumber },
      { label: 'الملف', value: profileName },
    ],
    action: { label: 'فتح عرض السعر', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ quoteNumber, profileName, link, offLink }) => ({
    subject: `Changes asked on quote ${quoteNumber}`,
    preheader: `The customer asked for changes from the link.`,
    headline: `Changes asked on quote ${quoteNumber}`,
    intro: [[`The customer asked for changes from the link.`]],
    details: [
      { label: 'Quote', value: quoteNumber },
      { label: 'Profile', value: profileName },
    ],
    action: { label: 'Open the quote', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ quoteNumber, profileName, link, offLink }) => ({
    subject: `התבקשו שינויים בהצעת המחיר ${quoteNumber}`,
    preheader: `הלקוח ביקש שינויים מהקישור.`,
    headline: `התבקשו שינויים בהצעת המחיר ${quoteNumber}`,
    intro: [[`הלקוח ביקש שינויים מהקישור.`]],
    details: [
      { label: 'הצעת מחיר', value: quoteNumber },
      { label: 'פרופיל', value: profileName },
    ],
    action: { label: 'פתיחת הצעת המחיר', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/**
 * MUT-1410 (epic MUT-1400, ADR-474 d5): the accountant changed the owner's business details. Who, which profile, which
 * fields by name (never a value), one button to Business details. Labels as the portal's (ux.md §5 `tax.*`). The footer
 * is the accountant-notices category's way out.
 */
const TAX_IDENTITY_FIELD_LABELS: Record<UserLocale, Record<TaxIdentityMailField, string>> = {
  ar: {
    legalName: 'الاسم القانوني',
    tradeName: 'الاسم التجاري',
    businessType: 'نوع المصلحة',
    incomeTaxTrack: 'مسار ضريبة الدخل',
    activity: 'مجال العمل',
    companyNumber: 'رقم الشركة',
    idNumber: 'رقم الهوية',
    withholdingFileNumber: 'رقم ملف الخصومات',
    vatFileNumber: 'رقم ملف ضريبة القيمة المضافة',
  },
  en: {
    legalName: 'Legal name',
    tradeName: 'Trade name',
    businessType: 'Business type',
    incomeTaxTrack: 'Income tax track',
    activity: 'Line of business',
    companyNumber: 'Company number',
    idNumber: 'ID number',
    withholdingFileNumber: 'Withholding file',
    vatFileNumber: 'VAT file',
  },
  he: {
    legalName: 'שם משפטי',
    tradeName: 'שם מסחרי',
    businessType: 'סוג העסק',
    incomeTaxTrack: 'מסלול מס הכנסה',
    activity: 'תחום פעילות',
    companyNumber: 'מספר חברה (ח.פ.)',
    idNumber: 'מספר זהות (ת.ז.)',
    withholdingFileNumber: 'תיק ניכויים',
    vatFileNumber: 'תיק מע״מ',
  },
};

/** The changed fields' names in the mail's language, in the order the form shows them. */
export function taxIdentityFieldNames(fields: readonly TaxIdentityMailField[], locale: UserLocale): string {
  const labels = TAX_IDENTITY_FIELD_LABELS[locale];
  const order = Object.keys(labels) as TaxIdentityMailField[];
  return order.filter((f) => fields.includes(f)).map((f) => labels[f]).join(' · ');
}

const taxIdentityChanged: Copy<'tax-identity-changed'> = {
  ar: ({ accountantName, profileName, fields, link, offLink }) => ({
    subject: `غيّر ${accountantName} تفاصيل مصلحتك`,
    preheader: taxIdentityFieldNames(fields, 'ar'),
    headline: `غيّر ${accountantName} تفاصيل مصلحتك`,
    intro: [[`غيّر ${accountantName} تفاصيل «${profileName}».`]],
    details: [{ label: 'ما تغيّر', value: taxIdentityFieldNames(fields, 'ar') }],
    action: { label: 'فتح تفاصيل المصلحة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ accountantName, profileName, fields, link, offLink }) => ({
    subject: `${accountantName} changed your business details`,
    preheader: taxIdentityFieldNames(fields, 'en'),
    headline: `${accountantName} changed your business details`,
    intro: [[`${accountantName} changed the business details of “${profileName}”.`]],
    details: [{ label: 'Changed', value: taxIdentityFieldNames(fields, 'en') }],
    action: { label: 'Open Business details', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ accountantName, profileName, fields, link, offLink }) => ({
    subject: `${accountantName} שינה את פרטי העסק`,
    preheader: taxIdentityFieldNames(fields, 'he'),
    headline: `${accountantName} שינה את פרטי העסק`,
    intro: [[`${accountantName} שינה את פרטי העסק של «${profileName}».`]],
    details: [{ label: 'מה השתנה', value: taxIdentityFieldNames(fields, 'he') }],
    action: { label: 'פתיחת פרטי העסק', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/** MUT-1853 (ADR-541, Q4): the bookkeeper's reminder. Draft copy (arabic-copy-pass, Review Desk); field names only. */
const taxDetailsReminder: Copy<'tax-details-reminder'> = {
  ar: ({ bookkeeperName, profileName, fields, link, offLink }) => ({
    subject: `أكمِل تفاصيل «${profileName}» للإصدار`,
    preheader: taxIdentityFieldNames(fields, 'ar'),
    headline: 'أكمِل تفاصيل المصلحة للإصدار',
    intro: [[`طلب ${bookkeeperName} إكمال تفاصيل «${profileName}».`]],
    details: [{ label: 'ناقص', value: taxIdentityFieldNames(fields, 'ar') }],
    action: { label: 'فتح تفاصيل المصلحة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ bookkeeperName, profileName, fields, link, offLink }) => ({
    subject: `Complete the business details of “${profileName}” to issue`,
    preheader: taxIdentityFieldNames(fields, 'en'),
    headline: 'Complete the business details to issue',
    intro: [[`${bookkeeperName} asked you to complete the business details of “${profileName}”.`]],
    details: [{ label: 'Missing', value: taxIdentityFieldNames(fields, 'en') }],
    action: { label: 'Open business details', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ bookkeeperName, profileName, fields, link, offLink }) => ({
    subject: `השלימו את פרטי העסק של «${profileName}» כדי להפיק`,
    preheader: taxIdentityFieldNames(fields, 'he'),
    headline: 'השלימו את פרטי העסק כדי להפיק',
    intro: [[`${bookkeeperName} ביקש/ה להשלים את פרטי העסק של «${profileName}».`]],
    details: [{ label: 'חסר', value: taxIdentityFieldNames(fields, 'he') }],
    action: { label: 'פתיחת פרטי העסק', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/** MUT-1873: Basel approved the copy as is on 2026-12-12 (Hebrew stays a draft until MUT-689). `--apply` refuses while false. */
export const OFFICE_WRITE_NOTICE_APPROVED = true;

/** MUT-1873 (MUT-1725): the one-time notice to client owners; the preheader is the body's second sentence. */
const officeWriteNotice: Copy<'office-write-notice'> = {
  ar: ({ link, offLink }) => ({
    subject: 'أصبح بإمكان محاسبك الإضافة والتعديل في دفاترك',
    preheader: 'يمكنك جعلها للقراءة فقط من المشاركة.',
    headline: 'أصبح بإمكان محاسبك الإضافة والتعديل في دفاترك',
    intro: [['يستطيع محاسبك الآن إضافة السجلات وتعديلها في دفاترك. يمكنك جعلها للقراءة فقط من المشاركة.']],
    action: { label: 'فتح المشاركة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ link, offLink }) => ({
    subject: 'Your accountant can now add and edit in your books',
    preheader: 'You can make it read-only in Sharing.',
    headline: 'Your accountant can now add and edit in your books',
    intro: [['Your accountant can now add and edit records in your books. You can make it read-only in Sharing.']],
    action: { label: 'Open Sharing', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ link, offLink }) => ({
    subject: 'רואה החשבון שלך יכול עכשיו להוסיף ולערוך בספרים שלך',
    preheader: 'אפשר להגדיר קריאה בלבד בשיתוף.',
    headline: 'רואה החשבון שלך יכול עכשיו להוסיף ולערוך בספרים שלך',
    intro: [['רואה החשבון שלך יכול עכשיו להוסיף ולערוך רשומות בספרים שלך. אפשר להגדיר קריאה בלבד בשיתוף.']],
    action: { label: 'פתיחת שיתוף', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/**
 * MUT-618 (ADR-256 D8): the code in the subject too, where iOS Mail's one-time-code detection and a phone's
 * notification find it. No link: a code is typed, never tapped (magic links are out of scope).
 */
const signInCode: Copy<'sign-in-code'> = {
  en: ({ code, validMinutes }) => ({
    subject: `${code} is your MTB3A sign-in code`,
    preheader: `It works once, for ${enMinutes(validMinutes)}.`,
    headline: 'Your sign-in code',
    intro: [[`Enter this code to sign in to MTB3A. It works once and expires in ${enMinutes(validMinutes)}.`]],
    code,
    outro: [["If you didn't ask for this, ignore it; your password hasn't changed."], ['Never share this code. MTB3A will never ask you for it.']],
  }),
  ar: ({ code, validMinutes }) => ({
    subject: `رمز تسجيل الدخول إلى متابعة: ${code}`,
    preheader: `يعمل مرة واحدة، لمدة ${arMinutes(validMinutes)}.`,
    headline: 'رمز تسجيل الدخول',
    intro: [[`أدخل هذا الرمز لتسجيل الدخول إلى متابعة. يعمل مرة واحدة وتنتهي صلاحيته بعد ${arMinutes(validMinutes)}.`]],
    code,
    outro: [['إذا لم تطلب ذلك، فتجاهل هذه الرسالة؛ لم تتغيّر كلمة مرورك.'], ['لا تشارك هذا الرمز مع أحد. لن تطلبه منك متابعة أبدًا.']],
  }),
  he: ({ code, validMinutes }) => ({
    subject: `${code} הוא קוד ההתחברות שלכם ל-MTB3A`,
    preheader: `פועל פעם אחת, למשך ${heMinutes(validMinutes)}.`,
    headline: 'קוד ההתחברות שלכם',
    intro: [[`הזינו קוד זה כדי להתחבר ל-MTB3A. הקוד פועל פעם אחת, ותוקפו יפוג לאחר ${heMinutes(validMinutes)}.`]],
    code,
    outro: [['אם לא נשלחה בקשה לכך, ניתן להתעלם מהודעה זו; הסיסמה לא השתנתה.'], ['אין למסור את הקוד לאיש. לא נבקש אותו לעולם.']],
  }),
};

/** MUT-710 (ADR-274 D5): the second step's code, in the subject too for one-time-code detection. Never a link. */
const twoFactorCode: Copy<'two-factor-code'> = {
  en: ({ code, validMinutes }) => ({
    subject: `${code} is your MTB3A two-step code`,
    preheader: `It works once, for ${enMinutes(validMinutes)}.`,
    headline: 'Your two-step code',
    intro: [[`Enter this code to finish signing in. It expires in ${enMinutes(validMinutes)}.`]],
    code,
    outro: [["If you didn't just sign in, someone may know your password: change it right away."], ['Never share this code. MTB3A will never ask you for it.']],
  }),
  ar: ({ code, validMinutes }) => ({
    subject: `رمز التحقق بخطوتين في متابعة: ${code}`,
    preheader: `يعمل مرة واحدة، لمدة ${arMinutes(validMinutes)}.`,
    headline: 'رمز التحقق بخطوتين',
    intro: [[`أدخل هذا الرمز لإكمال تسجيل الدخول. تنتهي صلاحيته بعد ${arMinutes(validMinutes)}.`]],
    code,
    outro: [['إذا لم تسجّل الدخول للتو، فقد يعرف أحدٌ كلمة مرورك: غيّرها فورًا.'], ['لا تشارك هذا الرمز مع أحد. لن تطلبه منك متابعة أبدًا.']],
  }),
  he: ({ code, validMinutes }) => ({
    subject: `${code} הוא קוד האימות הדו-שלבי ל-MTB3A`,
    preheader: `פועל פעם אחת, למשך ${heMinutes(validMinutes)}.`,
    headline: 'קוד האימות הדו-שלבי שלכם',
    intro: [[`הזינו קוד זה כדי להשלים את ההתחברות. תוקפו יפוג לאחר ${heMinutes(validMinutes)}.`]],
    code,
    outro: [['אם לא נעשתה עכשיו התחברות, ייתכן שמישהו מכיר את הסיסמה: יש לשנותה מיד.'], ['אין למסור את הקוד לאיש. לא נבקש אותו לעולם.']],
  }),
};

const TWO_FACTOR_EN = {
  enabled: { subject: 'Two-step sign-in is on for your MTB3A account', headline: 'Two-step sign-in is on', body: 'Two-step sign-in was just turned on for your MTB3A account, and your other devices were signed out.' },
  switched: { subject: 'Your MTB3A two-step sign-in method changed', headline: 'Your two-step method changed', body: 'The second step for your MTB3A account was just changed, and your other devices were signed out.' },
  disabled: { subject: 'Two-step sign-in is off for your MTB3A account', headline: 'Two-step sign-in is off', body: 'Two-step sign-in was just turned off for your MTB3A account.' },
  recovery_codes: { subject: 'New MTB3A recovery codes were made', headline: 'New recovery codes', body: 'New recovery codes were just made for your MTB3A account. The old ones no longer work.' },
  reset: { subject: 'Two-step sign-in was reset on your MTB3A account', headline: 'Two-step sign-in was reset', body: 'At your request, our support team turned off two-step sign-in for your MTB3A account and signed out every device.' },
} as const;
const TWO_FACTOR_AR = {
  enabled: { subject: 'فُعّل التحقق بخطوتين لحسابك في متابعة', headline: 'التحقق بخطوتين مفعّل', body: 'فُعّل للتو التحقق بخطوتين لحسابك في متابعة، وسُجّل خروج أجهزتك الأخرى.' },
  switched: { subject: 'تغيّرت طريقة التحقق بخطوتين في متابعة', headline: 'تغيّرت طريقة الخطوة الثانية', body: 'تغيّرت للتو الخطوة الثانية لحسابك في متابعة، وسُجّل خروج أجهزتك الأخرى.' },
  disabled: { subject: 'أُوقف التحقق بخطوتين لحسابك في متابعة', headline: 'التحقق بخطوتين متوقف', body: 'أُوقف للتو التحقق بخطوتين لحسابك في متابعة.' },
  recovery_codes: { subject: 'أُنشئت رموز استرداد جديدة في متابعة', headline: 'رموز استرداد جديدة', body: 'أُنشئت للتو رموز استرداد جديدة لحسابك في متابعة. الرموز القديمة لم تعد تعمل.' },
  reset: { subject: 'أُعيد ضبط التحقق بخطوتين لحسابك في متابعة', headline: 'أُعيد ضبط التحقق بخطوتين', body: 'بناءً على طلبك، أوقف فريق الدعم التحقق بخطوتين لحسابك في متابعة وسجّل خروج كل الأجهزة.' },
} as const;
const TWO_FACTOR_HE = {
  enabled: { subject: 'האימות הדו-שלבי הופעל בחשבון ב-MTB3A', headline: 'האימות הדו-שלבי הופעל', body: 'האימות הדו-שלבי הופעל זה עתה בחשבון ב-MTB3A, ובוצעה התנתקות מהמכשירים האחרים.' },
  switched: { subject: 'שיטת האימות הדו-שלבי ב-MTB3A השתנתה', headline: 'שיטת האימות הדו-שלבי השתנתה', body: 'השלב השני בחשבון ב-MTB3A שונה זה עתה, ובוצעה התנתקות מהמכשירים האחרים.' },
  disabled: { subject: 'האימות הדו-שלבי כבוי בחשבון ב-MTB3A', headline: 'האימות הדו-שלבי כבוי', body: 'האימות הדו-שלבי כובה זה עתה בחשבון ב-MTB3A.' },
  recovery_codes: { subject: 'נוצרו קודי שחזור חדשים ל-MTB3A', headline: 'קודי שחזור חדשים', body: 'נוצרו זה עתה קודי שחזור חדשים לחשבון ב-MTB3A. הקודים הישנים כבר אינם פועלים.' },
  reset: { subject: 'האימות הדו-שלבי אופס בחשבון ב-MTB3A', headline: 'האימות הדו-שלבי אופס', body: 'לבקשתכם, צוות התמיכה כיבה את האימות הדו-שלבי בחשבון ב-MTB3A ובוצעה התנתקות מכל המכשירים.' },
} as const;

type SecurityAlertKind = TemplateVars['security-alert']['kind'];
type SecurityLine = { subject: string; headline: string; body: string };
const isTaxAuthorityAlert = (kind: SecurityAlertKind) => kind.startsWith('tax_authority_');

/** MUT-1151 (ADR-420, SHAAM appendix §20): what happened, in a line; `p` is the profile's name. */
const SECURITY_EN = (p: string): Record<SecurityAlertKind, SecurityLine> => ({
  locked_out: { subject: 'Your MTB3A account was locked', headline: 'Account locked', body: 'Several wrong sign-in tries locked your MTB3A account.' },
  two_factor_failed: { subject: 'Wrong two-step codes on your MTB3A account', headline: 'Wrong two-step codes', body: 'Your password was entered, followed by several wrong two-step codes.' },
  new_device: { subject: 'New sign-in to your MTB3A account', headline: 'New sign-in', body: 'Your MTB3A account was just signed in on a new device.' },
  two_factor_off: { subject: 'Two-step sign-in is off for your MTB3A account', headline: 'Two-step sign-in is off', body: 'Two-step sign-in was just turned off for your MTB3A account.' },
  two_factor_reset: { subject: 'Two-step sign-in was reset on your MTB3A account', headline: 'Two-step sign-in was reset', body: 'Two-step sign-in was reset on your MTB3A account.' },
  tax_authority_connected: { subject: `${p} was connected to the Tax Authority`, headline: 'Connected to the Tax Authority', body: `${p} was just connected to the Tax Authority.` },
  tax_authority_disconnected: { subject: `${p} was disconnected from the Tax Authority`, headline: 'Disconnected from the Tax Authority', body: `${p} was just disconnected from the Tax Authority.` },
  tax_authority_refresh_refused: { subject: `The Tax Authority refused ${p}’s connection`, headline: 'Tax Authority connection refused', body: `The Tax Authority refused ${p}’s connection. Connect again from Invoicing.` },
  identity_linked: { subject: 'A Barmajiyat account was connected to MTB3A', headline: 'Barmajiyat account connected', body: 'A Barmajiyat account can now sign in to your MTB3A account.' },
});
const SECURITY_AR = (p: string): Record<SecurityAlertKind, SecurityLine> => ({
  locked_out: { subject: 'قُفل حسابك في متابعة', headline: 'الحساب مقفل', body: 'قُفل حسابك في متابعة بعد عدة محاولات دخول خاطئة.' },
  two_factor_failed: { subject: 'رموز خاطئة للتحقق بخطوتين في حسابك في متابعة', headline: 'رموز تحقق خاطئة', body: 'أُدخلت كلمة مرورك، ثم عدة رموز خاطئة للتحقق بخطوتين.' },
  new_device: { subject: 'تسجيل دخول جديد إلى حسابك في متابعة', headline: 'تسجيل دخول جديد', body: 'سُجّل الدخول للتو إلى حسابك في متابعة من جهاز جديد.' },
  two_factor_off: { subject: 'أُوقف التحقق بخطوتين لحسابك في متابعة', headline: 'التحقق بخطوتين متوقف', body: 'أُوقف للتو التحقق بخطوتين لحسابك في متابعة.' },
  two_factor_reset: { subject: 'أُعيد ضبط التحقق بخطوتين لحسابك في متابعة', headline: 'أُعيد ضبط التحقق بخطوتين', body: 'أُعيد ضبط التحقق بخطوتين لحسابك في متابعة.' },
  tax_authority_connected: { subject: `رُبط ${p} بسلطة الضرائب`, headline: 'الربط بسلطة الضرائب', body: `رُبط ${p} للتو بسلطة الضرائب.` },
  tax_authority_disconnected: { subject: `أُلغي ربط ${p} بسلطة الضرائب`, headline: 'إلغاء الربط بسلطة الضرائب', body: `أُلغي للتو ربط ${p} بسلطة الضرائب.` },
  tax_authority_refresh_refused: { subject: `رفضت سلطة الضرائب ربط ${p}`, headline: 'رُفض الربط بسلطة الضرائب', body: `رفضت سلطة الضرائب ربط ${p}. اربطه من جديد من صفحة الفوترة.` },
  identity_linked: { subject: 'رُبط حساب Barmajiyat بحسابك في متابعة', headline: 'رُبط حساب Barmajiyat', body: 'يمكن الآن تسجيل الدخول إلى حسابك في متابعة بحساب Barmajiyat.' },
});
const SECURITY_HE = (p: string): Record<SecurityAlertKind, SecurityLine> => ({
  locked_out: { subject: 'החשבון ב-MTB3A ננעל', headline: 'החשבון ננעל', body: 'החשבון ב-MTB3A ננעל לאחר כמה ניסיונות התחברות שגויים.' },
  two_factor_failed: { subject: 'קודי אימות דו-שלבי שגויים בחשבון ב-MTB3A', headline: 'קודי אימות שגויים', body: 'הסיסמה הוזנה, ואחריה כמה קודי אימות דו-שלבי שגויים.' },
  new_device: { subject: 'התחברות חדשה לחשבון ב-MTB3A', headline: 'התחברות חדשה', body: 'בוצעה זה עתה התחברות לחשבון ב-MTB3A ממכשיר חדש.' },
  two_factor_off: { subject: 'האימות הדו-שלבי כבוי בחשבון ב-MTB3A', headline: 'האימות הדו-שלבי כבוי', body: 'האימות הדו-שלבי כובה זה עתה בחשבון ב-MTB3A.' },
  two_factor_reset: { subject: 'האימות הדו-שלבי אופס בחשבון ב-MTB3A', headline: 'האימות הדו-שלבי אופס', body: 'האימות הדו-שלבי אופס בחשבון ב-MTB3A.' },
  tax_authority_connected: { subject: `${p} חובר לרשות המסים`, headline: 'חיבור לרשות המסים', body: `${p} חובר זה עתה לרשות המסים.` },
  tax_authority_disconnected: { subject: `החיבור של ${p} לרשות המסים נותק`, headline: 'ניתוק מרשות המסים', body: `החיבור של ${p} לרשות המסים נותק זה עתה.` },
  tax_authority_refresh_refused: { subject: `רשות המסים דחתה את החיבור של ${p}`, headline: 'רשות המסים דחתה את החיבור', body: `רשות המסים דחתה את החיבור של ${p}. יש להתחבר מחדש מעמוד החשבוניות.` },
  identity_linked: { subject: 'חשבון Barmajiyat חובר לחשבון ב-MTB3A', headline: 'חובר חשבון Barmajiyat', body: 'אפשר להתחבר עכשיו לחשבון ב-MTB3A עם חשבון Barmajiyat.' },
});

/** MUT-1151 (ADR-420): an attack alert. One line, the device when there is one, one action. */
const securityAlert: Copy<'security-alert'> = {
  en: ({ kind, device, profileName, link }) => {
    const line = SECURITY_EN(profileName ?? 'Your business')[kind];
    return {
      subject: line.subject,
      preheader: line.body,
      headline: line.headline,
      intro: [[line.body]],
      ...(device ? { details: [{ label: 'Device', value: device }] } : {}),
      action: isTaxAuthorityAlert(kind) ? { label: 'Open Invoicing', href: link } : { label: 'Set a new password', href: link },
      outro: [[isTaxAuthorityAlert(kind) ? 'Not you? Reply to this email.' : 'Not you? Set a new password now, then reply to this email.']],
    };
  },
  ar: ({ kind, device, profileName, link }) => {
    const line = SECURITY_AR(profileName ?? 'مصلحتك')[kind];
    return {
      subject: line.subject,
      preheader: line.body,
      headline: line.headline,
      intro: [[line.body]],
      ...(device ? { details: [{ label: 'الجهاز', value: device }] } : {}),
      action: isTaxAuthorityAlert(kind) ? { label: 'فتح الفوترة', href: link } : { label: 'تعيين كلمة مرور جديدة', href: link },
      outro: [[isTaxAuthorityAlert(kind) ? 'لست أنت؟ ردّ على هذه الرسالة.' : 'لست أنت؟ عيّن كلمة مرور جديدة الآن، ثم ردّ على هذه الرسالة.']],
    };
  },
  he: ({ kind, device, profileName, link }) => {
    const line = SECURITY_HE(profileName ?? 'העסק')[kind];
    return {
      subject: line.subject,
      preheader: line.body,
      headline: line.headline,
      intro: [[line.body]],
      ...(device ? { details: [{ label: 'מכשיר', value: device }] } : {}),
      action: isTaxAuthorityAlert(kind) ? { label: 'פתיחת החשבוניות', href: link } : { label: 'הגדרת סיסמה חדשה', href: link },
      outro: [[isTaxAuthorityAlert(kind) ? 'פעולה לא מוכרת? השיבו להודעה זו.' : 'פעולה לא מוכרת? הגדירו סיסמה חדשה עכשיו, ואז השיבו להודעה זו.']],
    };
  },
};

/** MUT-710 (D8, D9): two-step sign-in changed on the account. */
const twoFactorChanged: Copy<'two-factor-changed'> = {
  en: ({ change, method, signInLink }) => ({
    subject: TWO_FACTOR_EN[change].subject,
    preheader: "If this was you, there's nothing to do.",
    headline: TWO_FACTOR_EN[change].headline,
    intro: [[TWO_FACTOR_EN[change].body], [`Method: ${method === 'totp' ? 'authenticator app' : 'code by email'}.`]],
    action: { label: 'Sign in', href: signInLink },
    outro: [["If this wasn't you, set a new password from the sign-in page right away, then reply to this email so we can help."]],
  }),
  ar: ({ change, method, signInLink }) => ({
    subject: TWO_FACTOR_AR[change].subject,
    preheader: 'إن كنت أنت، فلا يلزمك أي إجراء.',
    headline: TWO_FACTOR_AR[change].headline,
    intro: [[TWO_FACTOR_AR[change].body], [`الطريقة: ${method === 'totp' ? 'تطبيق المصادقة' : 'رمز بالبريد الإلكتروني'}.`]],
    action: { label: 'تسجيل الدخول', href: signInLink },
    outro: [['إذا لم تكن أنت، فعيّن كلمة مرور جديدة من صفحة تسجيل الدخول فورًا، ثم ردّ على هذه الرسالة لنساعدك.']],
  }),
  he: ({ change, method, signInLink }) => ({
    subject: TWO_FACTOR_HE[change].subject,
    preheader: 'אם זו הייתה פעולתכם, אין צורך בשום פעולה נוספת.',
    headline: TWO_FACTOR_HE[change].headline,
    intro: [[TWO_FACTOR_HE[change].body], [`שיטה: ${method === 'totp' ? 'אפליקציית אימות' : 'קוד בדוא״ל'}.`]],
    action: { label: 'התחברות', href: signInLink },
    outro: [['אם זו לא הייתה פעולתכם, הגדירו מיד סיסמה חדשה מדף ההתחברות, ואז השיבו להודעה זו כדי שנוכל לעזור.']],
  }),
};

const passkeyAdded: Copy<'passkey-added'> = {
  en: ({ passkeyName, signInLink }) => ({
    subject: 'A passkey was added to your MTB3A account',
    preheader: 'A passkey was just added to your account.',
    headline: 'A passkey was added',
    intro: [['A passkey was just added to your MTB3A account.']],
    details: [{ label: 'Passkey', value: passkeyName }],
    action: { label: 'Sign in', href: signInLink },
    outro: [["Not you? Sign in, change your password, then remove this passkey from Passkeys in your account. Reply to this email if you need help."]],
  }),
  ar: ({ passkeyName, signInLink }) => ({
    subject: 'أُضيف مفتاح مرور إلى حسابك في متابعة',
    preheader: 'أُضيف للتو مفتاح مرور إلى حسابك.',
    headline: 'أُضيف مفتاح مرور',
    intro: [['أُضيف للتو مفتاح مرور إلى حسابك في متابعة.']],
    details: [{ label: 'مفتاح المرور', value: passkeyName }],
    action: { label: 'تسجيل الدخول', href: signInLink },
    outro: [['لم تكن أنت؟ سجّل الدخول وغيّر كلمة المرور، ثم احذف مفتاح المرور هذا من «مفاتيح المرور» في حسابك. ردّ على هذه الرسالة إن احتجت إلى مساعدة.']],
  }),
  he: ({ passkeyName, signInLink }) => ({
    subject: 'נוסף מפתח גישה לחשבון ב-MTB3A',
    preheader: 'מפתח גישה נוסף זה עתה לחשבון.',
    headline: 'נוסף מפתח גישה',
    intro: [['מפתח גישה נוסף זה עתה לחשבון ב-MTB3A.']],
    details: [{ label: 'מפתח גישה', value: passkeyName }],
    action: { label: 'התחברות', href: signInLink },
    outro: [['אם זו לא הייתה פעולתכם, התחברו, שנו את הסיסמה, ואז הסירו את מפתח הגישה הזה מ«מפתחות גישה» בחשבון שלכם. השיבו להודעה זו אם צריך עזרה.']],
  }),
};

/**
 * MUT-525 (DD8, ADR-237): a launch-offer year ends; the plan renews at the subscription's own price. Built like
 * `account-closing`: the day in the headline, a details panel, one action, and how to cancel before it renews.
 */
/**
 * MUT-846 (ADR-512): the plan of the person who created a shared profile ends. Names the profile and the day, nothing
 * about what changes; one button. Arabic is a draft until Basel or a native reviewer approves it (arabic-copy.md).
 */
const coownerCoverageEnding: Copy<'coowner-coverage-ending'> = {
  en: ({ profileName, endsOn, signInLink }) => ({
    subject: `The plan covering “${profileName}” ends on ${mailDay(endsOn, 'en')}`,
    preheader: 'Open MTB3A to see what changes.',
    headline: `The plan covering “${profileName}” ends on ${mailDay(endsOn, 'en')}`,
    intro: [['The person who created this profile is ending the plan that covers it.']],
    details: [
      { label: 'Profile', value: profileName },
      { label: 'Ends on', value: mailDay(endsOn, 'en') },
    ],
    action: { label: 'Open MTB3A', href: signInLink },
  }),
  ar: ({ profileName, endsOn, signInLink }) => ({
    subject: `ينتهي الاشتراك الذي يغطي «${profileName}» بتاريخ ${mailDay(endsOn, 'ar')}`,
    preheader: 'افتح متابعة لترى ما سيتغيّر.',
    headline: `ينتهي الاشتراك الذي يغطي «${profileName}» بتاريخ ${mailDay(endsOn, 'ar')}`,
    intro: [['من أنشأ هذا الملف ينهي الاشتراك الذي يغطيه.']],
    details: [
      { label: 'الملف', value: profileName },
      { label: 'ينتهي في', value: mailDay(endsOn, 'ar') },
    ],
    action: { label: 'فتح متابعة', href: signInLink },
  }),
  he: ({ profileName, endsOn, signInLink }) => ({
    subject: `המנוי שמכסה את «${profileName}» מסתיים ב-${mailDay(endsOn, 'he')}`,
    preheader: 'פתחו את MTB3A כדי לראות מה משתנה.',
    headline: `המנוי שמכסה את «${profileName}» מסתיים ב-${mailDay(endsOn, 'he')}`,
    intro: [['מי שיצר את הפרופיל מסיים את המנוי שמכסה אותו.']],
    details: [
      { label: 'פרופיל', value: profileName },
      { label: 'מסתיים ב', value: mailDay(endsOn, 'he') },
    ],
    action: { label: 'פתיחת MTB3A', href: signInLink },
  }),
};

const offerRenewingSoon: Copy<'offer-renewing-soon'> = {
  en: ({ renewsOn, listAmount, currency, manageLink, plan }) => {
    const day = mailDay(renewsOn, 'en');
    const list = formatMinor(listAmount, currency);
    // MUT-703: the subscription's own plan; the legacy Freelancer plan when none is named.
    const planName = plan && plan !== 'freelancer' ? PLAN_NAMES_EN[plan] : 'Freelancer';
    return {
      subject: `Your MTB3A first year ends on ${day}`,
      preheader: `Your plan renews at ${list} a year.`,
      headline: `Your first year ends on ${day}`,
      intro: [['Your launch-offer year ends soon. Your plan then renews at the regular yearly price.']],
      details: [
        { label: 'Plan', value: `${planName}, yearly` },
        { label: 'Renews on', value: day },
        { label: 'New price', value: `${list} a year, plus VAT where it applies` },
      ],
      action: { label: 'Manage billing', href: manageLink },
      outro: [[`Don't want to renew? Cancel any time before ${day} from Manage billing. You keep the year you paid for.`]],
    };
  },
  ar: ({ renewsOn, listAmount, currency, manageLink, plan }) => {
    const day = mailDay(renewsOn, 'ar');
    // Isolated so the amount reads left to right inside Arabic (ADR-101).
    const list = `\u2068${formatMinor(listAmount, currency)}\u2069`;
    const planName = plan && plan !== 'freelancer' ? `«${PLAN_NAMES_AR[plan]}»` : 'المستقل';
    return {
      subject: `تنتهي سنتك الأولى في متابعة يوم ${day}`,
      preheader: `يتجدد اشتراكك بسعر ${list} سنويًا.`,
      headline: `تنتهي سنتك الأولى يوم ${day}`,
      intro: [['تنتهي قريبًا سنة عرض الإطلاق، ثم يتجدد اشتراكك بالسعر السنوي المعتاد.']],
      details: [
        { label: 'برنامج الاشتراك', value: `${planName}، سنويًا` },
        { label: 'يتجدد في', value: day },
        { label: 'السعر الجديد', value: `${list} سنويًا، وتُضاف ضريبة القيمة المضافة حيث تنطبق` },
      ],
      action: { label: 'إدارة الدفع', href: manageLink },
      outro: [[`لا تريد التجديد؟ ألغِ في أي وقت قبل ${day} من «إدارة الدفع»، وتبقى سنتك المدفوعة كاملة.`]],
    };
  },
  he: ({ renewsOn, listAmount, currency, manageLink, plan }) => {
    const day = mailDay(renewsOn, 'he');
    const list = `⁨${formatMinor(listAmount, currency)}⁩`;
    const planName = plan && plan !== 'freelancer' ? PLAN_NAMES_HE[plan] : 'Freelancer';
    return {
      subject: `השנה הראשונה ב-MTB3A מסתיימת ב-${day}`,
      preheader: `המסלול יתחדש במחיר ${list} לשנה.`,
      headline: `השנה הראשונה מסתיימת ב-${day}`,
      intro: [['שנת מבצע ההשקה מסתיימת בקרוב. לאחר מכן המסלול יתחדש לפי המחיר השנתי הרגיל.']],
      details: [
        { label: 'מסלול', value: `${planName}, שנתי` },
        { label: 'יום החידוש', value: day },
        { label: 'מחיר חדש', value: `${list} לשנה, בתוספת מע״מ כשהוא חל` },
      ],
      action: { label: 'ניהול חיוב', href: manageLink },
      outro: [[`ביטול החידוש אפשרי בכל עת לפני ${day} דרך ״ניהול חיוב״. השנה ששולמה נשארת במלואה.`]],
    };
  },
};

/**
 * MUT-533 (plan §6, copy approved by Basel 2026-11-02): a renewal payment failed; Stripe is retrying. No amount and no
 * card details: Basel declined naming the card's last digits, so ADR-159 §5 holds for both mails unchanged.
 */
const cardFailed: Copy<'card-failed'> = {
  en: ({ updateLink, accountantFreeClients }) => ({
    subject: "Your card didn't go through",
    preheader: accountantFreeClients ? 'All your client books stay open while we try again.' : 'Your MTB3A account stays fully open while we try again.',
    headline: "We couldn't take your payment",
    intro: accountantFreeClients
      ? [
          ['Your bank declined the payment for your MTB3A Accountant plan.'],
          ['All your client books stay open while we try again over the next few days.'],
        ]
      : [
          ['Your bank declined the payment for your MTB3A plan.'],
          ['Your account stays open while we try again over the next few days.'],
        ],
    action: { label: 'Update card', href: updateLink },
    outro: [["Already updated it? There's nothing else to do."]],
  }),
  ar: ({ updateLink, accountantFreeClients }) => ({
    subject: 'لم تنجح عملية الدفع ببطاقتك',
    preheader: accountantFreeClients ? 'تبقى كل دفاتر عملائك مفتوحة بينما نحاول مجددًا.' : 'يبقى حسابك في متابعة مفتوحًا بالكامل بينما نحاول مجددًا.',
    headline: 'لم نتمكن من تحصيل دفعتك',
    intro: accountantFreeClients
      ? [
          ['رفض البنك دفعة اشتراك المحاسب في متابعة.'],
          ['تبقى كل دفاتر عملائك مفتوحة بينما نحاول مجددًا خلال الأيام القادمة.'],
        ]
      : [
          ['رفض البنك دفعة اشتراكك في متابعة.'],
          ['يبقى حسابك مفتوحًا بينما نحاول مجددًا خلال الأيام القادمة.'],
        ],
    action: { label: 'تحديث البطاقة', href: updateLink },
    outro: [['حدّثتها بالفعل؟ لا يلزمك أي إجراء آخر.']],
  }),
  he: ({ updateLink, accountantFreeClients }) => ({
    subject: 'התשלום בכרטיס לא עבר',
    preheader: accountantFreeClients ? 'כל כרטסות הלקוחות נשארות פתוחות בזמן שאנחנו מנסים שוב.' : 'החשבון שלכם ב-MTB3A נשאר פתוח במלואו בזמן שאנחנו מנסים שוב.',
    headline: 'לא הצלחנו לחייב את התשלום',
    intro: accountantFreeClients
      ? [
          ['הבנק דחה את התשלום עבור מסלול רואה החשבון ב-MTB3A.'],
          ['כל כרטסות הלקוחות נשארות פתוחות בזמן שאנחנו מנסים שוב בימים הקרובים.'],
        ]
      : [
          ['הבנק דחה את התשלום עבור המסלול ב-MTB3A.'],
          ['החשבון נשאר פתוח בזמן שאנחנו מנסים שוב בימים הקרובים.'],
        ],
    action: { label: 'עדכון כרטיס', href: updateLink },
    outro: [['הכרטיס כבר עודכן? אין צורך בשום פעולה נוספת.']],
  }),
};

/** MUT-533: the one reminder. "At most": Stripe may give up before the window ends. Read-only only while the gate is on. */
const cardFailedReminder: Copy<'card-failed-reminder'> = {
  en: ({ daysLeft, readOnlyAfter, starterAfter, updateLink, accountantFreeClients }) => ({
    subject: 'Your card still isn’t going through',
    preheader: accountantFreeClients ? 'Update it to keep all your client books open.' : 'Update it to keep your account open.',
    headline: 'Your payment still hasn’t gone through',
    intro: [
      ['We tried again, and your bank still declines the payment.'],
      [
        accountantFreeClients
          ? `If it isn't updated, your Accountant plan ends within ${enDays(daysLeft)} at most. Your ${accountantFreeClients} oldest client books stay open; the others lock until you subscribe again. Your own records aren't affected.`
          : starterAfter
          ? `If it isn't updated, your plan ends within ${enDays(daysLeft)} at most, and you move to the free Starter plan. Your records stay.`
          : readOnlyAfter
          ? `If it isn't updated, your plan ends within ${enDays(daysLeft)} at most, and your account becomes read-only. Your records stay, and you can download them any time.`
          : `If it isn't updated, your plan ends within ${enDays(daysLeft)} at most. Your records stay, and you can download them any time.`,
      ],
    ],
    action: { label: 'Update card', href: updateLink },
    outro: [['Reply to this email if you need help.']],
  }),
  ar: ({ daysLeft, readOnlyAfter, starterAfter, updateLink, accountantFreeClients }) => ({
    subject: 'ما زالت عملية الدفع ببطاقتك لا تنجح',
    preheader: accountantFreeClients ? 'حدّث البطاقة لتبقى كل دفاتر عملائك مفتوحة.' : 'حدّث البطاقة ليبقى حسابك مفتوحًا.',
    headline: 'لم تُحصَّل دفعتك بعد',
    intro: [
      ['حاولنا مجددًا، وما زال البنك يرفض الدفعة.'],
      [
        accountantFreeClients
          ? `إن لم تُحدَّث، ينتهي برنامج المحاسب خلال ${arDays(daysLeft)} على الأكثر. تبقى أقدم ${accountantFreeClients} دفاتر عملاء مفتوحة، وتُقفل البقية حتى تشترك مجددًا. لا تتأثر سجلاتك أنت.`
          : starterAfter
          ? `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر وتنتقل إلى برنامج البداية المجاني. تبقى سجلاتك.`
          : readOnlyAfter
          ? `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر ويصبح حسابك للقراءة فقط. تبقى سجلاتك، ويمكنك تنزيلها في أي وقت.`
          : `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر. تبقى سجلاتك، ويمكنك تنزيلها في أي وقت.`,
      ],
    ],
    action: { label: 'تحديث البطاقة', href: updateLink },
    outro: [['ردّ على هذه الرسالة إن احتجت إلى مساعدة.']],
  }),
  he: ({ daysLeft, readOnlyAfter, starterAfter, updateLink, accountantFreeClients }) => ({
    subject: 'התשלום בכרטיס עדיין לא עובר',
    preheader: accountantFreeClients ? 'עדכון הכרטיס ישמור על כל כרטסות הלקוחות פתוחות.' : 'עדכון הכרטיס ישמור על החשבון פתוח.',
    headline: 'התשלום עדיין לא חויב',
    intro: [
      ['ניסינו שוב, והבנק עדיין דוחה את התשלום.'],
      [
        accountantFreeClients
          ? `אם הכרטיס לא יעודכן, מסלול רואה החשבון יסתיים תוך ${heDays(daysLeft)} לכל היותר. ${accountantFreeClients} כרטסות הלקוחות הוותיקות ביותר יישארו פתוחות, והיתר יינעלו עד להירשמות מחדש למסלול. הרשומות שלכם אינן מושפעות.`
          : starterAfter
          ? `אם הכרטיס לא יעודכן, המסלול יסתיים תוך ${heDays(daysLeft)} לכל היותר, והחשבון יעבור למסלול Starter החינמי. הרשומות נשארות.`
          : readOnlyAfter
          ? `אם הכרטיס לא יעודכן, המסלול יסתיים תוך ${heDays(daysLeft)} לכל היותר, והחשבון יעבור למצב קריאה בלבד. הרשומות נשארות, וניתן להוריד אותן בכל עת.`
          : `אם הכרטיס לא יעודכן, המסלול יסתיים תוך ${heDays(daysLeft)} לכל היותר. הרשומות נשארות, וניתן להוריד אותן בכל עת.`,
      ],
    ],
    action: { label: 'עדכון כרטיס', href: updateLink },
    outro: [['אפשר להשיב להודעה זו לקבלת עזרה.']],
  }),
};

/**
 * Communications Law s.30A: an advertisement names its sender (name, address, contact) in the message. The come-back offer, the product news
 * and the weekly guide share this line, as the policy and the terms name it (ADR-605: Barmajiyat Ltd, its registered office, info@mtb3a.com).
 */
export const PROMO_SENDER: Record<UserLocale, string> = {
  en: 'Sent by Barmajiyat Ltd, 65 London Wall, London, United Kingdom. Contact: info@mtb3a.com.',
  ar: 'أرسلتها Barmajiyat Ltd، 65 London Wall، لندن، المملكة المتحدة. للتواصل: info@mtb3a.com.',
  he: 'נשלח על ידי Barmajiyat Ltd, 65 London Wall, לונדון, בריטניה. ליצירת קשר: info@mtb3a.com.',
};
/** MUT-2877 (Basel, 2027-01-02): every offer's footer calls itself promotional, until the lawyer's answer on s.30A. */
const PROMOTIONAL_LINE: Record<UserLocale, string> = {
  en: 'This is a promotional email from MTB3A',
  ar: 'هذه رسالة إعلانية من متابعة',
  he: 'זוהי הודעה שיווקית מ-MTB3A',
};
/**
 * MUT-534 (plan §6, copy approved by Basel 2026-11-02; ADR-243 overrides ADR-159 §5 for this mail): 30 and 90 days
 * after a paid plan ended. The records are still there; the first month back costs the list price less the come-back
 * coupon's amount. Only the subject differs between the two stages.
 */
const comebackOffer: Copy<'comeback-offer'> = {
  en: ({ stage, firstMonth, listMonth, firstYear, listYear, currency, subscribeLink, offLink, plan }) => {
    const money = (amount: number) => formatMinor(amount, currency);
    const [first, month] = [money(firstMonth), money(listMonth)] as const;
    // MUT-703: the plans' come-back names the plan; a first year only where the offer has one (§13 Q4: monthly only).
    const named = plan && plan !== 'freelancer' ? PLAN_NAMES_EN[plan] : null;
    const yearLine = firstYear !== null && listYear !== null ? ` Prefer a year? Your first year is ${money(firstYear)}, then ${money(listYear)}.` : '';
    return {
      subject: `${stage === 'day-30' ? 'Your MTB3A records are still here' : `Come back to MTB3A for ${first} your first month`}`,
      preheader: `Your first month back is ${first}, then ${month} a month.`,
      headline: 'Your records are still here',
      intro: [
        ['Everything you kept in MTB3A is still in your account, and you can read and download it any time.'],
        [`Come back${named ? ` to ${named}` : ''} for ${first} for your first month, then ${month} a month.${yearLine}`],
      ],
      details: [
        ...(named ? [{ label: 'Plan', value: named }] : []),
        { label: 'First month back', value: first },
        { label: 'Then', value: `${month} a month, plus VAT where it applies` },
      ],
      action: { label: 'Come back to MTB3A', href: subscribeLink },
      outro: [['This offer is one time only.']],
      // ADR-279: a promotional mail always offers its way out
      optOut: { text: "Don't want offers from MTB3A?", label: 'Unsubscribe.', href: offLink, after: 'Emails about your account still reach you.' },
      sender: PROMO_SENDER.en,
      promotionalLine: PROMOTIONAL_LINE.en,
    };
  },
  ar: ({ stage, firstMonth, listMonth, firstYear, listYear, currency, subscribeLink, offLink, plan }) => {
    // Isolated so each amount reads left to right inside Arabic (ADR-101).
    const money = (amount: number) => `\u2068${formatMinor(amount, currency)}\u2069`;
    const [first, month] = [money(firstMonth), money(listMonth)] as const;
    const named = plan && plan !== 'freelancer' ? PLAN_NAMES_AR[plan] : null;
    const yearLine = firstYear !== null && listYear !== null ? ` تفضّل الاشتراك السنوي؟ سنتك الأولى بـ ${money(firstYear)}، ثم ${money(listYear)}.` : '';
    return {
      subject: `${stage === 'day-30' ? 'سجلاتك في متابعة ما زالت هنا' : `عُد إلى متابعة بـ ${first} لشهرك الأول`}`,
      preheader: `شهرك الأول عند العودة بـ ${first}، ثم ${month} شهريًا.`,
      headline: 'سجلاتك ما زالت هنا',
      intro: [
        ['كل ما حفظته في متابعة ما زال في حسابك، ويمكنك قراءته وتنزيله في أي وقت.'],
        [`عُد${named ? ` إلى «${named}»` : ''} بـ ${first} لشهرك الأول، ثم ${month} شهريًا.${yearLine}`],
      ],
      details: [
        ...(named ? [{ label: 'برنامج الاشتراك', value: `«${named}»` }] : []),
        { label: 'الشهر الأول عند العودة', value: first },
        { label: 'بعد ذلك', value: `${month} شهريًا، وتُضاف ضريبة القيمة المضافة حيث تنطبق` },
      ],
      action: { label: 'العودة إلى متابعة', href: subscribeLink },
      outro: [['هذا العرض مرة واحدة فقط.']],
      optOut: { text: 'لا تريد عروضًا من متابعة؟', label: 'ألغِ الاشتراك.', href: offLink, after: 'وتبقى الرسائل المتعلقة بحسابك تصلك.' },
      sender: PROMO_SENDER.ar,
      promotionalLine: PROMOTIONAL_LINE.ar,
    };
  },
  he: ({ stage, firstMonth, listMonth, firstYear, listYear, currency, subscribeLink, offLink, plan }) => {
    const money = (amount: number) => `⁨${formatMinor(amount, currency)}⁩`;
    const [first, month] = [money(firstMonth), money(listMonth)] as const;
    const named = plan && plan !== 'freelancer' ? PLAN_NAMES_HE[plan] : null;
    const yearLine = firstYear !== null && listYear !== null ? ` לתשלום שנתי: השנה הראשונה ב-${money(firstYear)}, לאחר מכן ${money(listYear)}.` : '';
    return {
      subject: `${stage === 'day-30' ? 'הרשומות שלכם ב-MTB3A עדיין כאן' : `חזרו ל-MTB3A ב-${first} לחודש הראשון`}`,
      preheader: `החודש הראשון בחזרה ב-${first}, לאחר מכן ${month} לחודש.`,
      headline: 'הרשומות שלכם עדיין כאן',
      intro: [
        ['כל מה שנשמר ב-MTB3A עדיין בחשבון, וניתן לקרוא ולהוריד אותו בכל עת.'],
        [`חזרו${named ? ` למסלול ${named}` : ''} ב-${first} לחודש הראשון, לאחר מכן ${month} לחודש.${yearLine}`],
      ],
      details: [
        ...(named ? [{ label: 'מסלול', value: named }] : []),
        { label: 'החודש הראשון בחזרה', value: first },
        { label: 'לאחר מכן', value: `${month} לחודש, בתוספת מע״מ כשהוא חל` },
      ],
      action: { label: 'חזרה ל-MTB3A', href: subscribeLink },
      outro: [['ההצעה חד-פעמית בלבד.']],
      optOut: { text: 'להפסיק לקבל הצעות מ-MTB3A?', label: 'ביטול הרישום.', href: offLink, after: 'הודעות על החשבון ממשיכות להישלח.' },
      sender: PROMO_SENDER.he,
      promotionalLine: PROMOTIONAL_LINE.he,
    };
  },
};

/**
 * MUT-535: a canonical decimal in its currency, as Intl writes it in English (₪12,400, $1,234.50, JOD 1,234.500):
 * whole amounts without a fraction, otherwise the currency's own digits. Arabic mails isolate it (ADR-101).
 */
function summaryMoney(m: MailMoney): string {
  const digits = new Intl.NumberFormat('en-US', { style: 'currency', currency: m.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const whole = /^-?\d+(\.0+)?$/.test(m.amount);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: m.currency, minimumFractionDigits: whole ? 0 : digits, maximumFractionDigits: digits }).format(Number(m.amount));
}

const isolate = (text: string) => `⁨${text}⁩`;

/** The month's name (Levantine in Arabic, ADR-253), with the year when asked. */
function monthName(month: { year: number; month: number }, locale: UserLocale, withYear: boolean): string {
  return new Intl.DateTimeFormat(intlTag(locale), { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(Date.UTC(month.year, month.month - 1, 1)));
}

function enEntries(n: number): string {
  return n === 1 ? '1 entry' : `${n} entries`;
}

/** Arabic counted noun: قيد واحد، قيدان، 3–10 قيود، 11+ قيدًا. */
function arEntries(n: number): string {
  if (n === 1) return 'قيد واحد';
  if (n === 2) return 'قيدان';
  return n <= 10 ? `${n} قيود` : `${n} قيدًا`;
}

/**
 * MUT-535 (plan §7a, copy approved by Basel 2026-11-21; ADR-259 overrides ADR-159 §5 for this mail): last month in
 * the person's books, one panel per profile, per currency and never converted.
 */
const monthlySummary: Copy<'monthly-summary'> = {
  en: ({ month, asOf, profiles, yearly, offLink }) => {
    const amounts = (rows: MailMoney[]) => rows.map(summaryMoney).join(' · ');
    const name = monthName(month, 'en', false);
    const panel = (p: MailSummaryProfile) => ({
      title: p.name,
      rows: [
        { label: `Received in ${name}`, value: p.cameIn.length > 0 ? amounts(p.cameIn) : 'Nothing recorded' },
        // MUT-660: invoicing profiles only.
        ...(p.invoiceSplit
          ? [
              { label: 'Invoice income', value: p.invoiceSplit.invoiceIncome.length > 0 ? amounts(p.invoiceSplit.invoiceIncome) : 'None' },
              { label: 'Not for invoice', value: p.invoiceSplit.notForInvoice.length > 0 ? amounts(p.invoiceSplit.notForInvoice) : 'None' },
            ]
          : []),
        { label: 'Still owed', value: p.owed.length > 0 ? amounts(p.owed) : 'Nothing owed' },
        { label: 'Late', value: p.overdue.length > 0 ? `${amounts(p.overdue)} (${enEntries(p.overdueCount)})` : 'Nothing late' },
      ],
      link: { label: `Open ${p.name}`, href: p.link },
    });
    return {
      subject: `Your ${name} in MTB3A`,
      preheader: "What came in, what's still owed, and what's late.",
      headline: `${monthName(month, 'en', true)} at a glance`,
      intro: [["Here's last month in your books."]],
      sections: profiles.map(panel),
      ...(yearly ? { secondary: { label: `Switch to yearly and save ${summaryMoney({ currency: yearly.currency, amount: (yearly.savings / 100).toFixed(2) })} a year`, href: yearly.link } } : {}),
      outro: [[`Still owed and late as of ${mailDay(asOf, 'en')}.`]],
      optOut: { text: "Don't want this monthly email?", label: 'Turn it off.', href: offLink, after: 'You can turn it back on in Settings › Notifications.' },
    };
  },
  ar: ({ month, asOf, profiles, yearly, offLink }) => {
    // Isolated so each amount and each profile's name reads in its own direction inside Arabic (ADR-101).
    const amounts = (rows: MailMoney[]) => rows.map((m) => isolate(summaryMoney(m))).join(' · ');
    const name = monthName(month, 'ar', false);
    const panel = (p: MailSummaryProfile) => ({
      title: p.name,
      rows: [
        { label: `المستلَم في ${name}`, value: p.cameIn.length > 0 ? amounts(p.cameIn) : 'لا يوجد شيء مسجّل' },
        ...(p.invoiceSplit
          ? [
              { label: 'دخل مفوتر', value: p.invoiceSplit.invoiceIncome.length > 0 ? amounts(p.invoiceSplit.invoiceIncome) : 'لا يوجد شيء' },
              { label: 'خارج الفوترة', value: p.invoiceSplit.notForInvoice.length > 0 ? amounts(p.invoiceSplit.notForInvoice) : 'لا يوجد شيء' },
            ]
          : []),
        { label: 'المستحق', value: p.owed.length > 0 ? amounts(p.owed) : 'لا شيء مستحق' },
        { label: 'المتأخر', value: p.overdue.length > 0 ? `${amounts(p.overdue)} (${arEntries(p.overdueCount)})` : 'لا يوجد شيء متأخر' },
      ],
      link: { label: `فتح ${isolate(p.name)}`, href: p.link },
    });
    return {
      subject: `${name} في متابعة`,
      preheader: 'ما وصلك، وما زال مستحقًا لك، وما تأخّر.',
      headline: `${monthName(month, 'ar', true)} باختصار`,
      intro: [['هذا ما جرى في دفاترك الشهر الماضي.']],
      sections: profiles.map(panel),
      ...(yearly ? { secondary: { label: `الانتقال إلى الاشتراك السنوي وتوفير ${isolate(summaryMoney({ currency: yearly.currency, amount: (yearly.savings / 100).toFixed(2) }))} في السنة`, href: yearly.link } } : {}),
      outro: [[`المستحق والمتأخر كما في ${mailDay(asOf, 'ar')}.`]],
      optOut: { text: 'لا تريد هذه الرسالة الشهرية؟', label: 'أوقفها.', href: offLink, after: 'ويمكنك إعادتها من الإعدادات › الإشعارات.' },
    };
  },
  he: ({ month, asOf, profiles, yearly, offLink }) => {
    // Isolated so each amount and each profile's name reads in its own direction inside Hebrew (ADR-101).
    const amounts = (rows: MailMoney[]) => rows.map((m) => isolate(summaryMoney(m))).join(' · ');
    const name = monthName(month, 'he', false);
    const panel = (p: MailSummaryProfile) => ({
      title: p.name,
      rows: [
        { label: `התקבל ב${name}`, value: p.cameIn.length > 0 ? amounts(p.cameIn) : 'לא נרשם דבר' },
        ...(p.invoiceSplit
          ? [
              { label: 'הכנסה מחשבוניות', value: p.invoiceSplit.invoiceIncome.length > 0 ? amounts(p.invoiceSplit.invoiceIncome) : 'אין' },
              { label: 'מחוץ לחשבוניות', value: p.invoiceSplit.notForInvoice.length > 0 ? amounts(p.invoiceSplit.notForInvoice) : 'אין' },
            ]
          : []),
        { label: 'חוב פתוח', value: p.owed.length > 0 ? amounts(p.owed) : 'אין חוב פתוח' },
        { label: 'באיחור', value: p.overdue.length > 0 ? `${amounts(p.overdue)} (${heEntries(p.overdueCount)})` : 'אין חוב באיחור' },
      ],
      link: { label: `פתיחת ${isolate(p.name)}`, href: p.link },
    });
    return {
      subject: `${name} ב-MTB3A`,
      preheader: 'מה התקבל, מה עדיין חוב פתוח, ומה באיחור.',
      headline: `${monthName(month, 'he', true)} בקצרה`,
      intro: [['להלן מה שנרשם בספרים שלכם בחודש הקודם.']],
      sections: profiles.map(panel),
      ...(yearly ? { secondary: { label: `מעבר לתשלום שנתי וחיסכון של ${isolate(summaryMoney({ currency: yearly.currency, amount: (yearly.savings / 100).toFixed(2) }))} בשנה`, href: yearly.link } } : {}),
      outro: [[`חוב פתוח ובאיחור נכון ל-${mailDay(asOf, 'he')}.`]],
      optOut: { text: 'להפסיק לקבל את ההודעה החודשית?', label: 'ביטול ההרשמה.', href: offLink, after: 'ניתן להפעיל אותה מחדש ב"הגדרות" › "התראות".' },
    };
  },
};

/**
 * MUT-571 AC3: the Tax Authority asks the business owner to approve the connection again every 90 days. Ten days
 * before it ends, then once it has ended. Formal Arabic (MSA). The day count only: no date (ADR-159 §5).
 */
/** MUT-1903 (ux.md Messages, draft copy until the Arabic copy pass): the decision and the employer's name only. */
const form101Decision: Copy<'form101-decision'> = {
  en: ({ employerName, taxYear, decision }) => ({
    subject: decision === 'accepted' ? `${employerName}: your Form 101 for ${taxYear} was accepted` : `${employerName}: your Form 101 for ${taxYear} was rejected`,
    preheader: 'Open the link your employer sent you.',
    headline: decision === 'accepted' ? 'Form 101 accepted' : 'Form 101 rejected',
    intro: [[decision === 'accepted' ? `${employerName}: your Form 101 for ${taxYear} was accepted.` : `${employerName}: your Form 101 for ${taxYear} was rejected.`], ['Open the link your employer sent you to see it.']],
  }),
  ar: ({ employerName, taxYear, decision }) => ({
    subject: decision === 'accepted' ? `${employerName}: نموذج 101 لسنة ${taxYear} قُبل` : `${employerName}: نموذج 101 لسنة ${taxYear} رُفض`,
    preheader: 'افتح الرابط الذي أرسله لك صاحب العمل.',
    headline: decision === 'accepted' ? 'قُبل نموذج 101' : 'رُفض نموذج 101',
    intro: [[decision === 'accepted' ? `${employerName}: نموذج 101 لسنة ${taxYear} قُبل.` : `${employerName}: نموذج 101 لسنة ${taxYear} رُفض.`], ['افتح الرابط الذي أرسله لك صاحب العمل.']],
  }),
  he: ({ employerName, taxYear, decision }) => ({
    subject: decision === 'accepted' ? `${employerName}: טופס 101 לשנת ${taxYear} התקבל` : `${employerName}: טופס 101 לשנת ${taxYear} נדחה`,
    preheader: 'פתחו את הקישור שקיבלתם מהמעסיק.',
    headline: decision === 'accepted' ? 'טופס 101 התקבל' : 'טופס 101 נדחה',
    intro: [[decision === 'accepted' ? `${employerName}: טופס 101 לשנת ${taxYear} התקבל.` : `${employerName}: טופס 101 לשנת ${taxYear} נדחה.`], ['פתחו את הקישור שקיבלתם מהמעסיק.']],
  }),
};

const taxAuthorityReconnect: Copy<'tax-authority-reconnect'> = {
  en: ({ stage, daysLeft, profileName, link }) =>
    stage === 'soon'
      ? {
          subject: `Your MTB3A connection to the Tax Authority ends within ${enDays(daysLeft)}`,
          preheader: 'Connect again so invoices keep receiving allocation numbers.',
          headline: 'Approve the Tax Authority connection again',
          intro: [
            [`The connection between “${profileName}” and the Tax Authority ends within ${enDays(daysLeft)}.`],
            ['Sign in on the Tax Authority’s site and approve; it takes a minute.'],
          ],
          action: { label: 'Connect again', href: link },
          outro: [['Once it ends, invoices that need an allocation number wait until you connect again.']],
        }
      : {
          subject: 'Your MTB3A connection to the Tax Authority has ended',
          preheader: 'Connect again so invoices receive allocation numbers again.',
          headline: 'The Tax Authority connection has ended',
          intro: [
            [`The connection between “${profileName}” and the Tax Authority has ended.`],
            ['Invoices that need an allocation number wait until you connect again. Sign in on the Tax Authority’s site and approve; it takes a minute.'],
          ],
          action: { label: 'Connect again', href: link },
          outro: [['Reply to this email if you need help.']],
        },
  ar: ({ stage, daysLeft, profileName, link }) =>
    stage === 'soon'
      ? {
          subject: `ينتهي ربط متابعة بسلطة الضرائب خلال ${arDays(daysLeft)}`,
          preheader: 'أعد الربط لتواصل الفواتير الحصول على أرقام التخصيص.',
          headline: 'جدّد الموافقة على الربط بسلطة الضرائب',
          intro: [
            [`ينتهي ربط ملف «${profileName}» بسلطة الضرائب خلال ${arDays(daysLeft)}.`],
            ['سجّل الدخول في موقع سلطة الضرائب ووافق، ولا يستغرق ذلك سوى دقيقة.'],
          ],
          action: { label: 'إعادة الربط', href: link },
          outro: [['بعد انتهائه، تنتظر الفواتير التي تتطلّب رقم تخصيص حتى تعيد الربط.']],
        }
      : {
          subject: 'انتهى ربط متابعة بسلطة الضرائب',
          preheader: 'أعد الربط لتحصل الفواتير على أرقام التخصيص من جديد.',
          headline: 'انتهى الربط بسلطة الضرائب',
          intro: [
            [`انتهى ربط ملف «${profileName}» بسلطة الضرائب.`],
            ['تنتظر الفواتير التي تتطلّب رقم تخصيص حتى تعيد الربط. سجّل الدخول في موقع سلطة الضرائب ووافق، ولا يستغرق ذلك سوى دقيقة.'],
          ],
          action: { label: 'إعادة الربط', href: link },
          outro: [['ردّ على هذه الرسالة إن احتجت إلى مساعدة.']],
        },
  he: ({ stage, daysLeft, profileName, link }) =>
    stage === 'soon'
      ? {
          subject: `החיבור בין MTB3A לרשות המסים מסתיים תוך ${heDays(daysLeft)}`,
          preheader: 'חברו מחדש כדי שהחשבוניות ימשיכו לקבל מספרי הקצאה.',
          headline: 'אשרו מחדש את החיבור לרשות המסים',
          intro: [
            [`החיבור בין “${profileName}” לרשות המסים מסתיים תוך ${heDays(daysLeft)}.`],
            ['היכנסו לאתר רשות המסים ואשרו. הפעולה אורכת דקה.'],
          ],
          action: { label: 'חיבור מחדש', href: link },
          outro: [['לאחר הסיום, חשבוניות הדורשות מספר הקצאה ימתינו עד לחיבור מחדש.']],
        }
      : {
          subject: 'החיבור בין MTB3A לרשות המסים הסתיים',
          preheader: 'חברו מחדש כדי שהחשבוניות יקבלו שוב מספרי הקצאה.',
          headline: 'החיבור לרשות המסים הסתיים',
          intro: [
            [`החיבור בין “${profileName}” לרשות המסים הסתיים.`],
            ['חשבוניות הדורשות מספר הקצאה ימתינו עד לחיבור מחדש. היכנסו לאתר רשות המסים ואשרו. הפעולה אורכת דקה.'],
          ],
          action: { label: 'חיבור מחדש', href: link },
          outro: [['לעזרה, השיבו להודעה זו.']],
        },
};

const PLAN_NAMES_EN = { starter: 'Starter', solo: 'Pro', business: 'Business', firm: 'Firm' } as const;
const PLAN_NAMES_HE = { starter: 'Starter', solo: 'מקצועי', business: 'Business', firm: 'Firm' } as const;
const PLAN_NAMES_AR = { starter: 'البداية', solo: 'احترافي', business: 'تجاري', firm: 'مؤسسة' } as const;

/** MUT-734 (ADR-291): the plan, the day, and where to undo it. Nothing else (Basel's minimal-copy rule). */
const planChangeScheduled: Copy<'plan-change-scheduled'> = {
  en: ({ plan, changesOn, manageLink }) => {
    const day = mailDay(changesOn, 'en');
    return {
      subject: `Your MTB3A plan changes to ${PLAN_NAMES_EN[plan]} on ${day}`,
      preheader: `${PLAN_NAMES_EN[plan]} from ${day}.`,
      headline: `${PLAN_NAMES_EN[plan]} from ${day}`,
      intro: [[`Your plan changes to ${PLAN_NAMES_EN[plan]} on ${day}.`]],
      action: { label: 'Manage billing', href: manageLink },
    };
  },
  ar: ({ plan, changesOn, manageLink }) => {
    const day = mailDay(changesOn, 'ar');
    return {
      subject: `يتغيّر برنامج اشتراكك في متابعة إلى «${PLAN_NAMES_AR[plan]}» يوم ${day}`,
      preheader: `«${PLAN_NAMES_AR[plan]}» ابتداءً من ${day}.`,
      headline: `«${PLAN_NAMES_AR[plan]}» ابتداءً من ${day}`,
      intro: [[`يتغيّر برنامج اشتراكك إلى «${PLAN_NAMES_AR[plan]}» يوم ${day}.`]],
      action: { label: 'إدارة الاشتراك', href: manageLink },
    };
  },
  he: ({ plan, changesOn, manageLink }) => {
    const day = mailDay(changesOn, 'he');
    return {
      subject: `המסלול שלכם ב-MTB3A ישתנה ל-“${PLAN_NAMES_HE[plan]}” ב-${day}`,
      preheader: `“${PLAN_NAMES_HE[plan]}” החל מ-${day}.`,
      headline: `“${PLAN_NAMES_HE[plan]}” החל מ-${day}`,
      intro: [[`המסלול שלכם ישתנה ל-“${PLAN_NAMES_HE[plan]}” ב-${day}.`]],
      action: { label: 'ניהול החיוב', href: manageLink },
    };
  },
};

/**
 * MUT-765 (ADR-294): an accountant set the account up. Names him and the business (who and why, the claim page's
 * context line); the code he says in person is never in the mail. MUT-767: `reminder` words it as a reminder.
 */
const customerSetup: Copy<'customer-setup'> = {
  en: ({ accountantName, businessName, link, validDays, reminder, barmajiyat }) => ({
    subject: reminder ? `Reminder: finish setting up “${businessName}” on MTB3A` : `${accountantName} set up “${businessName}” for you on MTB3A`,
    preheader: barmajiyat ? 'Sign in with the code your accountant gave you.' : 'Set a password with the code your accountant gave you.',
    headline: reminder ? 'Your account is still waiting' : 'Your account is ready to claim',
    intro: [
      [`${accountantName} set up “${businessName}” for you on MTB3A.`],
      [barmajiyat ? 'Open the link, type the code your accountant gave you, and sign in with your Barmajiyat account. You can create one there.' : 'Open the link, type the code your accountant gave you, and set a password.'],
      [`The link works once and expires in ${enDays(validDays)}.`],
    ],
    action: { label: 'Set up my account', href: link },
    outro: [['Not expecting this? Ignore this email.']],
  }),
  ar: ({ accountantName, businessName, link, validDays, reminder, barmajiyat }) => ({
    subject: reminder ? `تذكير: أكمل إعداد «${businessName}» في متابعة` : `${accountantName} أعدّ لك «${businessName}» في متابعة`,
    preheader: barmajiyat ? 'ادخل بالرمز الذي أعطاك إياه محاسبك.' : 'عيّن كلمة المرور بالرمز الذي أعطاك إياه محاسبك.',
    headline: reminder ? 'حسابك ما زال بانتظارك' : 'حسابك جاهز لتستلمه',
    intro: [
      [`أعدّ ${accountantName} لك «${businessName}» في متابعة.`],
      [barmajiyat ? 'افتح الرابط، واكتب الرمز الذي أعطاك إياه محاسبك، ثم ادخل بحساب برمجيات. يمكنك إنشاؤه هناك.' : 'افتح الرابط، واكتب الرمز الذي أعطاك إياه محاسبك، ثم عيّن كلمة المرور.'],
      [`يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arDays(validDays)}.`],
    ],
    action: { label: 'إعداد حسابي', href: link },
    outro: [['لا تتوقع هذه الرسالة؟ تجاهلها.']],
  }),
  he: ({ accountantName, businessName, link, validDays, reminder, barmajiyat }) => ({
    subject: reminder ? `תזכורת: השלימו את הגדרת “${businessName}” ב-MTB3A` : `החשבון “${businessName}” הוגדר עבורכם ב-MTB3A`,
    preheader: barmajiyat ? 'היכנסו עם הקוד שנמסר לכם על ידי רואה החשבון.' : 'הגדירו סיסמה עם הקוד שנמסר לכם על ידי רואה החשבון.',
    headline: reminder ? 'החשבון שלכם עדיין ממתין' : 'החשבון שלכם מוכן לקבלה',
    intro: [
      [`החשבון “${businessName}” הוגדר עבורכם ב-MTB3A על ידי ${accountantName}.`],
      [barmajiyat ? 'פתחו את הקישור, הקלידו את הקוד שנמסר לכם על ידי רואה החשבון, והיכנסו עם חשבון Barmajiyat. אפשר ליצור אותו שם.' : 'פתחו את הקישור, הקלידו את הקוד שנמסר לכם על ידי רואה החשבון, והגדירו סיסמה.'],
      [`הקישור פועל פעם אחת בלבד, ותוקפו פג לאחר ${heDays(validDays)}.`],
    ],
    action: { label: 'הגדרת החשבון שלי', href: link },
    outro: [['לא ציפיתם להודעה זו? ניתן להתעלם ממנה.']],
  }),
};

/** MUT-765 (ACCT-6): the accountant changed the address; the link this address got no longer works. */
const customerSetupCancelled: Copy<'customer-setup-cancelled'> = {
  en: ({ accountantName, businessName }) => ({
    subject: 'Your MTB3A setup link no longer works',
    preheader: `${accountantName} sent it to another address.`,
    headline: 'This setup link no longer works',
    intro: [[`${accountantName} changed the address for “${businessName}” on MTB3A, so the setup link sent here no longer works.`]],
    outro: [['If this is your business, ask your accountant.']],
  }),
  ar: ({ accountantName, businessName }) => ({
    subject: 'رابط إعداد حسابك في متابعة لم يعد يعمل',
    preheader: `أرسله ${accountantName} إلى عنوان آخر.`,
    headline: 'رابط الإعداد هذا لم يعد يعمل',
    intro: [[`غيّر ${accountantName} عنوان البريد لـ«${businessName}» في متابعة، فلم يعد رابط الإعداد المرسل إلى هنا يعمل.`]],
    outro: [['إن كانت هذه مصلحتك، فاسأل محاسبك.']],
  }),
  he: ({ accountantName, businessName }) => ({
    subject: 'קישור ההגדרה שלכם ב-MTB3A כבר לא פועל',
    preheader: `נשלח על ידי ${accountantName} לכתובת אחרת.`,
    headline: 'קישור ההגדרה הזה כבר לא פועל',
    intro: [[`כתובת הדוא״ל של “${businessName}” ב-MTB3A שונתה על ידי ${accountantName}, ולכן קישור ההגדרה שנשלח לכאן כבר לא פועל.`]],
    outro: [['אם זה העסק שלכם, פנו לרואה החשבון.']],
  }),
};

/** MUT-767 (ADR-300): the accountant's daily digest of clients who have not claimed. Counts only. */
const accountantUnclaimedDigest: Copy<'accountant-unclaimed-digest'> = {
  en: ({ waiting, removingSoon, deskLink, offLink }) => ({
    subject: waiting === 1 ? '1 client hasn’t claimed their MTB3A account' : `${waiting} clients haven’t claimed their MTB3A accounts`,
    preheader: removingSoon > 0 ? `${removingSoon} removed within a week unless they claim or pay.` : 'Send them a new link from your desk.',
    headline: 'Clients waiting to claim',
    intro: [
      [waiting === 1 ? '1 client you set up hasn’t claimed the account yet.' : `${waiting} clients you set up haven’t claimed their accounts yet.`],
      ...(removingSoon > 0 ? [[removingSoon === 1 ? '1 of them hasn’t paid and is removed within a week.' : `${removingSoon} of them haven’t paid and are removed within a week.`]] : []),
    ],
    action: { label: 'Open my desk', href: deskLink },
    optOut: categoryOptOut('en', offLink),
  }),
  ar: ({ waiting, removingSoon, deskLink, offLink }) => ({
    subject: waiting === 1 ? 'عميل واحد لم يستلم حسابه في متابعة بعد' : `${waiting} من عملائك لم يستلموا حساباتهم في متابعة بعد`,
    preheader: removingSoon > 0 ? `${removingSoon} من هذه الحسابات تُحذف خلال أسبوع ما لم تُستلم أو تُدفع.` : 'أرسل لهم رابطًا جديدًا من مكتبك.',
    headline: 'عملاء بانتظار استلام حساباتهم',
    intro: [
      [waiting === 1 ? 'عميل واحد أعددت حسابه لم يستلمه بعد.' : `${waiting} من العملاء الذين أعددت حساباتهم لم يستلموها بعد.`],
      ...(removingSoon > 0 ? [[removingSoon === 1 ? 'واحد منها غير مدفوع ويُحذف خلال أسبوع.' : `${removingSoon} منها غير مدفوعة وتُحذف خلال أسبوع.`]] : []),
    ],
    action: { label: 'فتح مكتبي', href: deskLink },
    optOut: categoryOptOut('ar', offLink),
  }),
  he: ({ waiting, removingSoon, deskLink, offLink }) => ({
    subject: waiting === 1 ? 'הגדרת החשבון של לקוח אחד טרם הושלמה ב-MTB3A' : `הגדרת החשבונות של ${waiting} לקוחות טרם הושלמה ב-MTB3A`,
    preheader: removingSoon > 0 ? `${removingSoon} מהם יוסרו תוך שבוע, אלא אם יושלם החשבון או ישולם.` : 'שלחו להם קישור חדש מהשולחן שלכם.',
    headline: 'לקוחות ממתינים להשלמת החשבון',
    intro: [
      [waiting === 1 ? 'חשבון של לקוח אחד שהוגדר על ידיכם טרם הושלם.' : `${waiting} חשבונות של לקוחות שהוגדרו על ידיכם טרם הושלמו.`],
      ...(removingSoon > 0 ? [[removingSoon === 1 ? 'אחד מהם לא שולם ויוסר תוך שבוע.' : `${removingSoon} מהם לא שולמו ויוסרו תוך שבוע.`]] : []),
    ],
    action: { label: 'פתיחת השולחן', href: deskLink },
    optOut: categoryOptOut('he', offLink),
  }),
};

/** MUT-782: the period in words: a month, two months, or the year (Levantine month names in Arabic, ADR-253). */
function vatPeriodLabel(period: TemplateVars['vat-period-client']['period'], locale: UserLocale): string {
  // MUT-613: `period-ready` carries the same period shape
  if (period.kind === 'YEARLY') return String(period.year);
  if (period.kind === 'MONTHLY') return monthName({ year: period.year, month: period.firstMonth }, locale, true);
  return `${monthName({ year: period.year, month: period.firstMonth }, locale, false)} – ${monthName({ year: period.year, month: period.lastMonth }, locale, true)}`;
}

const vatPeriodClient: Copy<'vat-period-client'> = {
  en: ({ period, dueOn, link, reminder, offLink }) => {
    const label = vatPeriodLabel(period, 'en');
    return {
      subject: reminder ? `Reminder: all receipts for ${label} sent?` : `All receipts for ${label} sent?`,
      preheader: dueOn ? `VAT is due ${mailDay(dueOn, 'en')}.` : 'Open MTB3A and tap Done.',
      headline: `All receipts for ${label} sent?`,
      intro: [[dueOn ? `VAT for ${label} is due ${mailDay(dueOn, 'en')}.` : `${label} has ended.`], ['Send every receipt, then tap Done.']],
      action: { label: 'Open MTB3A', href: link },
      optOut: categoryOptOut('en', offLink),
    };
  },
  ar: ({ period, dueOn, link, reminder, offLink }) => {
    const label = vatPeriodLabel(period, 'ar');
    return {
      subject: reminder ? `تذكير: هل أُرسلت كل إيصالات ${label}؟` : `هل أُرسلت كل إيصالات ${label}؟`,
      preheader: dueOn ? `موعد ضريبة القيمة المضافة ${mailDay(dueOn, 'ar')}.` : 'افتح متابعة واضغط «تم».',
      headline: `هل أُرسلت كل إيصالات ${label}؟`,
      intro: [[dueOn ? `موعد ضريبة القيمة المضافة عن ${label}: ${mailDay(dueOn, 'ar')}.` : `انتهت فترة ${label}.`], ['أرسل كل الإيصالات ثم اضغط «تم».']],
      action: { label: 'فتح متابعة', href: link },
      optOut: categoryOptOut('ar', offLink),
    };
  },
  he: ({ period, dueOn, link, reminder, offLink }) => {
    const label = vatPeriodLabel(period, 'he');
    return {
      subject: reminder ? `תזכורת: האם כל הקבלות ל-${label} נשלחו?` : `האם כל הקבלות ל-${label} נשלחו?`,
      preheader: dueOn ? `מע״מ לתשלום עד ${mailDay(dueOn, 'he')}.` : 'פתחו את MTB3A ולחצו על “סיום”.',
      headline: `האם כל הקבלות ל-${label} נשלחו?`,
      intro: [[dueOn ? `מע״מ ל-${label} לתשלום עד ${mailDay(dueOn, 'he')}.` : `תקופת ${label} הסתיימה.`], ['שלחו את כל הקבלות, ואז לחצו על “סיום”.']],
      action: { label: 'פתיחת MTB3A', href: link },
      optOut: categoryOptOut('he', offLink),
    };
  },
};

const vatPeriodAccountantDigest: Copy<'vat-period-accountant-digest'> = {
  en: ({ ended, deskLink, offLink }) => ({
    subject: ended === 1 ? 'A VAT period ended for 1 client' : `VAT periods ended for ${ended} clients`,
    preheader: 'Open your desk to see who has sent receipts.',
    headline: 'VAT periods ended',
    intro: [[ended === 1 ? 'A VAT period ended for 1 client.' : `VAT periods ended for ${ended} clients.`]],
    action: { label: 'Open my desk', href: deskLink },
    optOut: categoryOptOut('en', offLink),
  }),
  ar: ({ ended, deskLink, offLink }) => ({
    subject: ended === 1 ? 'انتهت فترة التقرير لعميل واحد' : `انتهت فترة التقرير لـ${ended} من عملائك`,
    preheader: 'افتح مكتبك لترى من أرسل إيصالاته.',
    headline: 'فترات تقرير منتهية',
    intro: [[ended === 1 ? 'انتهت فترة التقرير لعميل واحد.' : `انتهت فترة التقرير لـ${ended} من عملائك.`]],
    action: { label: 'فتح مكتبي', href: deskLink },
    optOut: categoryOptOut('ar', offLink),
  }),
  he: ({ ended, deskLink, offLink }) => ({
    subject: ended === 1 ? 'תקופת מע״מ הסתיימה עבור לקוח אחד' : `תקופות מע״מ הסתיימו עבור ${ended} לקוחות`,
    preheader: 'פתחו את השולחן כדי לראות אילו לקוחות שלחו קבלות.',
    headline: 'תקופות מע״מ הסתיימו',
    intro: [[ended === 1 ? 'תקופת מע״מ הסתיימה עבור לקוח אחד.' : `תקופות מע״מ הסתיימו עבור ${ended} לקוחות.`]],
    action: { label: 'פתיחת השולחן', href: deskLink },
    optOut: categoryOptOut('he', offLink),
  }),
};

/**
 * MUT-1072 (epic MUT-1067): confirm an address for receipts by email (copy deck §9.1). Who added it, the profile its
 * forwards file into, how long the link works.
 */
const receiptSenderVerify: Copy<'receipt-sender-verify'> = {
  ar: ({ ownerName, email, profileName, link, hours }) => ({
    subject: `أكِّد ${email} لإيصالات متابعة`,
    preheader: `الرابط صالح ${hours} ساعة.`,
    headline: 'أكِّد هذا العنوان',
    intro: [[`أضاف ${ownerName} هذا العنوان لإرسال الإيصالات إلى «${profileName}».`]],
    details: [{ label: 'الملف', value: profileName }],
    action: { label: 'تأكيد العنوان', href: link },
    outro: [[`الرابط صالح ${hours} ساعة. إن لم يكن هذا طلبك، فتجاهل هذه الرسالة.`]],
  }),
  en: ({ ownerName, email, profileName, link, hours }) => ({
    subject: `Confirm ${email} for MTB3A receipts`,
    preheader: `The link works for ${hours} hours.`,
    headline: 'Confirm this address',
    intro: [[`${ownerName} added this address to send receipts to ${profileName}.`]],
    details: [{ label: 'Profile', value: profileName }],
    action: { label: 'Confirm address', href: link },
    outro: [[`The link works for ${hours} hours. Not you? Ignore this email.`]],
  }),
  he: ({ ownerName, email, profileName, link, hours }) => ({
    subject: `אישור ${email} לקבלות ב-MTB3A`,
    preheader: `הקישור בתוקף ${hours} שעות.`,
    headline: 'אישור הכתובת',
    intro: [[`${ownerName} הוסיפו את הכתובת הזו לשליחת קבלות אל «${profileName}».`]],
    details: [{ label: 'פרופיל', value: profileName }],
    action: { label: 'אישור הכתובת', href: link },
    outro: [[`הקישור בתוקף ${hours} שעות. לא ביקשתם? אפשר להתעלם מהמייל.`]],
  }),
};

/**
 * MUT-1002 (copy deck MUT-602, `checkin.mail.*`): the opt-in daily check-in. No amount, no client, no count: one
 * question and the way to log. Hebrew follows the deck's meaning (the deck is ar/en; the portal speaks Hebrew too).
 */
const CHECKIN_SUBJECT = {
  en: { 1: 'Anything to log from today?', 2: 'Paid for anything for work today?', 3: 'A minute for today’s books' },
  ar: { 1: 'شيء للتسجيل من اليوم؟', 2: 'دفعت شيئًا للعمل اليوم؟', 3: 'دقيقة لدفاتر اليوم' },
  he: { 1: 'יש משהו לרשום מהיום?', 2: 'שילמתם היום על משהו לעבודה?', 3: 'דקה לספרים של היום' },
} as const;
const dailyCheckin: Copy<'daily-checkin'> = {
  en: ({ variant, link, offLink }) => ({
    subject: CHECKIN_SUBJECT.en[variant],
    preheader: 'Log today’s expense while the receipt is at hand.',
    headline: CHECKIN_SUBJECT.en[variant],
    intro: [['Log today’s expense while the receipt is at hand.']],
    action: { label: 'Log an expense', href: link },
    optOut: { text: 'Don’t want this daily email?', label: 'Turn it off.', href: offLink, after: 'Emails about your account still reach you.' },
  }),
  ar: ({ variant, link, offLink }) => ({
    subject: CHECKIN_SUBJECT.ar[variant],
    preheader: 'سجّل مصروف اليوم والإيصال بين يديك.',
    headline: CHECKIN_SUBJECT.ar[variant],
    intro: [['سجّل مصروف اليوم والإيصال بين يديك.']],
    action: { label: 'تسجيل مصروف', href: link },
    optOut: { text: 'لا تريد هذه الرسالة اليومية؟', label: 'أوقفها.', href: offLink, after: 'وتبقى الرسائل المتعلقة بحسابك تصلك.' },
  }),
  he: ({ variant, link, offLink }) => ({
    subject: CHECKIN_SUBJECT.he[variant],
    preheader: 'רשמו את ההוצאה של היום כשהקבלה עוד ביד.',
    headline: CHECKIN_SUBJECT.he[variant],
    intro: [['רשמו את ההוצאה של היום כשהקבלה עוד ביד.']],
    action: { label: 'רישום הוצאה', href: link },
    optOut: { text: 'לא רוצים את המייל היומי?', label: 'כיבוי.', href: offLink, after: 'הודעות על החשבון ממשיכות להישלח.' },
  }),
};

/** MUT-1073 (copy deck §9.4): a forwarded email waits over this month's cap. Hold, never "not filed" (Basel). */
const receiptEmailCapReached: Copy<'receipt-email-cap-reached'> = {
  ar: ({ used, cap, month, until, plansLink }) => ({
    subject: `اكتمل حدّ الإيصالات بالبريد لشهر ${monthName(month, 'ar', true)}`,
    preheader: `${used} من ${cap}.`,
    headline: 'اكتمل حدّ هذا الشهر',
    intro: [[`${used} من ${cap}. ما تُعيد توجيهه الآن ينتظر حتى ${mailDay(until, 'ar')}.`]],
    ...(plansLink ? { action: { label: 'برامج الاشتراك', href: plansLink } } : {}),
  }),
  en: ({ used, cap, month, until, plansLink }) => ({
    subject: `Receipts by email: ${monthName(month, 'en', true)}'s limit is reached`,
    preheader: `${used} of ${cap}.`,
    headline: "This month's limit is reached",
    intro: [[`${used} of ${cap}. What you forward now waits until ${mailDay(until, 'en')}.`]],
    ...(plansLink ? { action: { label: 'See plans', href: plansLink } } : {}),
  }),
  he: ({ used, cap, month, until, plansLink }) => ({
    subject: `קבלות במייל: המכסה של ${monthName(month, 'he', true)} נוצלה`,
    preheader: `${used} מתוך ${cap}.`,
    headline: 'המכסה החודשית נוצלה',
    intro: [[`${used} מתוך ${cap}. מה שיועבר עכשיו ימתין עד ${mailDay(until, 'he')}.`]],
    ...(plansLink ? { action: { label: 'צפייה במסלולים', href: plansLink } } : {}),
  }),
};

/** MUT-1073 (copy deck §9.5): a forwarded email from an account with no paid plan. */
const receiptEmailNoPlan: Copy<'receipt-email-no-plan'> = {
  ar: ({ plansLink }) => ({
    subject: 'الإيصالات بالبريد في برامج الاشتراك المدفوعة',
    preheader: 'لم تُضَف الرسالة التي أعدت توجيهها.',
    headline: 'الإيصالات بالبريد في برامج الاشتراك المدفوعة',
    intro: [['لم تُضَف الرسالة التي أعدت توجيهها.']],
    ...(plansLink ? { action: { label: 'برامج الاشتراك', href: plansLink } } : {}),
  }),
  en: ({ plansLink }) => ({
    subject: 'Receipts by email is on paid plans',
    preheader: "The email you forwarded wasn't added.",
    headline: 'Receipts by email is on paid plans',
    intro: [["The email you forwarded wasn't added."]],
    ...(plansLink ? { action: { label: 'See plans', href: plansLink } } : {}),
  }),
  he: ({ plansLink }) => ({
    subject: 'קבלות במייל זמינות במסלולים בתשלום',
    preheader: 'המייל שהועבר לא נוסף.',
    headline: 'קבלות במייל זמינות במסלולים בתשלום',
    intro: [['המייל שהועבר לא נוסף.']],
    ...(plansLink ? { action: { label: 'צפייה במסלולים', href: plansLink } } : {}),
  }),
};

/** MUT-1297 (ADR-458 decision 10): emailed invoice copies wait over this month's scans. */
const invoiceCopiesHeld: Copy<'invoice-copies-held'> = {
  ar: ({ held, until, plansLink }) => ({
    subject: 'نسخ فواتير تنتظر',
    preheader: `${held} تنتظر حتى ${mailDay(until, 'ar')}`,
    headline: 'نسخ فواتير تنتظر',
    intro: [[`${held} تنتظر حتى ${mailDay(until, 'ar')}`]],
    ...(plansLink ? { action: { label: 'برامج الاشتراك', href: plansLink } } : {}),
  }),
  en: ({ held, until, plansLink }) => ({
    subject: 'Invoice copies waiting',
    preheader: `${held} until ${mailDay(until, 'en')}`,
    headline: 'Invoice copies waiting',
    intro: [[`${held} until ${mailDay(until, 'en')}`]],
    ...(plansLink ? { action: { label: 'Plans', href: plansLink } } : {}),
  }),
  he: ({ held, until, plansLink }) => ({
    subject: 'העתקי חשבוניות ממתינים',
    preheader: `${held} עד ${mailDay(until, 'he')}`,
    headline: 'העתקי חשבוניות ממתינים',
    intro: [[`${held} עד ${mailDay(until, 'he')}`]],
    ...(plansLink ? { action: { label: 'תוכניות', href: plansLink } } : {}),
  }),
};

const upgradeConfirmed: Copy<'upgrade-confirmed'> = {
  ar: ({ address }) => ({
    subject: 'برنامج اشتراكك فعّال',
    preheader: `أعِد توجيهها، والباقي علينا. ${address}`,
    headline: 'برنامج اشتراكك فعّال',
    intro: [['أعِد توجيهها، والباقي علينا. ', { ltr: address }]],
  }),
  en: ({ address }) => ({
    subject: 'Your plan is active',
    preheader: `Just forward. ${address}`,
    headline: 'Your plan is active',
    intro: [['Just forward. ', { ltr: address }]],
  }),
  he: ({ address }) => ({
    subject: 'המסלול שלכם פעיל',
    preheader: `פשוט מעבירים. ${address}`,
    headline: 'המסלול שלכם פעיל',
    intro: [['פשוט מעבירים. ', { ltr: address }]],
  }),
};

/**
 * MUT-1088 (copy deck §8 `emailInGmailAsk`, §9.3 button): Gmail asks to confirm forwarding from one of the person's
 * addresses. The Google link and code wait in the app only, so the link never travels by mail twice.
 */
const receiptEmailGmailConfirm: Copy<'receipt-email-gmail-confirm'> = {
  ar: ({ email, link }) => ({
    subject: `يطلب Gmail تأكيد إعادة التوجيه من ${email}`,
    preheader: 'أكِّد في Gmail',
    headline: 'أكِّد في Gmail',
    intro: [['يطلب Gmail تأكيد إعادة التوجيه من ', { ltr: email }]],
    action: { label: 'فتح متابعة', href: link },
  }),
  en: ({ email, link }) => ({
    subject: `Gmail asks to confirm forwarding from ${email}`,
    preheader: 'Confirm in Gmail',
    headline: 'Confirm in Gmail',
    intro: [['Gmail asks to confirm forwarding from ', { ltr: email }]],
    action: { label: 'Open MTB3A', href: link },
  }),
  he: ({ email, link }) => ({
    subject: `Gmail מבקש לאשר העברה מ-${email}`,
    preheader: 'אישור ב-Gmail',
    headline: 'אישור ב-Gmail',
    intro: [['Gmail מבקש לאשר העברה מ-', { ltr: email }]],
    action: { label: 'פתיחת MTB3A', href: link },
  }),
};

/**
 * MUT-981 (epic MUT-977; deck: ux.md `email.subject`, `email.off`): a message from the person's accountant. The
 * accountant's own words are the body, one paragraph per line, escaped by the frame. The footer mutes only this
 * accountant, by email; the app keeps every message.
 */
const PREVIEW_CHARS = 90;
const previewOf = (lines: readonly string[]) => {
  const first = lines.find((l) => l.trim().length > 0) ?? '';
  return first.length > PREVIEW_CHARS ? `${first.slice(0, PREVIEW_CHARS - 1)}…` : first;
};
/** MUT-1815: the sender's name, or the generic words when there is none (never an empty «من»). */
const nameOr = (name: string, generic: string) => name.trim() || generic;
/** Arabic and Hebrew: the name isolated (a Latin name's punctuation stays with it), or the generic words. */
const rtlNameOr = (name: string, generic: string) => (name.trim() ? isolate(name.trim()) : generic);
const accountantMessage: Copy<'accountant-message'> = {
  ar: ({ accountantName, lines, link, offLink }) => ({
    subject: `رسالة من ${rtlNameOr(accountantName, 'محاسبك')}`,
    preheader: previewOf(lines),
    headline: `رسالة من ${rtlNameOr(accountantName, 'محاسبك')}`,
    intro: lines.map((line) => [line]),
    action: { label: 'فتح الرسالة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ accountantName, lines, link, offLink }) => ({
    subject: `A message from ${nameOr(accountantName, 'your accountant')}`,
    preheader: previewOf(lines),
    headline: `A message from ${nameOr(accountantName, 'your accountant')}`,
    intro: lines.map((line) => [line]),
    action: { label: 'Open the message', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ accountantName, lines, link, offLink }) => ({
    subject: accountantName.trim() ? `הודעה מ-${isolate(accountantName.trim())}` : 'הודעה מרואה החשבון',
    preheader: previewOf(lines),
    headline: accountantName.trim() ? `הודעה מ-${isolate(accountantName.trim())}` : 'הודעה מרואה החשבון',
    intro: lines.map((line) => [line]),
    action: { label: 'פתיחת ההודעה', href: link },
    optOut: { text: '', label: 'הפסקת המיילים האלה', href: offLink, after: '' },
  }),
};

/**
 * MUT-1732 (epic MUT-1403): a client wrote to the accountant in their conversation. The profile's name (MUT-1815: or the
 * client's own) and one link, never the text (a mail covers every message of the next 15 minutes). ar/he approved by Basel
 * 2026-12-13 (MUT-1815). The footer is the accountant-notices category's way out.
 */
const clientMessage: Copy<'client-message'> = {
  ar: ({ profileName, link, offLink }) => ({
    subject: `رسالة جديدة من ${rtlNameOr(profileName, 'عميل')}`,
    preheader: 'افتح المحادثة',
    headline: `رسالة جديدة من ${rtlNameOr(profileName, 'عميل')}`,
    intro: [],
    action: { label: 'فتح المحادثة', href: link },
    optOut: categoryOptOut('ar', offLink),
  }),
  en: ({ profileName, link, offLink }) => ({
    subject: `New message from ${nameOr(profileName, 'a client')}`,
    preheader: 'Open the conversation',
    headline: `New message from ${nameOr(profileName, 'a client')}`,
    intro: [],
    action: { label: 'Open the conversation', href: link },
    optOut: categoryOptOut('en', offLink),
  }),
  he: ({ profileName, link, offLink }) => ({
    subject: profileName.trim() ? `הודעה חדשה מ-${isolate(profileName.trim())}` : 'הודעה חדשה מלקוח',
    preheader: 'פתיחת השיחה',
    headline: profileName.trim() ? `הודעה חדשה מ-${isolate(profileName.trim())}` : 'הודעה חדשה מלקוח',
    intro: [],
    action: { label: 'פתיחת השיחה', href: link },
    optOut: categoryOptOut('he', offLink),
  }),
};

/**
 * MUT-1563 (epic MUT-1561, copy deck ux.md §5; Hebrew draft until MUT-689): the accountant asks about one record. The
 * record as it was when asked and the reason chips; the accountant's own line stays in the app. One button to the record.
 */
const inquiryMail =
  (locale: UserLocale, words: { subject: (sender: string, record: string) => string; generic: string; open: { expense: string; other: string } }) =>
  ({ senderName, record, reasons, link, offLink }: TemplateVars['document-inquiry']) => {
    const sender = locale === 'en' ? nameOr(senderName, words.generic) : rtlNameOr(senderName, words.generic);
    const subject = words.subject(sender, inquiryRecord(locale, record));
    const party = record.party ? (locale === 'en' ? record.party : isolate(record.party)) : null;
    const line = [party, shortDate(locale, record.date)].filter(Boolean).join(' · ');
    return {
      subject,
      preheader: line,
      headline: subject,
      intro: [[line], ...reasons.map((r) => [reasonLabel(locale, r, record)])],
      action: { label: record.kind === 'expense' ? words.open.expense : words.open.other, href: link },
      optOut: categoryOptOut(locale, offLink),
    };
  };
const documentInquiry: Copy<'document-inquiry'> = {
  ar: inquiryMail('ar', { subject: (s, r) => `سؤال من ${s} عن ${r}`, generic: 'محاسبك', open: { expense: 'فتح المصروف', other: 'فتح السؤال' } }),
  en: inquiryMail('en', { subject: (s, r) => `A question from ${s} about ${r}`, generic: 'your accountant', open: { expense: 'Open expense', other: 'Open the question' } }),
  he: inquiryMail('he', { subject: (s, r) => `שאלה מ־${s} על ${r}`, generic: 'רואה החשבון', open: { expense: 'פתיחת ההוצאה', other: 'פתיחת השאלה' } }),
};

/**
 * MUT-1435 (epic MUT-1400): an issued document sent to a customer, as a link to its PDF. DRAFT Arabic and Hebrew: both wait
 * for the copy pass (docs/i18n/arabic-copy.md). The subject names the document and the business, never an amount. A
 * transactional mail to a customer: no opt-out line.
 */
const documentTitleOf = (lang: UserLocale, docType: IssuedDocType, documentNumber: string, rulesVersion?: string) => `${docTypeName(lang, docType, rulesVersion)} ${documentNumber}`;
const issuedDocument: Copy<'issued-document'> = {
  ar: ({ businessName, docType, documentNumber, link, validDays, rulesVersion }) => ({
    subject: `${documentTitleOf('ar', docType, documentNumber, rulesVersion)} · ${businessName}`,
    preheader: documentTitleOf('ar', docType, documentNumber, rulesVersion),
    headline: `${businessName} أرسل لك مستندًا`,
    intro: [[documentTitleOf('ar', docType, documentNumber, rulesVersion)], [`الرابط صالح لمدة ${validDays} يومًا.`]],
    action: { label: 'فتح المستند', href: link },
  }),
  en: ({ businessName, docType, documentNumber, link, validDays, rulesVersion }) => ({
    subject: `${documentTitleOf('en', docType, documentNumber, rulesVersion)} · ${businessName}`,
    preheader: documentTitleOf('en', docType, documentNumber, rulesVersion),
    headline: `${businessName} sent you a document`,
    intro: [[documentTitleOf('en', docType, documentNumber, rulesVersion)], [`The link works for ${validDays} days.`]],
    action: { label: 'Open the document', href: link },
  }),
  he: ({ businessName, docType, documentNumber, link, validDays, rulesVersion }) => ({
    subject: `${documentTitleOf('he', docType, documentNumber, rulesVersion)} · ${businessName}`,
    preheader: documentTitleOf('he', docType, documentNumber, rulesVersion),
    headline: `${businessName} שלח לך מסמך`,
    intro: [[documentTitleOf('he', docType, documentNumber, rulesVersion)], [`הקישור תקף ל־${validDays} ימים.`]],
    action: { label: 'פתיחת המסמך', href: link },
  }),
};

/**
 * MUT-1212 (ADR-433): the one notice before the me-west1 move: the day and the window, and where the data is kept
 * afterwards. A date and times, never a money date (the ADR-159 §5 exception, like account-closing's day).
 * DRAFT: Basel approves the wording (MUT-1212 AC7); until then MOVE_NOTICE_APPROVED is false and the operator command
 * (npm run move:notice) refuses to send.
 */
export const MOVE_NOTICE_APPROVED = false;
const moveNotice: Copy<'move-notice'> = {
  en: ({ day, from, to }) => ({
    subject: `MTB3A will be unavailable on ${mailDay(day, 'en')}, ${from}–${to}`,
    preheader: 'Jerusalem time. Your data moves to Tel Aviv.',
    headline: `Unavailable on ${mailDay(day, 'en')}`,
    intro: [[`MTB3A will be unavailable on ${mailDay(day, 'en')} from ${from} to ${to}, Jerusalem time.`], ['From then on, your data is kept in Tel Aviv.']],
  }),
  ar: ({ day, from, to }) => ({
    subject: `متابعة غير متاحة يوم ${mailDay(day, 'ar')} من ${from} حتى ${to}`,
    preheader: 'بتوقيت القدس. تنتقل بياناتك إلى تل أبيب.',
    headline: `غير متاحة يوم ${mailDay(day, 'ar')}`,
    intro: [[`لن تكون متابعة متاحة يوم ${mailDay(day, 'ar')} من الساعة ${from} حتى الساعة ${to} بتوقيت القدس.`], ['بعد ذلك تُحفظ بياناتك في تل أبيب.']],
  }),
  he: ({ day, from, to }) => ({
    subject: `MTB3A לא תהיה זמינה ב־${mailDay(day, 'he')} בין ${from} ל־${to}`,
    preheader: 'שעון ישראל. הנתונים שלכם עוברים לתל אביב.',
    headline: `לא זמינה ב־${mailDay(day, 'he')}`,
    intro: [[`MTB3A לא תהיה זמינה ב־${mailDay(day, 'he')} בין ${from} ל־${to}, שעון ישראל.`], ['מאותו רגע הנתונים שלכם נשמרים בתל אביב.']],
  }),
};

/**
 * MUT-1233 (epic MUT-1222): the monthly product news. The words are the operator's (approved per month in Operator › Product news);
 * the frame's own are here: the default headline, the opt-out and the advertiser's details. No advertisement label in the subject (ADR-602, MUT-2050): the sender is named and the Unsubscribe link is the same as the come-back offer's. No tracking, no button.
 */
const PRODUCT_NEWS_WORDS: Record<UserLocale, { title: string; optOut: { text: string; label: string; after: string } }> = {
  en: { title: 'What’s new in MTB3A', optOut: { text: "Don't want product news from MTB3A?", label: 'Unsubscribe.', after: 'Emails about your account still reach you.' } },
  ar: { title: 'جديد متابعة', optOut: { text: 'لا تريد أخبار المنتج من متابعة؟', label: 'ألغِ الاشتراك.', after: 'وتبقى الرسائل المتعلقة بحسابك تصلك.' } },
  he: { title: 'מה חדש ב-MTB3A', optOut: { text: 'להפסיק לקבל חדשות מוצר מ-MTB3A?', label: 'ביטול הרישום.', after: 'הודעות על החשבון ממשיכות להישלח.' } },
};
const NEWS_PREHEADER_MAX = 110;
function productNewsBody(vars: TemplateVars['product-news'], locale: UserLocale): CustomerMailBody {
  const words = PRODUCT_NEWS_WORDS[locale];
  const first = vars.paragraphs[0]?.map((part) => (typeof part === 'string' ? part : part.ltr)).join('') ?? '';
  return {
    subject: `${vars.subject} · ${monthName(vars.month, locale, true)}`,
    preheader: first.length > NEWS_PREHEADER_MAX ? `${first.slice(0, NEWS_PREHEADER_MAX - 1).trimEnd()}…` : first || vars.subject,
    headline: vars.headline ?? words.title,
    intro: vars.paragraphs.length > 0 ? vars.paragraphs : [[vars.subject]],
    optOut: { text: words.optOut.text, label: words.optOut.label, href: vars.offLink, after: words.optOut.after },
    sender: PROMO_SENDER[locale],
    promotionalLine: PROMOTIONAL_LINE[locale],
  };
}
/** The picture's words: the guide's title is what it shows. */
const GUIDE_STOP: Record<UserLocale, string> = { en: 'Stop the weekly guide', ar: 'إيقاف الدليل الأسبوعي', he: 'הפסקת המדריך השבועי' };
/**
 * MUT-2055 (layout M1, the guide card): the guide's picture, its own approved title and lead, one button (the guide's), and a footer of
 * the recipient, the sender's details (s.30A) and the way out, with no advertisement label (ADR-602 d1). Subjects and buttons: `guide-copy.json`.
 */
function weeklyGuideBody({ guideId, link, offLink }: TemplateVars['weekly-guide'], locale: UserLocale): CustomerMailBody {
  const text = guideTextOf(guideId, locale);
  const mail = guideMailOf(guideId, locale);
  if (!text || !mail) throw new Error(`guide ${guideId} is not written in ${locale}: the sender passes it over`);
  const rtl = locale !== 'en';
  return {
    subject: mail.subject,
    preheader: text.lead,
    headline: text.title,
    intro: [[text.lead]],
    picture: { file: `${mail.hero}${rtl ? '-rtl' : ''}-2x.png`, alt: text.title },
    action: { label: mail.button, href: link },
    optOut: { text: '', label: GUIDE_STOP[locale], href: offLink, after: '' },
    sender: PROMO_SENDER[locale],
    promotionalLine: PROMOTIONAL_LINE[locale],
    plainFooter: true,
  };
}
const productNews: Copy<'product-news'> = { en: (v) => productNewsBody(v, 'en'), ar: (v) => productNewsBody(v, 'ar'), he: (v) => productNewsBody(v, 'he') };

/**
 * MUT-1852: the one-time mail to every earlier account (a script, run after the release that turns the welcome on). Same look
 * as the welcome (MUT-469). Arabic and English are a draft until Basel approves them on the Review Desk; Hebrew a draft until
 * MUT-689. `earlier-setup` (never signed in): a fresh setup link. `earlier-welcome` (signed in): the welcome and ONE feature,
 * set here for the release (`EARLIER_FEATURE`: its guide's id, as in src/content/guides, and the guide's own title and lead).
 */
export const EARLIER_FEATURE = {
  guideId: 'scan-a-receipt',
  title: { en: 'Scan a receipt', ar: 'مسح إيصال', he: 'סריקת קבלה' },
  lead: {
    en: 'Photograph a receipt and MTB3A reads the supplier, total, currency and date.',
    ar: 'صوّر الإيصال فتقرأ «متابعة» المورّد والمجموع والعملة والتاريخ.',
    he: 'צלמו קבלה, ו-MTB3A תקרא את הספק, הסכום, המטבע והתאריך.',
  },
} as const;

/**
 * MUT-1852: the how-to in `earlier-welcome`, Basel 2026-12-12: the four steps of the guide `record-income-and-expenses` (src/content/guides),
 * word for word, each with its drawing (assets/illustrations/source/guide-record-N, rendered by scripts/mail-step-art.mjs). A test keeps it equal to the guide.
 */
/** Each drawing's alt text: one plain word for what it shows (the number is in the text beside it; alt text carries no digit). */
const STEP_ALT = {
  en: ['Capture', 'Amount', 'Category', 'Save'],
  ar: ['التسجيل', 'المبلغ', 'التصنيف', 'الحفظ'],
  he: ['רישום', 'סכום', 'קטגוריה', 'שמירה'],
} as const;

export const EARLIER_WALKTHROUGH = {
  title: { en: 'Record income and expenses', ar: 'تسجيل الدخل والمصاريف', he: 'רישום הכנסות והוצאות' },
  steps: [
    { en: 'Open Capture and choose Expense or Income.', ar: 'افتح شاشة التسجيل واختر «مصروف» أو «دخل».', he: 'פתחו את מסך הרישום ובחרו «הוצאה» או «הכנסה».' },
    { en: 'Type the amount on the keypad. Swipe to change the currency.', ar: 'اكتب المبلغ على لوحة الأرقام. اسحب لتغيير العملة.', he: 'הקלידו את הסכום על לוח המספרים. החליקו כדי לשנות את המטבע.' },
    { en: 'Pick a category for an expense, or Received or Owed for income. Owed needs a client.', ar: 'اختر فئة للمصروف، أو «مستلَم» أو «مستحق» للدخل. المستحق يحتاج إلى زبون.', he: 'בחרו קטגוריה להוצאה, או «התקבל» או «חובות פתוחים» להכנסה. חוב פתוח דורש לקוח.' },
    { en: 'Press Save.', ar: 'اضغط «حفظ».', he: 'לחצו «שמירה».' },
  ],
  note: { en: 'To add a date, note or receipt, use Anything to add? after saving.', ar: 'لإضافة تاريخ أو ملاحظة أو إيصال استخدم «تودّ إضافة شيء؟» بعد الحفظ.', he: 'כדי להוסיף תאריך, הערה או קבלה, השתמשו ב«להוסיף משהו?» אחרי השמירה.' },
} as const;

/** MUT-1852: the wording of `earlier-setup` and `earlier-welcome` (ar, en; he stays a draft until MUT-689), approved by Basel 2026-12-12, receipts block included. */
export const EARLIER_MAIL_APPROVED = true;

const EARLIER_WORDS = {
  en: {
    setupSubject: 'Continue setting up your MTB3A account',
    setupPreheader: 'Set a password to start.',
    setupHeadline: 'Your account is waiting',
    setupBody: 'Your account is ready. Set a password to start.',
    setupButton: 'Set your password',
    validity: (days: number) => `The link works once and expires in ${enDays(days)}.`,
    welcomeSubject: 'Welcome to MTB3A',
    welcomePreheader: `One thing to try: ${EARLIER_FEATURE.title.en.toLowerCase()}.`,
    welcomeHeadline: 'Welcome to MTB3A',
    welcomeBody: 'One thing worth trying:',
    guide: 'Open the guide',
    receiptsLine: 'Or email a receipt to',
    receiptsButton: 'Send a receipt now',
    guideOf: (title: string) => `Guide: ${title}`,
    receiptsGuide: 'Receipts by email',
    apps: 'Get the app on your phone',
    signoff: 'Reply to this email and a person will answer.',
    signed: 'The MTB3A team',
    optOut: { text: "Don't want product news from MTB3A?", label: 'Unsubscribe.', after: 'Emails about your account still reach you.' },
  },
  ar: {
    setupSubject: 'أكمل إعداد حسابك في متابعة',
    setupPreheader: 'عيّن كلمة المرور لتبدأ.',
    setupHeadline: 'حسابك بانتظارك',
    setupBody: 'حسابك جاهز. عيّن كلمة المرور لتبدأ.',
    setupButton: 'تعيين كلمة المرور',
    validity: (days: number) => `يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arDays(days)}.`,
    welcomeSubject: 'أهلًا بك في متابعة',
    welcomePreheader: `شيء واحد يستحق التجربة: ${EARLIER_FEATURE.title.ar}.`,
    welcomeHeadline: 'أهلًا بك في متابعة',
    welcomeBody: 'شيء واحد يستحق التجربة:',
    guide: 'فتح الدليل',
    receiptsLine: 'أو أرسل إيصالًا بالبريد إلى',
    receiptsButton: 'إرسال إيصال الآن',
    guideOf: (title: string) => `دليل: ${title}`,
    receiptsGuide: 'الإيصالات بالبريد',
    apps: 'تنزيل التطبيق على هاتفك',
    signoff: 'ردّ على هذه الرسالة وسيجيبك شخص من فريقنا.',
    signed: 'فريق متابعة',
    optOut: { text: 'لا تريد أخبار المنتج من متابعة؟', label: 'ألغِ الاشتراك.', after: 'وتبقى الرسائل المتعلقة بحسابك تصلك.' },
  },
  he: {
    setupSubject: 'השלמת הגדרת חשבון MTB3A',
    setupPreheader: 'הגדירו סיסמה כדי להתחיל.',
    setupHeadline: 'החשבון שלכם מחכה',
    setupBody: 'החשבון שלכם מוכן. הגדירו סיסמה כדי להתחיל.',
    setupButton: 'הגדרת סיסמה',
    validity: (days: number) => `הקישור תקף לשימוש חד-פעמי ותוקפו יפוג בעוד ${heDays(days)}.`,
    welcomeSubject: 'ברוכים הבאים ל-MTB3A',
    welcomePreheader: `דבר אחד שכדאי לנסות: ${EARLIER_FEATURE.title.he}.`,
    welcomeHeadline: 'ברוכים הבאים ל-MTB3A',
    welcomeBody: 'דבר אחד שכדאי לנסות:',
    guide: 'פתיחת המדריך',
    receiptsLine: 'או שלחו קבלה בדוא״ל אל',
    receiptsButton: 'שלחו קבלה עכשיו',
    guideOf: (title: string) => `מדריך: ${title}`,
    receiptsGuide: 'קבלות בדוא״ל',
    apps: 'האפליקציה בטלפון',
    signoff: 'השיבו להודעה זו, ואדם מהצוות יענה לכם.',
    signed: 'צוות MTB3A',
    optOut: { text: 'להפסיק לקבל חדשות מוצר מ-MTB3A?', label: 'ביטול הרישום.', after: 'הודעות על החשבון ממשיכות להישלח.' },
  },
} satisfies Record<UserLocale, Record<string, unknown>>;

function earlierSetupBody(locale: UserLocale, vars: TemplateVars['earlier-setup']): CustomerMailBody {
  const w = EARLIER_WORDS[locale];
  return {
    subject: w.setupSubject,
    preheader: w.setupPreheader,
    headline: w.setupHeadline,
    intro: [[w.setupBody], [w.validity(vars.validDays)]],
    action: { label: w.setupButton, href: vars.link },
    outro: [[IGNORE[locale]]],
    signoff: { text: w.signoff, signed: w.signed },
  };
}

function earlierWelcomeBody(locale: UserLocale, vars: TemplateVars['earlier-welcome']): CustomerMailBody {
  const w = EARLIER_WORDS[locale];
  const stores = [
    ...(vars.stores.ios ? [{ store: 'app-store' as const, href: vars.stores.ios }] : []),
    ...(vars.stores.android ? [{ store: 'google-play' as const, href: vars.stores.android }] : []),
  ];
  return {
    // Basel, 2026-12-12: no «פרסומת» in the subject. The sender block and the way out stay.
    subject: w.welcomeSubject,
    preheader: w.welcomePreheader,
    headline: w.welcomeHeadline,
    walkthrough: {
      title: EARLIER_WALKTHROUGH.title[locale],
      steps: EARLIER_WALKTHROUGH.steps.map((step, i) => ({ text: step[locale], file: `step-record-${i + 1}${locale === 'en' ? '' : '-rtl'}-2x.png`, alt: STEP_ALT[locale][i]! })),
      note: EARLIER_WALKTHROUGH.note[locale],
    },
    intro: [[w.welcomeBody], [EARLIER_FEATURE.title[locale]], [EARLIER_FEATURE.lead[locale]], ...(vars.receipts ? [[w.receiptsLine, ' ', { mailto: vars.receipts.address }] as Inline[]] : [])],
    // The person who can email receipts gets a button that opens a new mail to their address (a mail client runs no script, so no copy button); the guides follow as links.
    ...(vars.receipts
      ? {
          action: { label: w.receiptsButton, href: `mailto:${vars.receipts.address}` },
          secondary: [
            { label: w.guideOf(EARLIER_FEATURE.title[locale]), href: vars.featureLink },
            { label: w.guideOf(w.receiptsGuide), href: vars.receipts.guideLink },
          ],
        }
      : { action: { label: w.guide, href: vars.featureLink } }),
    ...(stores.length > 0 ? { apps: { line: w.apps, stores } } : {}),
    signoff: { text: w.signoff, signed: w.signed },
    optOut: { text: w.optOut.text, label: w.optOut.label, href: vars.offLink, after: w.optOut.after },
    sender: PROMO_SENDER[locale],
    promotionalLine: PROMOTIONAL_LINE[locale],
  };
}

const earlierSetup: Copy<'earlier-setup'> = { en: (v) => earlierSetupBody('en', v), ar: (v) => earlierSetupBody('ar', v), he: (v) => earlierSetupBody('he', v) };
const earlierWelcome: Copy<'earlier-welcome'> = { en: (v) => earlierWelcomeBody('en', v), ar: (v) => earlierWelcomeBody('ar', v), he: (v) => earlierWelcomeBody('he', v) };

export const COPY: { [T in MailTemplateId]: Copy<T> } = {
  'finish-signup': finishSignup,
  'account-exists': accountExists,
  'reset-password': resetPassword,
  'finish-setup': finishSetup,
  'password-changed': passwordChanged,
  'account-under-review': accountUnderReview,
  'account-ready': accountReady,
  welcome,
  'earlier-setup': earlierSetup,
  'earlier-welcome': earlierWelcome,
  'account-declined': accountDeclined,
  'review-digest': reviewDigest,
  'trial-ending-soon': trialEndingSoon,
  'trial-ended': trialEnded,
  'trial-locking-soon': trialLockingSoon,
  'account-closing': accountClosing,
  'passkey-added': passkeyAdded,
  'offer-renewing-soon': offerRenewingSoon,
  'coowner-coverage-ending': coownerCoverageEnding,
  'card-failed': cardFailed,
  'card-failed-reminder': cardFailedReminder,
  'comeback-offer': comebackOffer,
  'accountant-invite': accountantInvite,
  'accountant-request': accountantRequest,
  'firm-invite': firmInvite,
  'owner-invite': ownerInvite,
  'owner-invite-accepted': ownerInviteAccepted,
  'owner-handover': ownerHandover,
  'owner-handed-over': ownerHandedOver,
  'sign-in-code': signInCode,
  'two-factor-code': twoFactorCode,
  'two-factor-changed': twoFactorChanged,
  'security-alert': securityAlert,
  'monthly-summary': monthlySummary,
  'tax-authority-reconnect': taxAuthorityReconnect,
  'form101-decision': form101Decision,
  'plan-change-scheduled': planChangeScheduled,
  'customer-setup': customerSetup,
  'customer-setup-cancelled': customerSetupCancelled,
  'accountant-unclaimed-digest': accountantUnclaimedDigest,
  'vat-period-client': vatPeriodClient,
  'period-ready': periodReady,
  'receipts-requested': receiptsRequested,
  'accountant-accepted': accountantAccepted,
  'quote-accepted': quoteAccepted,
  'quote-changes-asked': quoteChangesAsked,
  'vat-period-accountant-digest': vatPeriodAccountantDigest,
  'receipt-sender-verify': receiptSenderVerify,
  'daily-checkin': dailyCheckin,
  'receipt-email-cap-reached': receiptEmailCapReached,
  'invoice-copies-held': invoiceCopiesHeld,
  'receipt-email-no-plan': receiptEmailNoPlan,
  'upgrade-confirmed': upgradeConfirmed,
  'receipt-email-gmail-confirm': receiptEmailGmailConfirm,
  'accountant-message': accountantMessage,
  'client-message': clientMessage,
  'document-inquiry': documentInquiry,
  'issued-document': issuedDocument,
  // MUT-1104: one body builder for the six stages (pilot-end-copy.ts).
  'pilot-end-d30': { en: (v) => pilotEndBody('d30', v, 'en'), ar: (v) => pilotEndBody('d30', v, 'ar'), he: (v) => pilotEndBody('d30', v, 'he') },
  'pilot-end-d14': { en: (v) => pilotEndBody('d14', v, 'en'), ar: (v) => pilotEndBody('d14', v, 'ar'), he: (v) => pilotEndBody('d14', v, 'he') },
  'pilot-end-d7': { en: (v) => pilotEndBody('d7', v, 'en'), ar: (v) => pilotEndBody('d7', v, 'ar'), he: (v) => pilotEndBody('d7', v, 'he') },
  'pilot-end-d1': { en: (v) => pilotEndBody('d1', v, 'en'), ar: (v) => pilotEndBody('d1', v, 'ar'), he: (v) => pilotEndBody('d1', v, 'he') },
  'pilot-end-end': { en: (v) => pilotEndBody('end', v, 'en'), ar: (v) => pilotEndBody('end', v, 'ar'), he: (v) => pilotEndBody('end', v, 'he') },
  'pilot-end-grace-over': { en: (v) => pilotEndBody('grace-over', v, 'en'), ar: (v) => pilotEndBody('grace-over', v, 'ar'), he: (v) => pilotEndBody('grace-over', v, 'he') },
  // MUT-1355: the accountant's after-pilot trial ends (accountant-trial-copy.ts).
  'accountant-trial-ending': { en: (v) => accountantTrialBody('ending', v, 'en'), ar: (v) => accountantTrialBody('ending', v, 'ar'), he: (v) => accountantTrialBody('ending', v, 'he') },
  'accountant-trial-ended': { en: (v) => accountantTrialBody('ended', v, 'en'), ar: (v) => accountantTrialBody('ended', v, 'ar'), he: (v) => accountantTrialBody('ended', v, 'he') },
  // MUT-1356 (ADR-528): a card trial's reminders and the mail after its first charge (card-trial-copy.ts).
  'card-trial-7-days': { en: (v) => cardTrialReminderBody('7-days', v, 'en'), ar: (v) => cardTrialReminderBody('7-days', v, 'ar'), he: (v) => cardTrialReminderBody('7-days', v, 'he') },
  'card-trial-3-days': { en: (v) => cardTrialReminderBody('3-days', v, 'en'), ar: (v) => cardTrialReminderBody('3-days', v, 'ar'), he: (v) => cardTrialReminderBody('3-days', v, 'he') },
  'card-trial-last-day': { en: (v) => cardTrialReminderBody('last-day', v, 'en'), ar: (v) => cardTrialReminderBody('last-day', v, 'ar'), he: (v) => cardTrialReminderBody('last-day', v, 'he') },
  'card-trial-charged': { en: (v) => cardTrialChargedBody(v, 'en'), ar: (v) => cardTrialChargedBody(v, 'ar'), he: (v) => cardTrialChargedBody(v, 'he') },
  'move-notice': moveNotice,
  // MUT-1374 (ADR-476): the support desk's mail (support-copy.ts).
  'support-received': { en: (v) => supportReceivedBody(v, 'en'), ar: (v) => supportReceivedBody(v, 'ar'), he: (v) => supportReceivedBody(v, 'he') },
  'support-reply': { en: (v) => supportReplyBody(v, 'en'), ar: (v) => supportReplyBody(v, 'ar'), he: (v) => supportReplyBody(v, 'he') },
  'support-alert-p1': { en: (v) => supportAlertBody('p1', v, 'en'), ar: (v) => supportAlertBody('p1', v, 'ar'), he: (v) => supportAlertBody('p1', v, 'he') },
  'support-nudge': { en: (v) => supportAlertBody(v.stage, v, 'en'), ar: (v) => supportAlertBody(v.stage, v, 'ar'), he: (v) => supportAlertBody(v.stage, v, 'he') },
  'support-digest': { en: (v) => supportDigestBody(v, 'en'), ar: (v) => supportDigestBody(v, 'ar'), he: (v) => supportDigestBody(v, 'he') },
  'support-weekly': { en: (v) => supportWeeklyBody(v, 'en'), ar: (v) => supportWeeklyBody(v, 'ar'), he: (v) => supportWeeklyBody(v, 'he') },
  // MUT-1245 (ADR-500): call alerts to operators.
  'support-call-booked': { en: (v) => supportCallBody('booked', v, 'en'), ar: (v) => supportCallBody('booked', v, 'ar'), he: (v) => supportCallBody('booked', v, 'he') },
  'support-call-reminder': { en: (v) => supportCallBody('reminder', v, 'en'), ar: (v) => supportCallBody('reminder', v, 'ar'), he: (v) => supportCallBody('reminder', v, 'he') },
  // MUT-2259: the reviewer's daily mail (review-copy.ts).
  'review-open': { en: (v) => reviewOpenBody(v, 'en'), ar: (v) => reviewOpenBody(v, 'ar'), he: (v) => reviewOpenBody(v, 'he') },
  'product-news': productNews,
  'weekly-guide': { en: (v) => weeklyGuideBody(v, 'en'), ar: (v) => weeklyGuideBody(v, 'ar'), he: (v) => weeklyGuideBody(v, 'he') },
  'tax-identity-changed': taxIdentityChanged,
  'tax-details-reminder': taxDetailsReminder,
  'office-write-notice': officeWriteNotice,
};
