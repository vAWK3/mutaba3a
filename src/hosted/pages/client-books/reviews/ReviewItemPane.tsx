import { useEffect, useId, useRef, useState } from 'react';
import { ErrorIcon, ExternalLinkIcon, FileIcon, InfoIcon, LockIcon, OfflineIcon } from '../../../../components/icons/generated';
import { Button } from '../../../../components/ui/Button';
import { Input, Textarea } from '../../../../components/ui/Input';
import { useLanguage, useT } from '../../../../lib/i18n/core';
import { ApiError } from '../../../api/client';
import { Empty, QueryView } from '../../../components/QueryView';
import { useToast } from '../../../components/Toast';
import { useOnline } from '../../../data/useOnline';
import { formatInstant, formatInstantTime, formatSize } from '../../../format/dates';
import { useMe } from '../../../session/me';
import { ReplyComposer } from '../../../support/ReplyComposer';
import {
  bylinePreview,
  KIND_KEY,
  canSendAnswer,
  lastDecision,
  latestVersion,
  liveDecisions,
  loadDraft,
  meetingAnswer,
  noteOnVersion,
  saveDraft,
  textIn,
  type ReviewDraft,
} from '../../../reviews/reviewRules';
import type { DecisionRequest, ReviewDecision, ReviewDetail, ReviewLocale, ReviewOutcome, ReviewVersion } from '../../../reviews/reviewsApi';
import { trackReviewDesk, useDecide, useMarkSeen, usePutReviewerProfile, useReviewItem, useReviewNote, useReviewerProfile, useWithdraw } from '../../../reviews/useReviews';
import '../../../support/support.css';

/**
 * MUT-2270 (epic MUT-2250, ux.md R2–R8): one review item in the pane. A question takes an option and/or text; content is
 * approved or sent back with a note; a meeting answer is confirmed or corrected. Every decision gets a 6 s Undo. The
 * version on screen is the one decided: a newer one shows a banner, and the server refuses a stale one (409).
 */
export function ReviewItemPane({ id, onDecided, onUndone }: { id: string; onDecided: (id: string) => void; onUndone: (id: string) => void }) {
  const t = useT();
  const item = useReviewItem(id);
  return (
    <QueryView queries={[item]} data={item.data} notFound={<Empty title={t('hosted.reviews.allDone')} />}>
      {(detail) => <ItemView key={detail.id} detail={detail} onDecided={onDecided} onUndone={onUndone} refetch={() => void item.refetch()} />}
    </QueryView>
  );
}

const lang = (language: string): ReviewLocale => (language === 'ar' || language === 'en' ? language : 'he');
type Mode = 'idle' | 'note' | 'correct' | 'changes' | 'name';
type Failure = 'offline' | 'send' | null;

function ItemView({ detail, onDecided, onUndone, refetch }: { detail: ReviewDetail; onDecided: (id: string) => void; onUndone: (id: string) => void; refetch: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const online = useOnline();
  const showToast = useToast();
  const decide = useDecide(detail.id);
  const withdraw = useWithdraw(detail.id);
  const seen = useMarkSeen();
  const latest = latestVersion(detail);
  const [shownId, setShownId] = useState<string | null>(latest?.id ?? null);
  const shown = detail.versions.find((v) => v.id === shownId) ?? latest;
  const newer = latest && shown && latest.id !== shown.id ? latest : null;
  const meeting = meetingAnswer(detail);
  const open = detail.status === 'open' || detail.status === 'to_confirm';
  const [draft, setDraftState] = useState<ReviewDraft>(() => loadDraft(detail.id) ?? { optionKey: null, other: false, text: '' });
  const [mode, setMode] = useState<Mode>(() => (draft.text && !draft.other ? 'note' : 'idle'));
  const [failure, setFailure] = useState<Failure>(null);
  const key = useRef<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    trackReviewDesk('review_desk_item_opened', { kind: detail.kind, state: detail.status });
    if (open) seen.mutate(detail.id);
  }, [detail.id, detail.kind, detail.status, open, seen]);

  const setDraft = (next: ReviewDraft) => {
    setDraftState(next);
    saveDraft(detail.id, next);
  };

  const send = async (body: Omit<DecisionRequest, 'versionId'>, after: (outcome: ReviewOutcome) => void) => {
    if (!shown || decide.isPending) return;
    key.current ??= crypto.randomUUID();
    setFailure(null);
    try {
      const result = await decide.mutateAsync({ body: { ...body, versionId: shown.id }, idempotencyKey: key.current });
      key.current = null;
      saveDraft(detail.id, null);
      after(body.outcome);
      const made = liveDecisions(result).at(-1);
      showToast(t(TOAST[body.outcome]), {
        tone: 'info',
        motion: 'undo',
        action: made
          ? {
              label: t('hosted.reviews.undo'),
              onAction: () =>
                withdraw.mutate(made.id, {
                  onSuccess: () => {
                    trackReviewDesk('review_decision_undone', { outcome: body.outcome });
                    onUndone(detail.id);
                  },
                }),
            }
          : undefined,
      });
      onDecided(detail.id);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NETWORK') setFailure('offline');
      else if (error instanceof ApiError && error.code === 'REVIEWER_NAME_REQUIRED') setMode('name');
      else if (error instanceof ApiError && error.status === 409) {
        key.current = null;
        refetch();
      } else setFailure('send');
    }
  };

  const sent = shown?.sentAt ? formatInstant(shown.sentAt, language) : null;
  return (
    <article className="hp-review-item" aria-labelledby="hp-review-title">
      <header className="hp-review-head">
        <h2 id="hp-review-title">{textIn(detail.title, l)}</h2>
        <p className="hp-review-meta">
          {[t(KIND_KEY[detail.contentKind ?? 'question']), detail.kind === 'content' && shown ? t('hosted.reviews.version', { n: shown.n }) : null, sent ? t('hosted.reviews.sentOn', { date: sent }) : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </header>

      {detail.status === 'closed' && (
        <div className="hp-banner hp-banner-info" role="status">
          <InfoIcon className="hp-banner-icon" />
          <span>{t('hosted.reviews.closedBy')}</span>
        </div>
      )}
      {newer && detail.status !== 'closed' && (
        <div className="hp-banner hp-banner-warning" role="status">
          <InfoIcon className="hp-banner-icon" />
          <span>{t('hosted.reviews.newer', { n: newer.n })}</span>
          <button type="button" className="hp-link-button" onClick={() => setShownId(newer.id)}>
            {t('hosted.reviews.show')}
          </button>
        </div>
      )}
      {(!online || failure === 'offline') && open && (
        <div className="hp-banner hp-banner-warning" role="status">
          <OfflineIcon className="hp-banner-icon" />
          <span>{t('hosted.reviews.offline')}</span>
        </div>
      )}
      {failure === 'send' && online && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.reviews.sendFailed')}</span>
        </div>
      )}

      {shown && <VersionBody detail={detail} version={shown} l={l} />}

      {open && detail.status === 'to_confirm' && meeting && !newer && (
        <MeetingAnswer detail={detail} meeting={meeting} l={l} mode={mode} setMode={setMode} busy={decide.isPending} retry={failure !== null} send={send} />
      )}
      {open && detail.status === 'open' && detail.kind === 'question' && !newer && (
        <QuestionForm detail={detail} l={l} draft={draft} setDraft={setDraft} mode={mode} setMode={setMode} busy={decide.isPending} retry={failure !== null} send={send} />
      )}
      {open && detail.status === 'open' && detail.kind === 'content' && shown && !newer && (
        <ContentActions version={shown} mode={mode} setMode={setMode} busy={decide.isPending} retry={failure !== null} send={send} />
      )}
      {!open && <HistoryLine detail={detail} l={l} />}

      <Notes detail={detail} />
    </article>
  );
}

const TOAST: Record<ReviewOutcome, string> = {
  answered: 'hosted.reviews.toastAnswered',
  corrected: 'hosted.reviews.toastConfirmed',
  confirmed: 'hosted.reviews.toastConfirmed',
  approved: 'hosted.reviews.toastApproved',
  changes_asked: 'hosted.reviews.toastChanges',
};

function VersionBody({ detail, version, l }: { detail: ReviewDetail; version: ReviewVersion; l: ReviewLocale }) {
  const t = useT();
  const { language } = useLanguage();
  const [showPrev, setShowPrev] = useState(false);
  const prev = detail.versions.find((v) => v.n === version.n - 1) ?? null;
  const prevNote = prev ? noteOnVersion(detail, prev.id) : null;
  return (
    <section className="hp-review-body">
      {version.n > 1 && version.whatChanged && (
        <p className="hp-review-changed">
          <strong>{t('hosted.reviews.changedIn', { n: version.n })}</strong> {textIn(version.whatChanged, l)}
        </p>
      )}
      <div className={detail.kind === 'content' ? 'hp-review-page' : 'hp-review-question'}>{textIn(version.body, l)}</div>
      {detail.contextUrl && (
        <a className="hp-link-button hp-review-link" href={detail.contextUrl} target="_blank" rel="noopener noreferrer">
          <ExternalLinkIcon aria-hidden="true" />
          {t('hosted.reviews.openPage')}
          <span className="sr-only">{t('common.opensInNewTab')}</span>
        </a>
      )}
      {version.files.length > 0 && (
        <ul className="hp-review-files" aria-label={t('hosted.reviews.files')}>
          {version.files.map((f) => (
            <li key={f.sha256}>
              <FileIcon aria-hidden="true" />
              <span>{f.name}</span>
              <span className="hp-review-meta">{formatSize(f.sizeBytes, language)}</span>
            </li>
          ))}
        </ul>
      )}
      {prev && (
        <>
          <button type="button" className="hp-link-button" aria-expanded={showPrev} onClick={() => setShowPrev((s) => !s)}>
            {t(showPrev ? 'hosted.reviews.hideVersion' : 'hosted.reviews.showVersion', { n: prev.n })}
          </button>
          {showPrev && (
            <div className="hp-review-prev">
              <div className="hp-review-page">{textIn(prev.body, l)}</div>
              {prevNote && (
                <p>
                  <strong>{t('hosted.reviews.yourNoteOn', { n: prev.n })}</strong> {prevNote}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

type Send = (body: Omit<DecisionRequest, 'versionId'>, after: (outcome: ReviewOutcome) => void) => Promise<void>;

function QuestionForm({ detail, l, draft, setDraft, mode, setMode, busy, retry, send }: { detail: ReviewDetail; l: ReviewLocale; draft: ReviewDraft; setDraft: (d: ReviewDraft) => void; mode: Mode; setMode: (m: Mode) => void; busy: boolean; retry: boolean; send: Send }) {
  const t = useT();
  const name = useId();
  const hasOptions = detail.options.length > 0;
  const showText = !hasOptions || draft.other || mode === 'note';
  const ready = canSendAnswer({ hasOptions, optionKey: draft.optionKey, other: draft.other, text: draft.text });
  return (
    <form
      className="hp-review-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        const via = draft.optionKey && !draft.other ? 'options' : 'text';
        void send({ outcome: 'answered', optionKey: draft.other ? null : draft.optionKey, text: draft.text.trim() || null }, () => trackReviewDesk('review_answered', { via }));
      }}
    >
      {hasOptions && (
        <fieldset className="hp-review-options">
          <legend className="sr-only">{textIn(detail.title, l)}</legend>
          {detail.options.map((o) => (
            <label key={o.key} className="hp-radio hp-review-option">
              <input type="radio" name={name} checked={!draft.other && draft.optionKey === o.key} onChange={() => setDraft({ ...draft, optionKey: o.key, other: false })} />
              <span>{textIn(o.label, l)}</span>
            </label>
          ))}
          <label className="hp-radio hp-review-option">
            <input type="radio" name={name} checked={draft.other} onChange={() => setDraft({ ...draft, optionKey: null, other: true })} />
            <span>{t('hosted.reviews.other')}</span>
          </label>
        </fieldset>
      )}
      {showText ? (
        <Textarea label={draft.other || !hasOptions ? t('hosted.reviews.yourAnswer') : t('hosted.reviews.addNote')} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={4} />
      ) : (
        <button type="button" className="hp-link-button" onClick={() => setMode('note')}>
          {t('hosted.reviews.addNote')}
        </button>
      )}
      <div className="hp-review-actions">
        <Button type="submit" variant="primary" disabled={!ready} isLoading={busy}>
          {retry ? t('hosted.reviews.tryAgain') : t('hosted.reviews.sendAnswer')}
        </Button>
      </div>
    </form>
  );
}

function recordedText(detail: ReviewDetail, d: ReviewDecision, l: ReviewLocale): string {
  const option = d.optionKey ? detail.options.find((o) => o.key === d.optionKey) : null;
  return [option ? textIn(option.label, l) : null, d.text].filter(Boolean).join('\n');
}

function MeetingAnswer({ detail, meeting, l, mode, setMode, busy, retry, send }: { detail: ReviewDetail; meeting: ReviewDecision; l: ReviewLocale; mode: Mode; setMode: (m: Mode) => void; busy: boolean; retry: boolean; send: Send }) {
  const t = useT();
  const { language } = useLanguage();
  const recorded = recordedText(detail, meeting, l);
  const [text, setText] = useState(recorded);
  const date = meeting.saidOn ? formatInstant(`${meeting.saidOn}T12:00:00Z`, language) : formatInstant(meeting.at, language);
  return (
    <section className="hp-review-form">
      <figure className="hp-review-quote">
        <figcaption>{t('hosted.reviews.fromMeeting', { date })}</figcaption>
        <blockquote>{recorded}</blockquote>
      </figure>
      {mode === 'correct' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            void send({ outcome: 'corrected', optionKey: null, text: text.trim() }, () => trackReviewDesk('review_confirmed', { corrected: true }));
          }}
        >
          <Textarea label={t('hosted.reviews.yourAnswer')} value={text} onChange={(e) => setText(e.target.value)} rows={4} autoFocus />
          <div className="hp-review-actions">
            <Button type="submit" variant="primary" disabled={!text.trim()} isLoading={busy}>
              {retry ? t('hosted.reviews.tryAgain') : t('hosted.reviews.sendCorrection')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="hp-review-actions">
          <Button variant="primary" isLoading={busy} onClick={() => void send({ outcome: 'confirmed' }, () => trackReviewDesk('review_confirmed', { corrected: false }))}>
            {retry ? t('hosted.reviews.tryAgain') : t('hosted.reviews.confirm')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => setMode('correct')}>
            {t('hosted.reviews.correct')}
          </Button>
        </div>
      )}
    </section>
  );
}

function ContentActions({ version, mode, setMode, busy, retry, send }: { version: ReviewVersion; mode: Mode; setMode: (m: Mode) => void; busy: boolean; retry: boolean; send: Send }) {
  const t = useT();
  const profile = useReviewerProfile();
  const [note, setNote] = useState('');
  const first = profile.data ? profile.data.consentedAt === null : false;
  const approve = () => void send({ outcome: 'approved' }, () => trackReviewDesk('review_approved', { version: version.n, first }));
  if (mode === 'name') return <NameStep onSaved={approve} busy={busy} />;
  if (mode === 'changes') {
    return (
      <form
        className="hp-review-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          void send({ outcome: 'changes_asked', text: note.trim() }, () => trackReviewDesk('review_changes_asked', { version: version.n }));
        }}
      >
        <Textarea label={t('hosted.reviews.whatChange')} value={note} onChange={(e) => setNote(e.target.value)} rows={4} required autoFocus />
        <div className="hp-review-actions">
          <Button type="submit" variant="primary" disabled={!note.trim()} isLoading={busy}>
            {retry ? t('hosted.reviews.tryAgain') : t('hosted.reviews.send')}
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="hp-review-actions">
      <Button variant="primary" isLoading={busy} disabled={profile.isPending} onClick={() => (first ? setMode('name') : approve())}>
        {retry ? t('hosted.reviews.tryAgain') : t('hosted.reviews.approveVersion', { n: version.n })}
      </Button>
      <Button variant="secondary" disabled={busy} onClick={() => setMode('changes')}>
        {t('hosted.reviews.askChanges')}
      </Button>
    </div>
  );
}

/** First approval ever (Basel, 2026-12-18): the name and professional title shown on the page, with the byline as it will read. */
export function NameStep({ onSaved, busy, submitLabel }: { onSaved: () => void; busy: boolean; submitLabel?: string }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const me = useMe();
  const profile = useReviewerProfile();
  const put = usePutReviewerProfile();
  const [name, setName] = useState(() => profile.data?.names[l] ?? me.user.displayName ?? '');
  const [title, setTitle] = useState(() => profile.data?.titles[l] ?? '');
  const today = formatInstant(new Date().toISOString(), language);
  const preview = bylinePreview(t('hosted.reviews.byline'), name, title, today, t('hosted.reviews.nameTitleSep'));
  return (
    <form
      className="hp-review-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        put.mutate(
          { names: { ...(profile.data?.names ?? {}), [l]: name.trim() }, titles: title.trim() ? { ...(profile.data?.titles ?? {}), [l]: title.trim() } : null },
          { onSuccess: onSaved },
        );
      }}
    >
      <h3>{t('hosted.reviews.nameTitle')}</h3>
      <Input id="hp-review-name" label={t('hosted.reviews.nameField')} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
      <Input id="hp-review-title-field" label={t('hosted.reviews.professionalTitle')} value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="organization-title" />
      <p className="hp-review-byline" aria-live="polite">
        {preview}
      </p>
      {put.isError && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.reviews.sendFailed')}</span>
        </div>
      )}
      <div className="hp-review-actions">
        <Button type="submit" variant="primary" disabled={!name.trim()} isLoading={busy || put.isPending}>
          {submitLabel ?? t('hosted.reviews.approveName')}
        </Button>
      </div>
    </form>
  );
}

function HistoryLine({ detail, l }: { detail: ReviewDetail; l: ReviewLocale }) {
  const t = useT();
  const { language } = useLanguage();
  const d = lastDecision(detail);
  if (!d) return null;
  const when = formatInstantTime(d.at, language);
  const line =
    d.outcome === 'approved'
      ? t('hosted.reviews.approvedOn', { n: d.versionN, date: when })
      : d.outcome === 'changes_asked'
        ? t('hosted.reviews.changesOn', { date: when })
        : d.outcome === 'confirmed'
          ? t('hosted.reviews.confirmedOn', { date: when })
          : t('hosted.reviews.answeredOn', { date: when });
  const said = d.outcome === 'confirmed' ? recordedText(detail, meetingOf(detail, d) ?? d, l) : recordedText(detail, d, l);
  const who = d.reviewer ? [textIn(d.reviewer.names, l), textIn(d.reviewer.titles, l)].filter(Boolean).join(t('hosted.reviews.nameTitleSep')) : '';
  return (
    <section className="hp-review-history">
      <p className="hp-review-meta">
        {line}
        {d.outcome === 'approved' && (
          <span className="hp-review-locked">
            {' · '}
            <LockIcon aria-hidden="true" /> {t('hosted.reviews.locked')}
          </span>
        )}
      </p>
      {said && <blockquote className="hp-review-quote">{said}</blockquote>}
      {d.outcome === 'approved' && who && <p className="hp-review-byline">{bylinePreview(t('hosted.reviews.byline'), who, '', formatInstant(d.at, language), '')}</p>}
    </section>
  );
}

/** A confirmation's own text is the meeting answer it confirmed. */
function meetingOf(detail: ReviewDetail, confirmation: ReviewDecision): ReviewDecision | null {
  return liveDecisions(detail).filter((x) => x.versionId === confirmation.versionId && x.source === 'meeting' && x.at <= confirmation.at).at(-1) ?? null;
}

function Notes({ detail }: { detail: ReviewDetail }) {
  const t = useT();
  const { language } = useLanguage();
  const note = useReviewNote(detail.id);
  return (
    <section className="hp-review-notes" aria-label={t('hosted.reviews.notes')}>
      <h3>{t('hosted.reviews.notes')}</h3>
      {detail.notes.length > 0 && (
        <ol className="hp-support-thread">
          {detail.notes.map((n) => (
            <li key={n.id} className={`hp-support-bubble ${n.mine ? 'hp-support-bubble--you' : 'hp-support-bubble--team'}`}>
              <span className="hp-support-bubble-by">{[n.mine ? null : (n.authorName ?? t('hosted.reviews.fromMtb3a')), formatInstantTime(n.at, language)].filter(Boolean).join(' · ')}</span>
              {n.body}
            </li>
          ))}
        </ol>
      )}
      {detail.status !== 'closed' && <ReplyComposer label={t('hosted.reviews.writeNote')} send={async (body, idempotencyKey) => {
            await note.mutateAsync({ body, idempotencyKey });
          }} />}
    </section>
  );
}
