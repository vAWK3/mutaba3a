import type { UserLocale } from '../../repositories/ports.js';
import { mailLocale, type MailLocale } from './mail-locale.js';
import { formatMinor } from '../../billing/money.js';
import { ARABIC_LOCALE } from '../../dates.js';
import type { CalendarDay, MailMoney, MailOffer, MailSummaryProfile, MailTemplateId, TemplateVars } from '../ports.js';
import type { CustomerMailBody, Inline, MailBody } from './layout.js';
import type { CustomerTemplateId } from './look.js';

/**
 * MUT-359: every mail's words, English and Arabic side by side (brief §8.4). Server-generated strings, so a record
 * per language is enough (precedent: PERSONAL_PROFILE_NAME); there is no i18n library on the server. Arabic is the
 * default wherever a caller has no language (ADR-077). No amount, currency or date ever appears (ADR-159 §5), except
 * the deletion day of `account-closing` (MUT-333, ADR-188), never a money date, and the launch offer's percent and
 * last day in the trial mails and the renewal price and day of `offer-renewing-soon` (MUT-525, ADR-237).
 *
 * MUT-468 (plan §4): each customer mail also has a headline and an inbox preview line, in the approved mail kit's
 * shape, with the kit's sample facts corrected. Subjects are unchanged.
 */
type Copy<T extends MailTemplateId> = Record<MailLocale, (vars: TemplateVars[T]) => T extends CustomerTemplateId ? CustomerMailBody : MailBody>;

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

const IGNORE: Record<MailLocale, string> = {
  en: "Didn't ask for this? Ignore this email.",
  ar: 'لم تطلب ذلك؟ تجاهل هذه الرسالة.',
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
    intro: [['طلب أحدهم إنشاء حساب في متابعة بعنوان البريد هذا، لكن لديك حساب بالفعل. إن كنت أنت، سجّل الدخول، أو عيّن كلمة مرور جديدة إذا نسيتها.']],
    action: { label: 'تسجيل الدخول', href: signInLink },
    secondary: { label: 'نسيت كلمة المرور؟', href: recoverLink },
    outro: [['إذا لم تكن أنت، يمكنك تجاهل هذه الرسالة. لم يتغير شيء.']],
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
};

const finishSetup: Copy<'finish-setup'> = {
  en: ({ link, validHours }) => ({
    subject: 'Finish setting up your MTB3A account',
    preheader: 'Set a password to start.',
    headline: 'Your account is almost ready',
    intro: [
      ['Your MTB3A account is waiting for you to set a password.'],
      [`The link works once and expires in ${enHours(validHours)}.`],
    ],
    action: { label: 'Set your password', href: link },
    outro: [[IGNORE.en]],
  }),
  ar: ({ link, validHours }) => ({
    subject: 'أكمل إعداد حسابك في متابعة',
    preheader: 'عيّن كلمة المرور لتبدأ.',
    headline: 'حسابك شبه جاهز',
    intro: [
      ['حسابك في متابعة بانتظار أن تعيّن كلمة المرور.'],
      [`يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arHours(validHours)}.`],
    ],
    action: { label: 'تعيين كلمة المرور', href: link },
    outro: [[IGNORE.ar]],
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
    subject: first ? 'تم تعيين كلمة مرور حسابك في متابعة' : 'تم تغيير كلمة مرور حسابك في متابعة',
    preheader: 'إن كنت أنت، فلا حاجة لأي إجراء.',
    headline: first ? 'تم تعيين كلمة المرور' : 'تم تغيير كلمة المرور',
    intro: [
      [first ? 'تم للتو تعيين كلمة مرور حسابك في متابعة. يمكنك تسجيل الدخول بها الآن.' : 'تم للتو تغيير كلمة مرور حسابك في متابعة، وتم تسجيل خروج أجهزتك الأخرى.'],
      ['إذا كنت أنت من قام بذلك، فلا حاجة لأي إجراء آخر.'],
    ],
    action: { label: 'تسجيل الدخول', href: signInLink },
    outro: [['إذا لم تكن أنت، عيّن كلمة مرور جديدة من صفحة تسجيل الدخول فورًا، ثم ردّ على هذه الرسالة لنساعدك.']],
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
      ['إذا كنت ترى أن هذا خطأ، راسلنا على ', { mailto: supportAddress }, '.'],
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
};

/**
 * MUT-419: the trial reminders (ADR-160 D3: 14 days free, read-only to day 30, then locked). Only to people whose
 * standing the trial alone decides, so "your account" is exactly what the gate does. The portal's words: "free trial",
 * "read-only", "Subscribe", "Download my records" (hosted.billing.gate.*). No amount, price or date (ADR-159 §5); the
 * count of days is a count, always "within" so it never promises more time than there is (D2).
 */
const NOTHING_DELETED: Record<MailLocale, string> = {
  en: 'Nothing is deleted.',
  ar: 'لا يُحذف أي شيء.',
};

/**
 * MUT-525 (DD12d): while the launch offer runs, it is the last intro line, right above the action, and the action asks
 * for it (still to Subscribe). Subject and preview line never change. With no offer the mail is exactly as before.
 */
function withOffer<B extends { intro: Inline[][]; action?: { label: string; href: string } }>(body: B, offer: MailOffer | null | undefined, locale: MailLocale): B {
  if (!offer || !body.action) return body;
  const day = mailDay(offer.endsOn, locale);
  const line =
    locale === 'ar'
      ? `عرض الإطلاق: خصم ${offer.percentOff}% على سنتك الأولى في الاشتراك السنوي، حتى ${day}.`
      : `Launch offer: ${offer.percentOff}% off your first year on a yearly plan, until ${day}.`;
  const label = locale === 'ar' ? `احصل على خصم ${offer.percentOff}%` : `Get ${offer.percentOff}% off a year`;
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
        [starterAfter ? 'بعدها تنتقل إلى خطة البداية المجانية.' : 'بعدها يصبح حسابك للقراءة فقط إلى أن تشترك.'],
        ['أضف بطاقة الآن كي لا يتوقف شيء.'],
      ],
      action: { label: 'أضف بطاقة', href: subscribeLink },
    }, offer, 'ar'),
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
      preheader: 'أنت الآن على خطة البداية المجانية.',
      headline: 'أنت على خطة البداية المجانية',
      intro: [
        ['انتهت تجربتك المجانية، وأصبح حسابك على خطة البداية المجانية.'],
        ['اشترك لتستعيد خطتك الكاملة.'],
      ],
      action: { label: 'اشترك', href: subscribeLink },
      outro: [[NOTHING_DELETED.ar]],
    } : {
      subject: 'حسابك في متابعة للقراءة فقط',
      preheader: 'ما زال بإمكانك رؤية كل شيء وتنزيله.',
      headline: 'حسابك للقراءة فقط',
      intro: [
        ['انتهت تجربتك المجانية، لذلك أصبح حسابك في متابعة للقراءة فقط.'],
        ['اشترك لتواصل إضافة سجلاتك.'],
      ],
      action: { label: 'اشترك', href: subscribeLink },
      secondary: { label: 'نزّل سجلاتي', href: exportLink },
      outro: [[NOTHING_DELETED.ar]],
    }, offer, 'ar'),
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
      action: { label: 'اشترك', href: subscribeLink },
      secondary: { label: 'نزّل سجلاتي', href: exportLink },
      outro: [[NOTHING_DELETED.ar]],
    }, offer, 'ar'),
};

/**
 * MUT-333: the deletion day in the mail's language, as the portal writes dates (format/dates.ts getLocale): a long
 * calendar date, read in UTC so no zone moves it to another day.
 */
export function mailDay(day: CalendarDay, userLocale: UserLocale): string {
  const locale = mailLocale(userLocale);
  return new Intl.DateTimeFormat(locale === 'ar' ? ARABIC_LOCALE : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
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
    action: { label: 'سجّل الدخول للإبقاء على حسابي', href: signInLink },
    outro: [['إذا لم تكن أنت من أغلقه، سجّل الدخول وأبقِ على حسابك ثم غيّر كلمة المرور.']],
  }),
};

/**
 * MUT-559 (ADR-245): an owner invites their accountant to read one profile. Who invited, which profile, that it is
 * read-only, and the last day the link works (ADR-245 override log: a calendar day, never a money date).
 */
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
};

const TWO_FACTOR_EN = {
  enabled: { subject: 'Two-step sign-in is on for your MTB3A account', headline: 'Two-step sign-in is on', body: 'Two-step sign-in was just turned on for your MTB3A account, and your other devices were signed out.' },
  switched: { subject: 'Your MTB3A two-step sign-in method changed', headline: 'Your two-step method changed', body: 'The second step for your MTB3A account was just changed, and your other devices were signed out.' },
  disabled: { subject: 'Two-step sign-in is off for your MTB3A account', headline: 'Two-step sign-in is off', body: 'Two-step sign-in was just turned off for your MTB3A account.' },
  recovery_codes: { subject: 'New MTB3A recovery codes were made', headline: 'New recovery codes', body: 'New recovery codes were just made for your MTB3A account. The old ones no longer work.' },
  reset: { subject: 'Two-step sign-in was reset on your MTB3A account', headline: 'Two-step sign-in was reset', body: 'At your request, our support team turned off two-step sign-in for your MTB3A account and signed out every device.' },
} as const;
const TWO_FACTOR_AR = {
  enabled: { subject: 'تم تفعيل التحقق بخطوتين لحسابك في متابعة', headline: 'التحقق بخطوتين مفعّل', body: 'تم للتو تفعيل التحقق بخطوتين لحسابك في متابعة، وتم تسجيل خروج أجهزتك الأخرى.' },
  switched: { subject: 'تغيّرت طريقة التحقق بخطوتين في متابعة', headline: 'تغيّرت طريقة الخطوة الثانية', body: 'تم للتو تغيير الخطوة الثانية لحسابك في متابعة، وتم تسجيل خروج أجهزتك الأخرى.' },
  disabled: { subject: 'تم إيقاف التحقق بخطوتين لحسابك في متابعة', headline: 'التحقق بخطوتين متوقف', body: 'تم للتو إيقاف التحقق بخطوتين لحسابك في متابعة.' },
  recovery_codes: { subject: 'أُنشئت رموز استرداد جديدة في متابعة', headline: 'رموز استرداد جديدة', body: 'أُنشئت للتو رموز استرداد جديدة لحسابك في متابعة. الرموز القديمة لم تعد تعمل.' },
  reset: { subject: 'أُعيد ضبط التحقق بخطوتين لحسابك في متابعة', headline: 'أُعيد ضبط التحقق بخطوتين', body: 'بناءً على طلبك، أوقف فريق الدعم التحقق بخطوتين لحسابك في متابعة وسجّل خروج كل الأجهزة.' },
} as const;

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
    preheader: 'إن كنت أنت، فلا حاجة لأي إجراء.',
    headline: TWO_FACTOR_AR[change].headline,
    intro: [[TWO_FACTOR_AR[change].body], [`الطريقة: ${method === 'totp' ? 'تطبيق المصادقة' : 'رمز بالبريد الإلكتروني'}.`]],
    action: { label: 'تسجيل الدخول', href: signInLink },
    outro: [['إذا لم تكن أنت، عيّن كلمة مرور جديدة من صفحة تسجيل الدخول فورًا، ثم ردّ على هذه الرسالة لنساعدك.']],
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
};

/**
 * MUT-525 (DD8, ADR-237): a launch-offer year ends; the plan renews at the subscription's own price. Built like
 * `account-closing`: the day in the headline, a details panel, one action, and how to cancel before it renews.
 */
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
        { label: 'الخطة', value: `${planName}، سنويًا` },
        { label: 'يتجدد في', value: day },
        { label: 'السعر الجديد', value: `${list} سنويًا، وتُضاف ضريبة القيمة المضافة حيث تنطبق` },
      ],
      action: { label: 'إدارة الدفع', href: manageLink },
      outro: [[`لا تريد التجديد؟ ألغِ في أي وقت قبل ${day} من «إدارة الدفع»، وتبقى سنتك المدفوعة كاملة.`]],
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
          ['رفض البنك دفعة خطة المحاسب في متابعة.'],
          ['تبقى كل دفاتر عملائك مفتوحة بينما نحاول مجددًا خلال الأيام القادمة.'],
        ]
      : [
          ['رفض البنك دفعة اشتراكك في متابعة.'],
          ['يبقى حسابك مفتوحًا بينما نحاول مجددًا خلال الأيام القادمة.'],
        ],
    action: { label: 'حدّث البطاقة', href: updateLink },
    outro: [['حدّثتها بالفعل؟ لا حاجة لأي إجراء آخر.']],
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
          ? `إن لم تُحدَّث، تنتهي خطة المحاسب خلال ${arDays(daysLeft)} على الأكثر. تبقى أقدم ${accountantFreeClients} دفاتر عملاء مفتوحة، وتُقفل البقية حتى تشترك مجددًا. لا تتأثر سجلاتك أنت.`
          : starterAfter
          ? `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر وتنتقل إلى خطة البداية المجانية. تبقى سجلاتك.`
          : readOnlyAfter
          ? `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر ويصبح حسابك للقراءة فقط. تبقى سجلاتك، ويمكنك تنزيلها في أي وقت.`
          : `إن لم تُحدَّث، ينتهي اشتراكك خلال ${arDays(daysLeft)} على الأكثر. تبقى سجلاتك، ويمكنك تنزيلها في أي وقت.`,
      ],
    ],
    action: { label: 'حدّث البطاقة', href: updateLink },
    outro: [['ردّ على هذه الرسالة إن احتجت إلى مساعدة.']],
  }),
};

/**
 * MUT-534 (plan §6, copy approved by Basel 2026-11-02; ADR-243 overrides ADR-159 §5 for this mail): 30 and 90 days
 * after a paid plan ended. The records are still there; the first month back costs the list price less the come-back
 * coupon's amount. Only the subject differs between the two stages.
 */
/** Communications Law s.30A: an advertisement's subject opens with this word (Hebrew, whatever the mail's language). */
export const ADVERTISEMENT_LABEL = 'פרסומת';
const comebackOffer: Copy<'comeback-offer'> = {
  en: ({ stage, firstMonth, listMonth, firstYear, listYear, currency, subscribeLink, offLink, plan }) => {
    const money = (amount: number) => formatMinor(amount, currency);
    const [first, month] = [money(firstMonth), money(listMonth)] as const;
    // MUT-703: the plans' come-back names the plan; a first year only where the offer has one (§13 Q4: monthly only).
    const named = plan && plan !== 'freelancer' ? PLAN_NAMES_EN[plan] : null;
    const yearLine = firstYear !== null && listYear !== null ? ` Prefer a year? Your first year is ${money(firstYear)}, then ${money(listYear)}.` : '';
    return {
      subject: `${ADVERTISEMENT_LABEL}: ${stage === 'day-30' ? 'Your MTB3A records are still here' : `Come back to MTB3A for ${first} your first month`}`,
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
      sender: 'Sent by Narabnd Studio Ltd, Az-Zahra St. 18, Jerusalem, Israel. Contact: info@mtb3a.com.',
    };
  },
  ar: ({ stage, firstMonth, listMonth, firstYear, listYear, currency, subscribeLink, offLink, plan }) => {
    // Isolated so each amount reads left to right inside Arabic (ADR-101).
    const money = (amount: number) => `\u2068${formatMinor(amount, currency)}\u2069`;
    const [first, month] = [money(firstMonth), money(listMonth)] as const;
    const named = plan && plan !== 'freelancer' ? PLAN_NAMES_AR[plan] : null;
    const yearLine = firstYear !== null && listYear !== null ? ` تفضّل الاشتراك السنوي؟ سنتك الأولى بـ ${money(firstYear)}، ثم ${money(listYear)}.` : '';
    return {
      subject: `${ADVERTISEMENT_LABEL}: ${stage === 'day-30' ? 'سجلاتك في متابعة ما زالت هنا' : `عُد إلى متابعة بـ ${first} لشهرك الأول`}`,
      preheader: `شهرك الأول عند العودة بـ ${first}، ثم ${month} شهريًا.`,
      headline: 'سجلاتك ما زالت هنا',
      intro: [
        ['كل ما حفظته في متابعة ما زال في حسابك، ويمكنك قراءته وتنزيله في أي وقت.'],
        [`عُد${named ? ` إلى «${named}»` : ''} بـ ${first} لشهرك الأول، ثم ${month} شهريًا.${yearLine}`],
      ],
      details: [
        ...(named ? [{ label: 'الخطة', value: `«${named}»` }] : []),
        { label: 'الشهر الأول عند العودة', value: first },
        { label: 'بعد ذلك', value: `${month} شهريًا، وتُضاف ضريبة القيمة المضافة حيث تنطبق` },
      ],
      action: { label: 'عُد إلى متابعة', href: subscribeLink },
      outro: [['هذا العرض مرة واحدة فقط.']],
      optOut: { text: 'لا تريد عروضًا من متابعة؟', label: 'ألغِ الاشتراك.', href: offLink, after: 'وتبقى الرسائل المتعلقة بحسابك تصلك.' },
      sender: 'أرسلتها Narabnd Studio Ltd (نارابند ستوديو م.ض.)، شارع الزهراء 18، القدس، إسرائيل. للتواصل: info@mtb3a.com.',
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
function monthName(month: { year: number; month: number }, locale: MailLocale, withYear: boolean): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? ARABIC_LOCALE : 'en-US', { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(Date.UTC(month.year, month.month - 1, 1)));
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
        { label: `Came in during ${name}`, value: p.cameIn.length > 0 ? amounts(p.cameIn) : 'Nothing recorded' },
        // MUT-660: invoicing profiles only.
        ...(p.invoiceSplit
          ? [
              { label: 'Invoice income', value: p.invoiceSplit.invoiceIncome.length > 0 ? amounts(p.invoiceSplit.invoiceIncome) : 'None' },
              { label: 'Not for invoice', value: p.invoiceSplit.notForInvoice.length > 0 ? amounts(p.invoiceSplit.notForInvoice) : 'None' },
            ]
          : []),
        { label: 'Still owed', value: p.owed.length > 0 ? amounts(p.owed) : 'Nothing owed' },
        { label: 'Overdue', value: p.overdue.length > 0 ? `${amounts(p.overdue)} (${enEntries(p.overdueCount)})` : 'Nothing overdue' },
      ],
      link: { label: `Open ${p.name}`, href: p.link },
    });
    return {
      subject: `Your ${name} in MTB3A`,
      preheader: "What came in, what's still owed, and what's overdue.",
      headline: `${monthName(month, 'en', true)} at a glance`,
      intro: [["Here's last month in your books."]],
      sections: profiles.map(panel),
      ...(yearly ? { secondary: { label: `Switch to yearly and save ${summaryMoney({ currency: yearly.currency, amount: (yearly.savings / 100).toFixed(2) })} a year`, href: yearly.link } } : {}),
      outro: [[`Still owed and overdue as of ${mailDay(asOf, 'en')}.`]],
      optOut: { text: "Don't want this monthly email?", label: 'Turn it off.', href: offLink, after: 'You can turn it back on in You › Account.' },
    };
  },
  ar: ({ month, asOf, profiles, yearly, offLink }) => {
    // Isolated so each amount and each profile's name reads in its own direction inside Arabic (ADR-101).
    const amounts = (rows: MailMoney[]) => rows.map((m) => isolate(summaryMoney(m))).join(' · ');
    const name = monthName(month, 'ar', false);
    const panel = (p: MailSummaryProfile) => ({
      title: p.name,
      rows: [
        { label: `المستلَم في ${name}`, value: p.cameIn.length > 0 ? amounts(p.cameIn) : 'لا شيء مسجّل' },
        ...(p.invoiceSplit
          ? [
              { label: 'دخل مفوتر', value: p.invoiceSplit.invoiceIncome.length > 0 ? amounts(p.invoiceSplit.invoiceIncome) : 'لا شيء' },
              { label: 'خارج الفوترة', value: p.invoiceSplit.notForInvoice.length > 0 ? amounts(p.invoiceSplit.notForInvoice) : 'لا شيء' },
            ]
          : []),
        { label: 'المستحق', value: p.owed.length > 0 ? amounts(p.owed) : 'لا شيء مستحق' },
        { label: 'المتأخر', value: p.overdue.length > 0 ? `${amounts(p.overdue)} (${arEntries(p.overdueCount)})` : 'لا شيء متأخر' },
      ],
      link: { label: `افتح ${isolate(p.name)}`, href: p.link },
    });
    return {
      subject: `${name} في متابعة`,
      preheader: 'ما وصلك، وما زال مستحقًا لك، وما تأخّر.',
      headline: `${monthName(month, 'ar', true)} باختصار`,
      intro: [['هذا ما جرى في دفاترك الشهر الماضي.']],
      sections: profiles.map(panel),
      ...(yearly ? { secondary: { label: `انتقل إلى الاشتراك السنوي ووفّر ${isolate(summaryMoney({ currency: yearly.currency, amount: (yearly.savings / 100).toFixed(2) }))} في السنة`, href: yearly.link } } : {}),
      outro: [[`المستحق والمتأخر كما في ${mailDay(asOf, 'ar')}.`]],
      optOut: { text: 'لا تريد هذه الرسالة الشهرية؟', label: 'أوقفها.', href: offLink, after: 'ويمكنك إعادتها من أنت › الحساب.' },
    };
  },
};

/**
 * MUT-571 AC3: the Tax Authority asks the business owner to approve the connection again every 90 days. Ten days
 * before it ends, then once it has ended. Formal Arabic (MSA). The day count only: no date (ADR-159 §5).
 */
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
};

const PLAN_NAMES_EN = { starter: 'Starter', solo: 'Solo', business: 'Business', firm: 'Firm' } as const;
const PLAN_NAMES_AR = { starter: 'البداية', solo: 'مستقل', business: 'تجاري', firm: 'مؤسسة' } as const;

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
      subject: `تتغيّر خطتك في متابعة إلى «${PLAN_NAMES_AR[plan]}» يوم ${day}`,
      preheader: `«${PLAN_NAMES_AR[plan]}» ابتداءً من ${day}.`,
      headline: `«${PLAN_NAMES_AR[plan]}» ابتداءً من ${day}`,
      intro: [[`تتغيّر خطتك إلى «${PLAN_NAMES_AR[plan]}» يوم ${day}.`]],
      action: { label: 'إدارة الاشتراك', href: manageLink },
    };
  },
};

/**
 * MUT-765 (ADR-294): an accountant set the account up. Names him and the business (who and why, the claim page's
 * context line); the code he says in person is never in the mail. MUT-767: `reminder` words it as a reminder.
 */
const customerSetup: Copy<'customer-setup'> = {
  en: ({ accountantName, businessName, link, validDays, reminder }) => ({
    subject: reminder ? `Reminder: finish setting up “${businessName}” on MTB3A` : `${accountantName} set up “${businessName}” for you on MTB3A`,
    preheader: 'Set a password with the code your accountant gave you.',
    headline: reminder ? 'Your account is still waiting' : 'Your account is ready to claim',
    intro: [
      [`${accountantName} set up “${businessName}” for you on MTB3A.`],
      ['Open the link, type the code your accountant gave you, and set a password.'],
      [`The link works once and expires in ${enDays(validDays)}.`],
    ],
    action: { label: 'Set up my account', href: link },
    outro: [['Not expecting this? Ignore this email.']],
  }),
  ar: ({ accountantName, businessName, link, validDays, reminder }) => ({
    subject: reminder ? `تذكير: أكمل إعداد «${businessName}» في متابعة` : `${accountantName} أعدّ لك «${businessName}» في متابعة`,
    preheader: 'عيّن كلمة المرور بالرمز الذي أعطاك إياه محاسبك.',
    headline: reminder ? 'حسابك ما زال بانتظارك' : 'حسابك جاهز لتستلمه',
    intro: [
      [`أعدّ ${accountantName} لك «${businessName}» في متابعة.`],
      ['افتح الرابط، واكتب الرمز الذي أعطاك إياه محاسبك، ثم عيّن كلمة المرور.'],
      [`يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ${arDays(validDays)}.`],
    ],
    action: { label: 'إعداد حسابي', href: link },
    outro: [['لا تتوقع هذه الرسالة؟ تجاهلها.']],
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
    outro: [['إن كان هذا عملك، فاسأل محاسبك.']],
  }),
};

/** MUT-767 (ADR-300): the accountant's daily digest of customers who have not claimed. Counts only. */
const accountantUnclaimedDigest: Copy<'accountant-unclaimed-digest'> = {
  en: ({ waiting, removingSoon, deskLink }) => ({
    subject: waiting === 1 ? '1 customer hasn’t claimed their MTB3A account' : `${waiting} customers haven’t claimed their MTB3A accounts`,
    preheader: removingSoon > 0 ? `${removingSoon} removed within a week unless they claim or pay.` : 'Send them a new link from your desk.',
    headline: 'Customers waiting to claim',
    intro: [
      [waiting === 1 ? '1 customer you set up hasn’t claimed the account yet.' : `${waiting} customers you set up haven’t claimed their accounts yet.`],
      ...(removingSoon > 0 ? [[removingSoon === 1 ? '1 of them hasn’t paid and is removed within a week.' : `${removingSoon} of them haven’t paid and are removed within a week.`]] : []),
    ],
    action: { label: 'Open my desk', href: deskLink },
  }),
  ar: ({ waiting, removingSoon, deskLink }) => ({
    subject: waiting === 1 ? 'زبون واحد لم يستلم حسابه في متابعة بعد' : `${waiting} من زبائنك لم يستلموا حساباتهم في متابعة بعد`,
    preheader: removingSoon > 0 ? `${removingSoon} منها تُحذف خلال أسبوع ما لم يُستلم أو يُدفع.` : 'أرسل لهم رابطًا جديدًا من مكتبك.',
    headline: 'زبائن بانتظار استلام حساباتهم',
    intro: [
      [waiting === 1 ? 'زبون واحد أعددت حسابه لم يستلمه بعد.' : `${waiting} من الزبائن الذين أعددت حساباتهم لم يستلموها بعد.`],
      ...(removingSoon > 0 ? [[removingSoon === 1 ? 'واحد منها غير مدفوع ويُحذف خلال أسبوع.' : `${removingSoon} منها غير مدفوعة وتُحذف خلال أسبوع.`]] : []),
    ],
    action: { label: 'فتح مكتبي', href: deskLink },
  }),
};

/** MUT-782: the period in words: a month, two months, or the year (Levantine month names in Arabic, ADR-253). */
function vatPeriodLabel(period: TemplateVars['vat-period-client']['period'], locale: MailLocale): string {
  if (period.kind === 'YEARLY') return String(period.year);
  if (period.kind === 'MONTHLY') return monthName({ year: period.year, month: period.firstMonth }, locale, true);
  return `${monthName({ year: period.year, month: period.firstMonth }, locale, false)} – ${monthName({ year: period.year, month: period.lastMonth }, locale, true)}`;
}

const vatPeriodClient: Copy<'vat-period-client'> = {
  en: ({ period, dueOn, link, reminder }) => {
    const label = vatPeriodLabel(period, 'en');
    return {
      subject: reminder ? `Reminder: all receipts for ${label} sent?` : `All receipts for ${label} sent?`,
      preheader: dueOn ? `VAT is due ${mailDay(dueOn, 'en')}.` : 'Open MTB3A and tap Done.',
      headline: `All receipts for ${label} sent?`,
      intro: [[dueOn ? `VAT for ${label} is due ${mailDay(dueOn, 'en')}.` : `${label} has ended.`], ['Send every receipt, then tap Done.']],
      action: { label: 'Open MTB3A', href: link },
    };
  },
  ar: ({ period, dueOn, link, reminder }) => {
    const label = vatPeriodLabel(period, 'ar');
    return {
      subject: reminder ? `تذكير: هل أُرسلت كل إيصالات ${label}؟` : `هل أُرسلت كل إيصالات ${label}؟`,
      preheader: dueOn ? `موعد ضريبة القيمة المضافة ${mailDay(dueOn, 'ar')}.` : 'افتح متابعة واضغط «تم».',
      headline: `هل أُرسلت كل إيصالات ${label}؟`,
      intro: [[dueOn ? `موعد ضريبة القيمة المضافة عن ${label}: ${mailDay(dueOn, 'ar')}.` : `انتهت فترة ${label}.`], ['أرسل كل الإيصالات ثم اضغط «تم».']],
      action: { label: 'فتح متابعة', href: link },
    };
  },
};

const vatPeriodAccountantDigest: Copy<'vat-period-accountant-digest'> = {
  en: ({ ended, deskLink }) => ({
    subject: ended === 1 ? 'A VAT period ended for 1 client' : `VAT periods ended for ${ended} clients`,
    preheader: 'Open your desk to see who has sent receipts.',
    headline: 'VAT periods ended',
    intro: [[ended === 1 ? 'A VAT period ended for 1 client.' : `VAT periods ended for ${ended} clients.`]],
    action: { label: 'Open my desk', href: deskLink },
  }),
  ar: ({ ended, deskLink }) => ({
    subject: ended === 1 ? 'انتهت فترة ضريبة القيمة المضافة لعميل واحد' : `انتهت فترة ضريبة القيمة المضافة لـ${ended} من عملائك`,
    preheader: 'افتح مكتبك لترى من أرسل إيصالاته.',
    headline: 'فترات ضريبة منتهية',
    intro: [[ended === 1 ? 'انتهت فترة ضريبة القيمة المضافة لعميل واحد.' : `انتهت فترة ضريبة القيمة المضافة لـ${ended} من عملائك.`]],
    action: { label: 'فتح مكتبي', href: deskLink },
  }),
};

export const COPY: { [T in MailTemplateId]: Copy<T> } = {
  'finish-signup': finishSignup,
  'account-exists': accountExists,
  'reset-password': resetPassword,
  'finish-setup': finishSetup,
  'password-changed': passwordChanged,
  'account-under-review': accountUnderReview,
  'account-ready': accountReady,
  'account-declined': accountDeclined,
  'review-digest': reviewDigest,
  'trial-ending-soon': trialEndingSoon,
  'trial-ended': trialEnded,
  'trial-locking-soon': trialLockingSoon,
  'account-closing': accountClosing,
  'passkey-added': passkeyAdded,
  'offer-renewing-soon': offerRenewingSoon,
  'card-failed': cardFailed,
  'card-failed-reminder': cardFailedReminder,
  'comeback-offer': comebackOffer,
  'accountant-invite': accountantInvite,
  'sign-in-code': signInCode,
  'two-factor-code': twoFactorCode,
  'two-factor-changed': twoFactorChanged,
  'monthly-summary': monthlySummary,
  'tax-authority-reconnect': taxAuthorityReconnect,
  'plan-change-scheduled': planChangeScheduled,
  'customer-setup': customerSetup,
  'customer-setup-cancelled': customerSetupCancelled,
  'accountant-unclaimed-digest': accountantUnclaimedDigest,
  'vat-period-client': vatPeriodClient,
  'vat-period-accountant-digest': vatPeriodAccountantDigest,
};
