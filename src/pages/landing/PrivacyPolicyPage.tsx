import { useTIn } from '../../lib/i18n';
import { legalLanguageOf } from '../../content/legal/language';
import { hostingPlaceOf } from '../../content/legal/hostingPlace';
import { LegalPage } from './LegalPage';

/*
 * Authoring note: the policy is ordinary copy (landing.privacyPolicy.*), not a frozen, accepted text like the terms
 * (MUT-324), so a revision is an edit plus a new "Last updated" date. Legal wording is Basel's: a draft waits in
 * docs/operations/before-release.md until he approves it. MUT-369 was the "next real revision" MUT-402 D4 waited
 * for: English now says MTB3A, and the brand-name guard no longer exempts the policy.
 */

const SECTION_KEYS = [
  // MUT-732 (approved by Basel 2026-12-07): the 2026-11-25 rewrite under Israeli law, with the sections added since
  'scope',
  'whoWeAre',
  'lawAndPurposes',
  'mobile',
  'hostedAccounts',
  // MUT-369: self-service signup (Turnstile, the DNS/RDAP domain check) and the account emails (Resend)
  'createAccount',
  'email',
  'whatYouEnter',
  // MUT-1079 (approved by Basel 2026-12-03): receipts forwarded by email, Cloudflare named
  'receiptsByEmail',
  // MUT-1494 (epic MUT-1493): confirmed statements are kept until the person deletes them. Wording pending Basel's approval.
  'statements',
  'localMode',
  'issuedDocuments',
  'connectedApps',
  'network',
  'sharing',
  // MUT-382 (epic MUT-558): accountant access (MUT-559), share links (MUT-560) and their downloads (MUT-314)
  'accountant',
  'shareLinks',
  'abroad',
  'security',
  'dataSecurity',
  'noTracking',
  'usageAnalytics',
  // MUT-616 (epic MUT-601): reminders, the reporting rhythm, push tokens for reminders, the daily check-in. Basel approves the wording.
  'reminders',
  'errorReports',
  // MUT-1234 (epic MUT-1222): the moments ledger and what times tips. Wording pending Basel's approval; MUT-1230 and MUT-1233 stay off until then.
  'moments',
  // MUT-1238 (support desk): what the desk keeps and for how long. Wording pending Basel's approval; support_desk stays off until then.
  'support',
  'pilotSessions',
  'cookies',
  'retention',
  'mobileDeletion',
  'yourRights',
  'children',
  'changes',
  'hostedRequest',
  'contact',
] as const;

/** Sections whose wording waits for the move to me-west1 (`<key>Israel`, MUT-1213, MUT-732). */
const STAGED_FOR_ISRAEL: ReadonlySet<string> = new Set(['hostedAccounts', 'abroad']);

/**
 * The policy for every Mutaba3a app: hosted-only, account-based — the web portal and the
 * iPhone and Android apps, all storing data on the hosted API (Google Cloud).
 * A link from the phone or the portal names its language (`?lang`, MUT-356), which wins
 * over the page language for the policy text only and is never stored, as on /terms.
 */
export function PrivacyPolicyPage({ search = '' }: { search?: string }) {
  const linked = legalLanguageOf(search);
  const t = useTIn(linked);
  // MUT-1213: the hosted-accounts and abroad sections and the date follow the staged hosting place (src/content/legal/hostingPlace.ts)
  const israel = hostingPlaceOf() === 'israel';
  const keyOf = (key: string) => (israel && STAGED_FOR_ISRAEL.has(key) ? `${key}Israel` : key);
  return (
    <LegalPage
      textLanguage={linked ?? undefined}
      title={t('landing.privacyPolicy.title')}
      updated={t(israel ? 'landing.privacyPolicy.updatedIsrael' : 'landing.privacyPolicy.updated')}
      intro={t('landing.privacyPolicy.intro')}
      sections={SECTION_KEYS.map((key) => ({ title: t(`landing.privacyPolicy.${keyOf(key)}.title`), paragraphs: [t(`landing.privacyPolicy.${keyOf(key)}.body`)] }))}
    />
  );
}
