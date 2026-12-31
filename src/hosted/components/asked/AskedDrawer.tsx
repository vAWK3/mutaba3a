import { useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, type HostedProfile } from '../../api/client';
import { takeAskedFrom } from '../../data/askedDoor';
import { useOwnRequest } from '../../data/askedQueries';
import { docState, isOpen, needsSending, type OwnDocument, type OwnRequest } from '../../data/askedRules';
import { useOnline } from '../../data/useOnline';
import { isolate, shortDay } from '../../pages/sharing/sharingRules';
import { useWritableFor } from '../../session/me';
import { Drawer } from '../Drawer';
import { Skeleton } from '../QueryView';
import { ChooseFile, DocNotes, DocTag } from './DocumentParts';
import { SignAction } from './SignAction';
import { useAskedAnswers, type AskedAnswers, type DeclineChoice } from './useAskedAnswers';
import { useCodeStep, type CodeStep } from './useCodeStep';
import { useDocTitle } from './useDocTitle';
import './asked.css';

/** Where the two panes become cards, one under the other. */
const NARROW = '(max-width: 760px)';
const REASONS: readonly [DeclineChoice, string][] = [
  ['NOT_AVAILABLE', 'hosted.asked.reasonNone'],
  ['NOT_FOR_ME', 'hosted.asked.reasonMe'],
  ['OTHER', 'hosted.asked.reasonOther'],
];

interface Props {
  profile: HostedProfile;
  requestId: string;
  onClose: () => void;
}

/**
 * MUT-2690 (wireframe mut-2690): an accountant's request, over the page the person is on (`?asked=<id>`): the documents,
 * the emailed code before an office's first answer, and declining.
 */
export function AskedDrawer({ profile, requestId, onClose }: Props) {
  const { t } = useLanguage();
  const query = useOwnRequest(profile.id, requestId);
  const request = query.data;
  const loaded = request !== undefined;

  useEffect(() => {
    if (loaded) void trackPortal('doc_request_opened', { from: takeAskedFrom(requestId) });
  }, [loaded, requestId]);

  if (!request) {
    const gone = query.error instanceof ApiError && query.error.status === 404;
    return (
      <Drawer title={t('hosted.asked.title')} onClose={onClose} closeLabel={t('common.close')}>
        {query.isPending && <Skeleton rows={3} />}
        {gone && <p>{t('hosted.asked.gone')}</p>}
        {query.isError && !gone && (
          <div className="hp-asked-acts" role="alert">
            <span>{t('hosted.home.failed')}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => void query.refetch()}>
              {t('hosted.home.retry')}
            </Button>
          </div>
        )}
      </Drawer>
    );
  }
  return <RequestView key={request.id} profile={profile} request={request} onClose={onClose} onRefetch={() => void query.refetch()} />;
}

function RequestView({ profile, request, onClose, onRefetch }: { profile: HostedProfile; request: OwnRequest; onClose: () => void; onRefetch: () => void }) {
  const { t } = useLanguage();
  const writable = useWritableFor(profile);
  const online = useOnline();
  const answers = useAskedAnswers(profile.id, request.id);
  const code = useCodeStep(profile.id, request.id, () => void answers.confirmed());
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<DeclineChoice | null>(null);

  const open = isOpen(request);
  const live = open && writable;
  const view = answers.needsCode && live ? 'code' : declining && live ? 'decline' : 'request';
  const mayDecline = live && !request.toSign && request.documents.some(needsSending);
  const noEmail = view === 'code' && (answers.needsCode?.email === null || code.noEmail);
  const back = () => {
    if (view === 'code') answers.leaveCode();
    else setDeclining(false);
  };
  const backButton = (
    <Button type="button" variant="secondary" onClick={back}>
      {t('hosted.docRequests.keep')}
    </Button>
  );

  let footer = null;
  if (view === 'code') {
    footer = (
      <div className="drawer-footer-right">
        {backButton}
        {!noEmail &&
          (code.sent ? (
            <Button type="button" disabled={code.over || code.code.length !== 6 || !online} isLoading={code.busy} onClick={() => void code.confirm()}>
              {t('hosted.review.action.confirm')}
            </Button>
          ) : (
            <Button type="button" disabled={!online} isLoading={code.busy} onClick={() => void code.send()}>
              {t('hosted.signInCode.send')}
            </Button>
          ))}
      </div>
    );
  } else if (view === 'decline') {
    footer = (
      <div className="drawer-footer-right">
        {backButton}
        <Button type="button" disabled={!reason || !online} isLoading={answers.declining} onClick={() => reason && void answers.decline(reason).then(() => setDeclining(false))}>
          {t('hosted.asked.decline')}
        </Button>
      </div>
    );
  } else if (mayDecline) {
    footer = (
      <Button type="button" variant="ghost" className="hp-asked-decline" onClick={() => setDeclining(true)}>
        {t('hosted.asked.decline')}
      </Button>
    );
  }

  return (
    <Drawer
      size="wide"
      title={view === 'decline' ? t('hosted.asked.decline') : t(request.toSign ? 'hosted.asked.signFrom' : 'hosted.asked.from', { name: isolate(request.officeName) })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={footer ?? undefined}
    >
      {view === 'code' ? (
        <CodeBody code={code} email={answers.needsCode?.email ?? null} noEmail={noEmail} />
      ) : view === 'decline' ? (
        <>
          <div role="radiogroup" aria-label={t('hosted.asked.decline')} className="hp-asked-reasons">
            {REASONS.map(([value, key]) => (
              <label key={value} className="hp-asked-option">
                <input type="radio" name="asked-reason" checked={reason === value} onChange={() => setReason(value)} />
                <span>{t(key)}</span>
              </label>
            ))}
          </div>
          {answers.declineProblem && (
            <p className="hp-asked-error" role="alert">
              {t('hosted.asked.notSent')}
            </p>
          )}
        </>
      ) : (
        <Documents profile={profile} request={request} answers={answers} writable={writable} online={online} onRefetch={onRefetch} />
      )}
    </Drawer>
  );
}

function CodeBody({ code, email, noEmail }: { code: CodeStep; email: string | null; noEmail: boolean }) {
  const { t } = useLanguage();
  const tp = useTp();
  const error = code.error;
  return (
    <div className="hp-asked-code">
      <h3>{t('hosted.asked.confirmTitle')}</h3>
      {noEmail ? (
        <p role="alert">{t('hosted.asked.useLink')}</p>
      ) : (
        <>
          <bdi className="hp-asked-email" dir="ltr">
            {email}
          </bdi>
          {code.sent && (
            <label className="hp-asked-codefield">
              {t('hosted.asked.code')}
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                dir="ltr"
                autoFocus
                value={code.code}
                aria-invalid={error ? true : undefined}
                onChange={(event) => code.setCode(event.target.value.replace(/\D/g, ''))}
                onKeyDown={(event) => event.key === 'Enter' && void code.confirm()}
              />
            </label>
          )}
          {error && (
            <p className="hp-asked-error" role="alert">
              {error.kind === 'wrong'
                ? tp('hosted.signInCode.wrong', error.triesLeft)
                : t(error.kind === 'dead' ? 'hosted.signInCode.tooMany' : error.kind === 'expired' ? 'hosted.signInCode.expired' : 'hosted.asked.notSent')}
            </p>
          )}
          {code.sent &&
            (code.over || code.seconds === 0 ? (
              <button type="button" className="hp-asked-link press" onClick={() => void code.send()}>
                {t('hosted.signInCode.resend')}
              </button>
            ) : (
              <span className="hp-asked-wait">{tp('hosted.signInCode.resendIn', code.seconds)}</span>
            ))}
        </>
      )}
    </div>
  );
}

interface DocumentsProps {
  profile: HostedProfile;
  request: OwnRequest;
  answers: AskedAnswers;
  writable: boolean;
  online: boolean;
  onRefetch: () => void;
}

function Documents({ profile, request, answers, writable, online, onRefetch }: DocumentsProps) {
  const { t, language } = useLanguage();
  const title = useDocTitle();
  const narrow = useMediaQuery(NARROW);
  const open = isOpen(request);
  const live = open && writable;
  const [picked, setPicked] = useState<string | null>(null);
  const current = request.documents.find((doc) => doc.id === picked) ?? request.documents.find((doc) => docState(doc) === 'sentBack') ?? request.documents.find((doc) => needsSending(doc) || docState(doc) === 'toSign') ?? request.documents[0];
  const banner = !online ? 'offline' : request.status === 'DECLINED' ? 'declined' : request.status === 'CANCELLED' ? 'cancelled' : request.status === 'COMPLETED' ? 'allIn' : null;
  // A declined request shows only what did arrive.
  const tagged = (doc: OwnDocument) => request.status !== 'DECLINED' || ['received', 'signed'].includes(docState(doc));

  const action = (doc: OwnDocument, wide: boolean) => {
    if (doc.kind === 'SIGN') return <SignAction profileId={profile.id} request={request} doc={doc} canAct={live && online} onFailed={onRefetch} />;
    if (!live || (!needsSending(doc) && !answers.held.has(doc.id))) return null;
    return (
      <ChooseFile
        doc={doc}
        wide={wide}
        held={answers.held.get(doc.id)}
        disabled={!online}
        onFiles={(files) => void answers.choose(doc.id, files)}
        onRetry={() => answers.retry(doc.id)}
        onConfirm={answers.openCode}
        onRemove={() => answers.remove(doc.id)}
      />
    );
  };
  const tag = (doc: OwnDocument) => tagged(doc) && <DocTag doc={doc} held={answers.held.get(doc.id)} />;
  const flash = (doc: OwnDocument) => (answers.landed.has(doc.id) ? ' hp-row-flash' : '');

  return (
    <>
      {!writable && open && (
        <div className="hp-asked-banner" role="note">
          <b>{t('hosted.asked.readOnly')}</b>
          <span>{t('hosted.asked.useLink')}</span>
        </div>
      )}
      {banner && (
        <p className="hp-asked-banner" role="status">
          {t(`hosted.asked.${banner}`)}
        </p>
      )}
      {open && request.dueOn && (
        <p className="hp-asked-due">
          {request.overdue && <b>{t('hosted.asked.late')} · </b>}
          {t('hosted.asked.due', { date: shortDay(`${request.dueOn}T12:00:00`, language) })}
        </p>
      )}
      {narrow ? (
        request.documents.map((doc) => (
          <section key={doc.id} className={`hp-asked-card${flash(doc)}`} aria-label={title(doc)}>
            <div className="hp-asked-head">
              <b>{title(doc)}</b>
              {tag(doc)}
            </div>
            {open && <DocNotes doc={doc} note={answers.notes.get(doc.id)} />}
            {action(doc, false)}
          </section>
        ))
      ) : (
        <div className="hp-asked-two">
          <div className="hp-asked-list">
            {request.documents.map((doc) => (
              <button key={doc.id} type="button" className={`hp-asked-pick press${flash(doc)}`} aria-current={doc.id === current?.id || undefined} onClick={() => setPicked(doc.id)}>
                <span>{title(doc)}</span>
                {tag(doc)}
              </button>
            ))}
          </div>
          {current && (
            <div className="hp-asked-pane" key={current.id}>
              <b>{title(current)}</b>
              {open && <DocNotes doc={current} note={answers.notes.get(current.id)} />}
              {/* Nothing to do with it: where it stands, as the drawing has it. */}
              {action(current, true) ?? tag(current)}
            </div>
          )}
        </div>
      )}
    </>
  );
}
