import type { UserLocale } from '../../repositories/ports.js';
import type { AccountantTrialMailVars } from '../ports.js';
import type { CustomerMailBody } from './layout.js';
import { pilotDay } from './pilot-end-copy.js';

/**
 * MUT-1355 (epic MUT-1351, ADR-469): the end of an after-pilot trial an accountant gave. Two mails: three days before
 * the last day ("ending") and the day after it ("ended", the person is on Starter). Draft copy on the Review Desk
 * (`epic-ops/state/review/mut-1355-accountant-trial-copy.md`); worded like the pilot-end series (formal, minimal,
 * Levantine months). One button, Subscribe. A trial given in the pilot is a pilot and gets the MUT-1101 series instead.
 */
export type AccountantTrialStage = 'ending' | 'ended';

const PLAN_EN = { solo: 'Pro', business: 'Business', firm: 'Firm' } as const;
const PLAN_AR = { solo: 'احترافي', business: 'تجاري', firm: 'مؤسسة' } as const;
const PLAN_HE = { solo: 'מקצועי', business: 'עסקי', firm: 'עסק' } as const;

function planName(v: AccountantTrialMailVars, locale: UserLocale): string {
  return locale === 'ar' ? PLAN_AR[v.plan] : locale === 'he' ? PLAN_HE[v.plan] : PLAN_EN[v.plan];
}

const SUBSCRIBE = { en: 'Subscribe', ar: 'اشتراك', he: 'הרשמה' } as const;

function ending(v: AccountantTrialMailVars, locale: UserLocale) {
  const plan = planName(v, locale);
  const day = pilotDay(v.lastDay, locale);
  const who = v.accountantName?.trim() || null;
  switch (locale) {
    case 'ar':
      return {
        subject: `تجربتك المجانية لبرنامج ${plan} تنتهي يوم ${day}`,
        lead: who ? `أعطاك ${who} برنامج ${plan} مجانًا حتى ${day}.` : `معك برنامج ${plan} مجانًا حتى ${day}.`,
        line: 'اشترك لتبقى عليه، وإلا تنتقل إلى برنامج البداية.',
      };
    case 'he':
      return {
        subject: `הניסיון החינמי במסלול ${plan} מסתיים ב${day}`,
        lead: who ? `${who} העניק לך את מסלול ${plan} בחינם עד ${day}.` : `מסלול ${plan} בחינם עד ${day}.`,
        line: 'כדי להמשיך יש להירשם; אחרת החשבון עובר למסלול התחלה.',
      };
    default:
      return {
        subject: `Your free ${plan} trial ends ${day}`,
        lead: who ? `${who} gave you ${plan} free until ${day}.` : `You have ${plan} free until ${day}.`,
        line: 'Subscribe to keep it; otherwise you move to Starter.',
      };
  }
}

function ended(v: AccountantTrialMailVars, locale: UserLocale) {
  const plan = planName(v, locale);
  switch (locale) {
    case 'ar':
      return { subject: 'انتهت تجربتك المجانية', lead: 'أنت الآن على برنامج البداية. سجلاتك كلها هنا.', line: `اشترك في ${plan} لتعود إليك كل الميزات.` };
    case 'he':
      return { subject: 'הניסיון החינמי הסתיים', lead: 'החשבון עבר למסלול התחלה. כל הרשומות כאן.', line: `הרשמה למסלול ${plan} מחזירה את הכול.` };
    default:
      return { subject: 'Your free trial ended', lead: "You're on Starter now. Your records are all here.", line: `Subscribe to ${plan} to get everything back.` };
  }
}

export function accountantTrialBody(stage: AccountantTrialStage, v: AccountantTrialMailVars, locale: UserLocale): CustomerMailBody {
  const words = stage === 'ending' ? ending(v, locale) : ended(v, locale);
  return {
    subject: words.subject,
    preheader: words.lead,
    headline: words.subject,
    intro: [[words.lead], [words.line]],
    action: { label: SUBSCRIBE[locale], href: v.link },
  };
}
