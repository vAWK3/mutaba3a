import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import type { HelpFeature } from '../../content/guides/features';
import { BackIcon, ErrorIcon, OfflineIcon } from '../../components/icons/generated';
import { APP_VERSION } from '../../lib/appVersion';
import { getLocale, useLanguage, useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { trackSupport } from '../analytics/portalAnalytics';
import { Drawer } from '../components/Drawer';
import { Scene } from '../components/Scene';
import { TurnstileWidget } from '../components/turnstile/TurnstileWidget';
import { useTurnstile } from '../components/turnstile/useTurnstile';
import { CLOCK_24H } from '../format/dates';
import { lastReportedEventId } from '../observability/errorReporting';
import { useMeOrNull } from '../session/me';
import { isYouPath, parseYouSearch, sectionPath, youPath } from '../shell/youRoutes';
import { SUPPORT_BODY_MAX, topicsFor, type SupportCategory, type SupportDoor } from './categories';
import { buildContextPack, type SupportContextPack } from './contextPack';
import { clearDraft, readDraft, saveDraft } from './draft';
import { recentRequestIds } from './requestIds';
import { supportApi } from './supportApi';
import { SUPPORT_KEY } from './useSupport';
import { useWhenText } from './useWhenText';
import './support.css';

/**
 * MUT-1384 (AC3–AC9, AC16): Ask for help in a drawer over the page the person is on. Step 1 picks a topic; step 2 is the
 * message, the context line and Send; on 201 the drawer shows Received with the reply-by time. Signed out (the sign-in
 * page) it also asks for an email and the Turnstile check, and posts to the public endpoint.
 * Nothing in it explains how support works: the time is the promise.
 */

export interface AskDrawerProps {
  door: SupportDoor;
  guideId?: string;
  feature?: HelpFeature;
  errorRequestId?: string;
  category?: SupportCategory;
  /** MUT-1657: the question starts with this subject written, its topic Something else. */
  subject?: 'owners';
  signedOut?: boolean;
  onClose: () => void;
  /** The guide door's › : back to the guide it came from. */
  onBack?: () => void;
}

type Failure = { kind: 'offline' } | { kind: 'send' } | { kind: 'rate'; at: Date } | { kind: 'turnstile' };
type Sent = { replyBy: string; email?: string };

const PROFILE_PATH = /^\/p\/([\w-]+)/;
const DEFAULT_RETRY_SECONDS = 60;

/** The page a question is about: the current one, or, from You › Help, the page the island was opened from. */
function useAskedFrom(): { pathname: string; profileId: string | null } {
  const pathname = useLocation({ select: (location) => location.pathname });
  const you = useSearch({ strict: false, select: (search) => parseYouSearch(search as Record<string, unknown>) });
  const profileId = PROFILE_PATH.exec(pathname)?.[1] ?? null;
  // MUT-1577: Settings is where the You page was
  const onYou = isYouPath(pathname);
  if (!onYou || !profileId) return { pathname, profileId };
  return { pathname: you.back ?? sectionPath(profileId, you.from), profileId };
}

function failureOf(error: unknown): Failure {
  if (error instanceof ApiError && error.code === 'NETWORK') return { kind: 'offline' };
  if (error instanceof ApiError && error.status === 429) return { kind: 'rate', at: new Date(Date.now() + (error.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS) * 1000) };
  if (error instanceof ApiError && error.code === 'CHECK_FAILED') return { kind: 'turnstile' };
  return { kind: 'send' };
}

export function AskDrawer({ door, guideId, feature, errorRequestId, category: chosen, subject, signedOut = false, onClose, onBack }: AskDrawerProps) {
  const t = useT();
  const { language } = useLanguage();
  const me = useMeOrNull();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const from = useAskedFrom();
  const [draft] = useState(readDraft);
  const [category, setCategory] = useState<SupportCategory | null>(chosen ?? (subject ? 'other' : null) ?? draft?.category ?? null);
  const [body, setBody] = useState(() => (subject ? t(`hosted.profilePage.askSubject.${subject}`) : (draft?.body ?? '')));
  const [email, setEmail] = useState('');
  const [attached, setAttached] = useState(true);
  const [details, setDetails] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [bodyInvalid, setBodyInvalid] = useState(false);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const key = useRef<string | null>(null);
  const [pack] = useState<SupportContextPack>(() =>
    buildContextPack({ appVersion: APP_VERSION, pathname: from.pathname, requestIds: recentRequestIds(), lastErrorId: lastReportedEventId(), guideId, feature, errorRequestId }),
  );
  // Signed out only: the check's token, and a count that asks the check for a new one after each answer (single use).
  const [token, setToken] = useState<string | null>(null);
  const [checks, setChecks] = useState(0);

  // One opening, once: a re-render and StrictMode's second effect run are not openings.
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    trackSupport('support_ask_opened', { door });
  }, [door]);

  useEffect(() => {
    if (!sent) saveDraft({ category, body });
  }, [category, body, sent]);

  // A changed question is a new question: its key goes, so a retry never replays different words under an old key.
  const changed = () => {
    key.current = null;
    setFailure(null);
  };

  const send = async () => {
    if (!category || sending) return;
    key.current ??= crypto.randomUUID();
    setSending(true);
    setFailure(null);
    setBodyInvalid(false);
    setEmailInvalid(false);
    try {
      const replyBy = signedOut
        ? (
            await supportApi.askSignedOut({
              email: email.trim(),
              category,
              body: body.trim(),
              locale: language,
              context: attached ? { platform: 'web', appVersion: APP_VERSION } : null,
              turnstileToken: token ?? '',
            })
          ).replyBy
        : (await supportApi.open({ category, body: body.trim(), context: attached ? pack : null, ...(from.profileId ? { profileId: from.profileId } : {}) }, key.current)).replyBy;
      clearDraft();
      key.current = null;
      trackSupport('support_message_sent', { door, category, has_context: attached });
      void queryClient.invalidateQueries({ queryKey: SUPPORT_KEY });
      setSent({ replyBy, ...(signedOut ? { email: email.trim() } : {}) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        const fields = JSON.stringify(error.details ?? '');
        if (signedOut && fields.includes('email')) setEmailInvalid(true);
        else setBodyInvalid(true);
      } else setFailure(failureOf(error));
    } finally {
      if (signedOut) {
        setToken(null);
        setChecks((n) => n + 1);
      }
      setSending(false);
    }
  };

  const title = t('hosted.support.ask.title');
  if (sent) {
    return (
      <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
        <Received sent={sent} signedOut={signedOut} onDone={onClose} onQuestions={() => void navigate({ to: youPath(from.profileId, 'help') })} />
      </Drawer>
    );
  }

  const canSend = !!category && body.trim().length > 0 && !sending && (!signedOut || (email.trim().length > 0 && !!token));
  return (
    <Drawer
      title={title}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        category && (
          <div className="drawer-footer-right">
            <Button variant="primary" onClick={() => void send()} disabled={!canSend} isLoading={sending} keepLabelWhileLoading>
              {sending ? t('hosted.support.ask.sending') : t('hosted.support.ask.send')}
            </Button>
          </div>
        )
      }
    >
      {failure && <FailureBanner failure={failure} onRetry={() => void send()} />}
      {!category ? (
        <TopicStep
          topics={topicsFor(me)}
          onPick={(picked) => {
            setCategory(picked);
            changed();
          }}
        />
      ) : (
        <div className="hp-support-body">
          <div className="hp-support-head">
            {onBack && (
              <Button variant="ghost" size="sm" onClick={onBack} aria-label={t('hosted.support.ask.back')}>
                <BackIcon className="hp-support-flip" />
              </Button>
            )}
            <button
              type="button"
              className="hp-support-chip press"
              aria-label={`${t(`hosted.support.cat.${category}`)}, ${t('hosted.support.ask.changeTopic')}`}
              onClick={() => {
                setCategory(null);
                changed();
              }}
            >
              {t(`hosted.support.cat.${category}`)}
            </button>
          </div>
          {signedOut && (
            <Field label={t('hosted.support.ask.email')} error={emailInvalid ? t('hosted.support.ask.emailInvalid') : null}>
              {(id, describedBy) => (
                <input
                  id={id}
                  className="input"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  aria-invalid={emailInvalid || undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setEmailInvalid(false);
                    changed();
                  }}
                />
              )}
            </Field>
          )}
          <Field label={t('hosted.support.ask.message')} error={bodyInvalid ? t('hosted.support.err.body') : null} hiddenLabel>
            {(id, describedBy) => (
              <textarea
                id={id}
                className="input hp-support-text"
                dir="auto"
                autoFocus
                maxLength={SUPPORT_BODY_MAX}
                placeholder={t('hosted.support.ask.placeholder')}
                value={body}
                aria-invalid={bodyInvalid || undefined}
                aria-describedby={describedBy}
                onChange={(event) => {
                  setBody(event.target.value);
                  setBodyInvalid(false);
                  changed();
                }}
              />
            )}
          </Field>
          <ContextLine
            door={door}
            signedOut={signedOut}
            attached={attached}
            details={details}
            pack={pack}
            plan={me?.plan?.current ?? null}
            errorRequestId={errorRequestId}
            onToggleDetails={() => setDetails((open) => !open)}
            onAttach={(next) => {
              setAttached(next);
              setDetails(false);
              changed();
            }}
          />
          {signedOut && <SignedOutCheck attempt={checks} onToken={setToken} />}
        </div>
      )}
    </Drawer>
  );
}

function Field({ label, error, hiddenLabel = false, children }: { label: string; error: string | null; hiddenLabel?: boolean; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="hp-field">
      <label htmlFor={id} className={hiddenLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      {children(id, error ? errorId : undefined)}
      {error && (
        <p className="hp-field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function TopicStep({ topics, onPick }: { topics: readonly SupportCategory[]; onPick: (category: SupportCategory) => void }) {
  const t = useT();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="hp-you-group-label">
        {t('hosted.support.ask.topic')}
      </h2>
      <ul className="hp-support-topics">
        {topics.map((category) => (
          <li key={category}>
            <Button variant="secondary" className="hp-support-topic" onClick={() => onPick(category)}>
              {t(`hosted.support.cat.${category}`)}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ContextLineProps {
  door: SupportDoor;
  signedOut: boolean;
  attached: boolean;
  details: boolean;
  pack: SupportContextPack;
  plan: string | null;
  errorRequestId?: string;
  onToggleDetails: () => void;
  onAttach: (attached: boolean) => void;
}

/** AC4: the one line that says what goes with the message; its values on a tap; Remove and Undo, no confirm. */
function ContextLine({ door, signedOut, attached, details, pack, plan, errorRequestId, onToggleDetails, onAttach }: ContextLineProps) {
  const t = useT();
  const { language } = useLanguage();
  const detailsId = useId();
  if (!attached) {
    return (
      <p className="hp-support-context">
        <span>{t('hosted.support.context.removed')}</span>
        <span aria-hidden="true">·</span>
        <button type="button" className="hp-link-button press" onClick={() => onAttach(true)}>
          {t('hosted.support.context.undo')}
        </button>
      </p>
    );
  }
  const line = signedOut ? 'lineSignedOut' : door === 'guide' ? 'lineGuide' : door === 'error' ? 'lineError' : 'line';
  const rows: [string, string][] = signedOut
    ? [
        ['language', language],
        ['version', pack.appVersion],
      ]
    : [
        ...(pack.guideId ? ([['guide', pack.guideId]] as [string, string][]) : []),
        ...(pack.feature ? ([['feature', pack.feature]] as [string, string][]) : []),
        ['screen', pack.screen],
        ...(plan ? ([['plan', t(`hosted.plan.name.${plan}`)]] as [string, string][]) : []),
        ['version', pack.appVersion],
        ...(errorRequestId ? ([['error', errorRequestId]] as [string, string][]) : []),
      ];
  return (
    <div>
      <p className="hp-support-context">
        <button type="button" className="hp-link-button press" aria-expanded={details} aria-controls={detailsId} onClick={onToggleDetails}>
          {t(`hosted.support.context.${line}`)}
        </button>
        <button type="button" className="hp-link-button press" onClick={() => onAttach(false)}>
          {t('hosted.support.context.remove')}
        </button>
      </p>
      {details && (
        <dl id={detailsId} className="hp-support-context-details" role="group" aria-label={t('hosted.support.context.detailsTitle')}>
          {rows.map(([name, value]) => (
            <Fragment key={name}>
              <dt>{t(`hosted.support.context.detail.${name}`)}</dt>
              <dd dir="ltr">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

function FailureBanner({ failure, onRetry }: { failure: Failure; onRetry: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const text =
    failure.kind === 'offline'
      ? t('hosted.support.err.offline')
      : failure.kind === 'rate'
        ? t('hosted.support.err.rate', { time: new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', ...CLOCK_24H }).format(failure.at) })
        : failure.kind === 'turnstile'
          ? t('hosted.support.err.turnstile')
          : t('hosted.support.err.send');
  return (
    <div className="hp-banner hp-banner-error" role="alert">
      {failure.kind === 'offline' ? <OfflineIcon className="hp-banner-icon" /> : <ErrorIcon className="hp-banner-icon" />}
      <span>{text}</span>
      {failure.kind !== 'rate' && (
        <Button variant="ghost" size="sm" className="hp-banner-ask" onClick={onRetry}>
          {t('hosted.support.err.retry')}
        </Button>
      )}
    </div>
  );
}

function Received({ sent, signedOut, onDone, onQuestions }: { sent: Sent; signedOut: boolean; onDone: () => void; onQuestions: () => void }) {
  const t = useT();
  const when = useWhenText();
  return (
    <div className="hp-support-received" role="status">
      <Scene name="support-sent" size={64} motion="support-sent" />
      <h2>{t('hosted.support.received.title')}</h2>
      <p>{t('hosted.support.received.replyBy', { when: when.replyBy(sent.replyBy) })}</p>
      {sent.email && <ByEmail email={sent.email} />}
      <div className="hp-support-actions">
        {!signedOut && (
          <Button variant="secondary" onClick={onQuestions}>
            {t('hosted.support.received.questions')}
          </Button>
        )}
        <Button variant="primary" onClick={onDone}>
          {t('hosted.support.received.done')}
        </Button>
      </div>
    </div>
  );
}

/** «بالبريد إلى {email}»: the address isolated, left to right, inside the sentence. */
function ByEmail({ email }: { email: string }) {
  const t = useT();
  const MARK = '\u0000';
  const [before, after = ''] = t('hosted.support.received.byEmail', { email: MARK }).split(MARK);
  return (
    <p>
      {before}
      <bdi dir="ltr">{email}</bdi>
      {after}
    </p>
  );
}

/** AC16: the Turnstile check (action `support`), only ever mounted signed out; `attempt` asks for a fresh token. */
function SignedOutCheck({ attempt, onToken }: { attempt: number; onToken: (token: string) => void }) {
  const { language } = useLanguage();
  const check = useTurnstile({ action: 'support', language, onToken });
  const { reset } = check;
  const seen = useRef(attempt);
  useEffect(() => {
    if (seen.current === attempt) return;
    seen.current = attempt;
    reset();
  }, [attempt, reset]);
  return <TurnstileWidget containerRef={check.containerRef} status={check.status} onRetry={check.retry} id="hp-support-turnstile" />;
}
