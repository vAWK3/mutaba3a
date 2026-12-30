import { useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { api } from '../../api/client';
import { forgetSiteAcquisition, keptSiteAcquisition } from '../../../lib/analytics/siteAcquisition';
import { selfServiceQuery } from '../../session/selfServiceDoors';
import { termsHref } from '../../terms';
import { AuthLayout } from './AuthLayout';
import { CheckingSession } from './BootScreens';
import { keepPartnerCode } from './identity/keptForTab';
import { BarmajiyatSignUp } from './identity/newAccount';
import { CheckEmailNotice, SentenceWithEmail } from './CheckEmailNotice';
import { EmailLinkForm } from './EmailLinkForm';
import { SignedOutOnly } from './SignedOutOnly';
import type { ChoosePlanSearch } from './choosePlan';
import { SignupPlans } from './SignupPlans';
import { usePublicPlans, useSignupPick, wantedPlanOf } from './signupPick';

/**
 * `/signup` (MUT-368, ADR-159 §3): an email and the bot check, then "Check your email". The link in the mail opens
 * /setup, which creates the account. While the server has signup off, the page says accounts are by request and
 * links to the landing's request form.
 */

type Phase = { kind: 'form'; email: string } | { kind: 'sent'; email: string; sentAt: number } | { kind: 'closed' };

/** The landing's /hosted request form (ADR-076 build value; tests define none). */
function hostedOfferHref(): string {
  return typeof __HOSTED_OFFER_URL__ !== 'undefined' ? __HOSTED_OFFER_URL__ : '';
}

export function SignupPage({ chosen }: { chosen?: ChoosePlanSearch } = {}) {
  return (
    <SignedOutOnly>
      <Signup choosePlan chosen={chosen} />
    </SignedOutOnly>
  );
}

/**
 * MUT-1019: `/join/<code>` renders the same flow. `partnerCode` (held in memory only, never stored) goes out with the
 * account-creating request; `invited` shows the "Invited by your accountant" chip above the title.
 */
export interface SignupFlowProps {
  partnerCode?: string;
  invited?: boolean;
  /** Shown under the form (the store badges on a phone browser). */
  below?: ReactNode;
  /** MUT-365: /signup shows the plan picker under the form (not /join); `chosen` is the website's Choose. */
  choosePlan?: boolean;
  chosen?: ChoosePlanSearch;
}

export function Signup({ partnerCode, invited = false, below, choosePlan = false, chosen }: SignupFlowProps = {}) {
  const t = useT();
  const { language } = useLanguage();
  const doors = useQuery(selfServiceQuery);
  const [phase, setPhase] = useState<Phase>({ kind: 'form', email: '' });
  const plans = usePublicPlans();
  const [pick, setPick] = useSignupPick(chosen);
  // MUT-2266 (ADR-703): the site page that brought this tab, read once and held for "send again"; storage is cleared once sent.
  const [acquisition] = useState(() => keptSiteAcquisition());
  // ADR-811: a link's plan counts only while prices can be read; with none on sale the sign-up is the plain one.
  const wantedPlan = choosePlan && plans.data !== null ? wantedPlanOf(pick) : undefined;
  const shownPlans = choosePlan && phase.kind === 'form' ? (plans.data ?? null) : null;

  if (doors.isPending) return <CheckingSession />;
  if (doors.isError) return <DoorsUnreachable onRetry={() => void doors.refetch()} retrying={doors.isFetching} />;
  if (!doors.data.signup || phase.kind === 'closed') return <SignupClosed />;

  // MUT-2598: a new account is made through Barmajiyat: no address form and no mailed link here.
  if (doors.data.barmajiyatSignupOnly) {
    return (
      <AuthLayout>
        <section className="hp-card hp-signin-card">
          {invited && <p className="hp-two-panel-eyebrow">{t('hosted.join.invited')}</p>}
          <h1>{t('hosted.signup.title')}</h1>
          <BarmajiyatSignUp onLeave={partnerCode ? () => keepPartnerCode(partnerCode) : undefined} />
        </section>
        <HaveAnAccount />
        {below}
      </AuthLayout>
    );
  }

  const termsLink = termsHref(language);
  // MUT-2319 (flag emailFirstSignIn): the two boxes replace the "Read the terms" line; the door closed keeps today's form.
  const consentBoxes = doors.data.emailFirstSignIn === true;
  return (
    <AuthLayout>
      {phase.kind === 'sent' ? (
        <CheckEmailNotice
          title={t('hosted.signup.sent.title')}
          body={<SentenceWithEmail sentence={t('hosted.signup.sent.body')} email={phase.email} />}
          sentAt={phase.sentAt}
          onSendAgain={() => setPhase({ kind: 'form', email: phase.email })}
        />
      ) : (
        <EmailLinkForm
          action="signup"
          title={t('hosted.signup.title')}
          lead={t('hosted.signup.lead')}
          submitLabel={wantedPlan ? t('hosted.signup.plans.continueWith', { plan: t(`hosted.plan.name.${wantedPlan.plan}`) }) : t('hosted.signup.submit')}
          initialEmail={phase.email}
          eyebrow={invited ? t('hosted.join.invited') : undefined}
          send={(body) => api.signup({ ...body, ...(partnerCode ? { partnerCode } : {}), ...(wantedPlan ? { wantedPlan } : {}), ...(acquisition ? { acquisition } : {}) })}
          onSent={(email) => {
            forgetSiteAcquisition();
            setPhase({ kind: 'sent', email, sentAt: Date.now() });
          }}
          onClosed={() => setPhase({ kind: 'closed' })}
          consentBoxes={consentBoxes}
        >
          {termsLink && !consentBoxes && (
            <p className="hp-field-hint">
              <a href={termsLink} target="_blank" rel="noopener">
                {t('hosted.signup.termsLink')}
              </a>
            </p>
          )}
        </EmailLinkForm>
      )}
      {shownPlans && <SignupPlans plans={shownPlans} pick={pick} onPick={setPick} />}
      <HaveAnAccount />
      {below}
    </AuthLayout>
  );
}

/** The way back to sign-in under every self-service screen: "Already have an account? Sign in", or just "Back". */
export function HaveAnAccount({ back = false }: { back?: boolean }) {
  const t = useT();
  if (back) {
    return (
      <p className="hp-help">
        <Link to="/sign-in">{t('hosted.selfService.toSignIn')}</Link>
      </p>
    );
  }
  return (
    <p className="hp-help">
      {t('hosted.selfService.haveAccount')} <Link to="/sign-in">{t('hosted.selfService.signIn')}</Link>
    </p>
  );
}

function SignupClosed() {
  const t = useT();
  const offer = hostedOfferHref();
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card">
        <h1>{t('hosted.signup.closed.title')}</h1>
        <p className="hp-setup-lead">{t('hosted.signup.closed.body')}</p>
        {offer && (
          <a className="btn btn-primary btn-md hp-block" href={offer}>
            {t('hosted.signup.closed.link')}
          </a>
        )}
      </section>
      <HaveAnAccount />
    </AuthLayout>
  );
}

/** GET /v1/self-service got no answer: say so, rather than claim signup is closed (review P2-10). */
export function DoorsUnreachable({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
  const t = useT();
  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" role="alert">
        <h1>{t('hosted.auth.boot.title')}</h1>
        <p className="hp-setup-lead">{t('hosted.auth.unreachable')}</p>
        <Button variant="secondary" onClick={onRetry} disabled={retrying}>
          {t('hosted.auth.boot.retry')}
        </Button>
      </section>
      <HaveAnAccount />
    </AuthLayout>
  );
}
