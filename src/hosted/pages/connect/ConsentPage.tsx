import { useEffect, useRef, useState } from 'react';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { trackPortal } from '../../analytics/portalAnalytics';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { api, ApiError, type Schemas } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { useIsLocalMode } from '../../session/mode';
import { settingsPath } from '../../shell/youRoutes';
import { AuthLayout } from '../auth/AuthLayout';
import { CheckingSession } from '../auth/BootScreens';
import { RadioCards } from '../../components/RadioCards';
import { consentNavigation, type ConsentSearch } from './consentSearch';
import { decisionBody, defaultAccess, needsUnverifiedStep, offersAccessChoice, type ConsentAccess, type ConsentDecisionBody } from './consentRules';

/** The errors /oauth/authorize can send here instead of to an untrusted redirect (structure B, D1), and this page's own `expired`. */
const KNOWN_ERRORS = new Set(['invalid_client', 'invalid_redirect_uri', 'invalid_request', 'temporarily_unavailable', 'expired']);
/** MUT-2237: an unverified app's flow is two cards (the question, then the consent). */
const UNVERIFIED_STEPS = 2;
/** A host name kept whole inside a right-to-left sentence (FSI … PDI). */
const isolate = (text: string) => `\u2068${text}\u2069`;

/**
 * `/connect/approve` (MUT-434): an agent such as Claude asks to connect. Shows who is asking — its own name with
 * dir="auto", how much we trust where the code goes, and what read and write allow — then Allow or Deny. MUT-2237
 * (wireframe B): an unverified app first gets its own step, and the person picks Read only or Read and add. Without
 * agent_access it refuses plainly and offers "Back to Claude" (AC2). An answered or expired request says to start
 * again from the agent. Signed out on this device (local mode, MUT-286) there is no account to connect: sign in first,
 * and come back here with the request kept.
 */
export function ConsentPage({ search }: { search: ConsentSearch }) {
  const local = useIsLocalMode();
  if (local) return <SignInFirst />;
  if (search.error || !search.request) return <ConsentError code={search.error ?? 'invalid_request'} />;
  return <ConsentRequest requestId={search.request} />;
}

/** Local mode answers /v1/me itself, so AuthGate never sends anyone to sign in; this page does. */
function SignInFirst() {
  const router = useRouter();
  const navigate = useNavigate();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void navigate({ to: '/sign-in', search: { next: router.state.location.href }, replace: true });
  }, [navigate, router]);
  return null;
}

function ConsentError({ code }: { code: string }) {
  const t = useT();
  const key = KNOWN_ERRORS.has(code) ? code : 'unknown';
  return (
    <AuthLayout>
      <section className="card hp-signin-card hp-grant" aria-labelledby="consent-error-title">
        <h1 id="consent-error-title">{t('hosted.consent.error.title')}</h1>
        <p>{t(`hosted.consent.error.${key}`)}</p>
        <p className="hp-muted">{t('hosted.consent.startAgain')}</p>
      </section>
    </AuthLayout>
  );
}

function ConsentRequest({ requestId }: { requestId: string }) {
  const request = useQuery({ queryKey: ['oauth', 'request', requestId], queryFn: ({ signal }) => api.oauthRequest(requestId, signal), retry: false });
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);
  const [failed, setFailed] = useState(false);

  if (request.isPending) return <CheckingSession />;
  if (request.isError) {
    const gone = request.error instanceof ApiError && request.error.status === 404;
    return gone ? <ConsentError code="expired" /> : <ConsentError code="unknown" />;
  }

  async function decide(body: ConsentDecisionBody) {
    if (busy) return;
    setBusy(body.decision);
    setFailed(false);
    try {
      const { redirectTo } = await api.decideOauthRequest(requestId, body);
      if (body.decision === 'approve') void trackPortal('connect_approved', {});
      consentNavigation.assign(redirectTo);
    } catch (error) {
      setBusy(null);
      // Answered elsewhere, expired, or the flag just went: read it again and show what is true now (Q2).
      if (error instanceof ApiError && (error.status === 409 || error.status === 403)) void request.refetch();
      else setFailed(true);
    }
  }

  const data = request.data;
  if (!data.agentAccess) return <Refused data={data} busy={busy !== null} onBack={() => void decide({ decision: 'deny' })} />;
  return <ConsentSteps data={data} busy={busy} failed={failed} decide={(body) => void decide(body)} />;
}

interface StepProps {
  data: Schemas['OAuthAuthorizationRequest'];
  busy: 'approve' | 'deny' | null;
  failed: boolean;
  decide: (body: ConsentDecisionBody) => void;
}

/** MUT-2237 (wireframe B): an unverified app first asks whether the person started this; Yes swaps the card to the consent. */
function ConsentSteps(props: StepProps) {
  const unverified = needsUnverifiedStep(props.data.client);
  const [started, setStarted] = useState(false);
  if (unverified && !started) return <UnverifiedStep {...props} onYes={() => setStarted(true)} />;
  return <ConsentCard {...props} unverified={unverified} />;
}

function UnverifiedStep({ data, busy, failed, decide, onYes }: StepProps & { onYes: () => void }) {
  const t = useT();
  return (
    <AuthLayout>
      <section className="card hp-signin-card hp-grant" aria-labelledby="consent-unverified-title">
        <StepCount step={1} />
        <div className="hp-grant-warn">
          <ErrorIcon className="hp-grant-warn-icon" aria-hidden="true" />
          <h1 id="consent-unverified-title">{t('hosted.consent.unverified.title')}</h1>
          <AppName name={data.client.name} />
          <p className="hp-muted">{t('hosted.consent.unverified.line')}</p>
          <p className="hp-muted">{t('hosted.consent.unverified.returnsTo', { host: isolate(data.client.redirectHost) })}</p>
        </div>
        <p className="hp-grant-ask">{t('hosted.consent.unverified.ask')}</p>
        {failed && <Unreachable />}
        <div className="hp-grant-actions hp-grant-actions-even">
          <Button type="button" variant="secondary" disabled={busy !== null} aria-busy={busy === 'deny'} onClick={() => decide({ decision: 'deny' })}>
            {t('hosted.consent.unverified.no')}
          </Button>
          <Button type="button" variant="tonal" disabled={busy !== null} onClick={onYes}>
            {t('hosted.consent.unverified.yes')}
          </Button>
        </div>
      </section>
    </AuthLayout>
  );
}

function ConsentCard({ data, busy, failed, decide, unverified }: StepProps & { unverified: boolean }) {
  const t = useT();
  const [access, setAccess] = useState<ConsentAccess>(() => defaultAccess(data.client));
  const title = useRef<HTMLHeadingElement>(null);
  // After step 1 the card swaps in place: move focus to its title so a screen reader hears the new step.
  useEffect(() => {
    if (unverified) title.current?.focus();
  }, [unverified]);
  const answer = (decision: 'approve' | 'deny') => decide(decisionBody({ decision, client: data.client, scopes: data.scopes, access }));
  return (
    <AuthLayout>
      <section className="card hp-signin-card hp-grant" aria-labelledby="consent-title">
        {unverified && <StepCount step={2} />}
        <h1 id="consent-title" ref={title} tabIndex={-1}>
          {t('hosted.consent.title')}
        </h1>
        <div className="hp-grant-who">
          <AppMark />
          <p className="hp-grant-client">
            <bdi className="hp-grant-name" dir="auto">
              {data.client.name}
            </bdi>{' '}
            {t('hosted.consent.wants')}
          </p>
        </div>
        {unverified ? (
          <Badge variant="warning" className="hp-grant-badge">
            {t('hosted.consent.unverified.title')}
          </Badge>
        ) : (
          data.client.trust !== 'UNVERIFIED' && <p className="hp-muted">{t(`hosted.consent.trust.${data.client.trust}`)}</p>
        )}
        <AccessChoice scopes={data.scopes} value={access} onChange={setAccess} />
        {failed && <Unreachable />}
        <div className="hp-grant-actions">
          <Button type="button" variant="secondary" disabled={busy !== null} aria-busy={busy === 'deny'} onClick={() => answer('deny')}>
            {t('hosted.consent.deny')}
          </Button>
          <Button type="button" disabled={busy !== null} aria-busy={busy === 'approve'} onClick={() => answer('approve')}>
            {t('hosted.consent.allow')}
          </Button>
        </div>
      </section>
    </AuthLayout>
  );
}

/** D3: «يقرأ فقط» / «يقرأ ويضيف» when the app asked for both; otherwise what it asked for, as lines. */
function AccessChoice({ scopes, value, onChange }: { scopes: Schemas['OAuthAuthorizationRequest']['scopes']; value: ConsentAccess; onChange: (access: ConsentAccess) => void }) {
  const t = useT();
  if (!offersAccessChoice(scopes)) {
    return (
      <ul className="hp-grant-scopes">
        {scopes.map((scope) => (
          <li key={scope}>{t(scope === 'read' ? 'hosted.consent.choice.readLine' : 'hosted.consent.choice.writeLine')}</li>
        ))}
      </ul>
    );
  }
  const options = [
    { value: 'read' as const, label: t('hosted.consent.choice.read'), note: t('hosted.consent.choice.readLine') },
    { value: 'write' as const, label: t('hosted.consent.choice.write'), note: t('hosted.consent.choice.writeLine') },
  ];
  return (
    <div className="hp-type-cards-stack">
      <p id="consent-access" className="hp-grant-legend">
        {t('hosted.consent.access')}
      </p>
      <RadioCards name="consent-access" options={options} value={value} onChange={onChange} labelledBy="consent-access" />
    </div>
  );
}

function StepCount({ step }: { step: 1 | 2 }) {
  return (
    <p className="hp-grant-step" dir="ltr">
      {step} / {UNVERIFIED_STEPS}
    </p>
  );
}

/** The set has no app or Claude mark yet: a dashed placeholder, as in the wireframe (brief for Claude Design). */
function AppMark() {
  return <span className="hp-grant-app-mark" aria-hidden="true" />;
}

function AppName({ name }: { name: string }) {
  return (
    <p className="hp-grant-who">
      <AppMark />
      <bdi className="hp-grant-name" dir="auto">
        {name}
      </bdi>
    </p>
  );
}

function Unreachable() {
  const t = useT();
  return (
    <div className="hp-banner hp-banner-error" role="alert">
      <ErrorIcon className="hp-banner-icon" />
      <span>{t('hosted.auth.unreachable')}</span>
    </div>
  );
}

function Refused({ data, busy, onBack }: { data: Schemas['OAuthAuthorizationRequest']; busy: boolean; onBack: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <AuthLayout>
      <section className="card hp-signin-card hp-grant" aria-labelledby="consent-refused-title">
        <h1 id="consent-refused-title">{t('hosted.connect.consentOff')}</h1>
        <div className="hp-grant-actions">
          <Button type="button" variant="secondary" disabled={busy} aria-busy={busy} onClick={onBack}>
            {t('hosted.consent.refused.back', { name: data.client.name })}
          </Button>
          <Button type="button" onClick={() => void navigate({ to: settingsPath(null, 'security'), search: { connectClaude: true } })}>
            {t('hosted.connect.openAccount')}
          </Button>
        </div>
      </section>
    </AuthLayout>
  );
}
