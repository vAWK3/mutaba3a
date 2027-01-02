import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { conversationsApi, type ThreadRef } from '../conversations/conversationsApi';
import { planPick } from '../conversations/conversationFiles';
import { clockOf, noteQuiet, ThreadBubble } from '../conversations/ThreadBubble';
import { useSendErrorText } from '../conversations/useAttachFlow';
import { putWithProgress } from '../data/receiptUpload';
import { useWriteGate } from '../session/me';
import { formatDay } from '../format/dates';
import { ReplyComposer } from '../support/ReplyComposer';
import { inquiriesApi } from './inquiriesApi';
import { reasonEvent, reasonKey, reasonsFor, type InquiryReason, type InquirySubject, type InquiryThread, type SubjectFacts } from './inquiryRules';
import { recordInquiriesKey, trackInquiry, useInquiriesOn, useInquiryChanged, useRecordInquiries, type InquiryPlace, type InquirySide } from './useInquiries';
import '../support/support.css';
import './inquiries.css';

/**
 * MUT-1564 (accountant) and MUT-2439 (client), layout A: the question is a section of the record's own pane. The
 * accountant asks with a reason chip and a line, adds a reason, replies and closes; the owner answers with a line, one file
 * (also added as the receipt, on by default for a missing one) or «ليس عندي إيصال». Answered or closed, it folds to one line.
 */
export interface RecordQuestionSectionProps {
  side: InquirySide;
  profileId: string;
  subject: InquirySubject | null;
  facts: SubjectFacts;
  place: InquiryPlace;
  /** Books check: the chip its rule chose; the composer opens at once. */
  startWith?: InquiryReason | null;
}

export function RecordQuestionSection({ side, profileId, subject, facts, place, startWith }: RecordQuestionSectionProps) {
  const t = useT();
  const on = useInquiriesOn();
  const list = useRecordInquiries(side, profileId, subject);
  if (!on || !subject || !list.data) return null;
  const open = list.data.find((thread) => thread.inquiry?.state !== 'closed');
  const closed = list.data.filter((thread) => thread.inquiry?.state === 'closed');
  if (side === 'client' && list.data.length === 0) return null;
  return (
    <section className="hp-inquiry" aria-label={t(side === 'client' ? 'hosted.inquiry.fromAccountant' : 'hosted.inquiry.toClient')} data-testid="record-question">
      {closed.map((thread) => (
        <Folded key={thread.id} thread={thread} side={side} profileId={profileId} facts={facts} />
      ))}
      {open ? (
        <Question key={open.id} thread={open} side={side} profileId={profileId} subject={subject} facts={facts} place={place} />
      ) : (
        side === 'accountant' && <Ask profileId={profileId} subject={subject} facts={facts} place={place} startWith={startWith} />
      )}
    </section>
  );
}

const refOf = (side: InquirySide, profileId: string, threadId: string): ThreadRef => (side === 'client' ? { side, threadId } : { side, profileId, threadId });

function Bubbles({ thread, side, profileId, facts }: { thread: InquiryThread; side: InquirySide; profileId: string; facts: SubjectFacts }) {
  const [first] = useState(() => new Set(thread.messages.map((message) => message.id)));
  return (
    <div className="hp-support-thread" data-testid="inquiry-thread">
      {thread.messages.map((message) => (
        <ThreadBubble key={message.id} message={message} fresh={!first.has(message.id)} thread={refOf(side, profileId, thread.id)} facts={facts} />
      ))}
    </div>
  );
}

/** «سؤال · مغلق · 24 كانون الأول», or the owner's «سؤال · تم الرد · 08:47», with Show. */
function Folded({ thread, side, profileId, facts, children }: { thread: InquiryThread; side: InquirySide; profileId: string; facts: SubjectFacts; children?: React.ReactNode }) {
  const { t, language } = useLanguage();
  const [shown, setShown] = useState(false);
  const closedAt = thread.inquiry?.closedAt;
  return (
    <div className="hp-inquiry-folded">
      <p className="hp-inquiry-line" data-testid="inquiry-folded">
        <span>{closedAt ? t('hosted.inquiry.closedLine', { date: formatDay(closedAt.slice(0, 10), language) }) : t('hosted.inquiry.answeredLine', { time: clockOf(thread.lastMessageAt, language) })}</span>
        <button type="button" className="hp-link-button" aria-expanded={shown} onClick={() => setShown((value) => !value)}>
          {t(shown ? 'hosted.inquiry.hide' : 'hosted.inquiry.show')}
        </button>
      </p>
      {shown && (
        <>
          <Bubbles thread={thread} side={side} profileId={profileId} facts={facts} />
          {children}
        </>
      )}
    </div>
  );
}

function Question({ thread, side, profileId, subject, facts, place }: { thread: InquiryThread; side: InquirySide; profileId: string; subject: InquirySubject; facts: SubjectFacts; place: InquiryPlace }) {
  const t = useT();
  const changed = useInquiryChanged(profileId);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<'no' | 'busy' | 'failed'>('no');
  const [blocked, setBlocked] = useState(false);
  const key = recordInquiriesKey(side, profileId, subject);
  const describe = useInquiryError(key, () => setBlocked(true), changed);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    trackInquiry('document_inquiry_opened', { side, place });
    if (!thread.unread) return;
    void (side === 'client' ? conversationsApi.seen(thread.id) : conversationsApi.seenAsAccountant(profileId, thread.id)).then(() => changed()).catch(() => undefined);
  });

  const answered = thread.inquiry?.state === 'answered';
  if (side === 'client') {
    const reply = thread.state === 'ended' ? <p className="hp-support-system">{t('hosted.conv.ended')}</p> : <ClientReply thread={thread} profileId={profileId} facts={facts} describe={describe} onSent={changed} />;
    if (answered) return <Folded thread={thread} side={side} profileId={profileId} facts={facts}>{reply}</Folded>;
    return (
      <>
        <h3 className="hp-inquiry-title">{t('hosted.inquiry.fromAccountant')}</h3>
        <Bubbles thread={thread} side={side} profileId={profileId} facts={facts} />
        {reply}
      </>
    );
  }

  const close = async () => {
    setClosing('busy');
    try {
      await inquiriesApi.close(profileId, thread.id);
      trackInquiry('document_inquiry_closed', { answered });
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'INQUIRY_CLOSED')) return setClosing('failed');
    }
    changed();
  };
  return (
    <>
      <h3 className="hp-inquiry-title">{t('hosted.inquiry.toClient')}</h3>
      <Bubbles thread={thread} side={side} profileId={profileId} facts={facts} />
      {closing === 'failed' && <p className="hp-field-error" role="alert">{t('hosted.support.err.send')}</p>}
      {blocked || thread.blocked ? (
        <p className="hp-support-replyby">{t('hosted.conv.notReaching')}</p>
      ) : adding ? (
        <Composer profileId={profileId} subject={subject} facts={facts} place={place} onDone={() => setAdding(false)} />
      ) : (
        <ReplyComposer
          label={t('hosted.support.thread.reply')}
          describe={describe}
          attach={
            <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
              {t('hosted.inquiry.reasonButton')}
            </Button>
          }
          send={async (body, idempotencyKey) => {
            const answer = await conversationsApi.writeAsAccountant(profileId, thread.id, body, idempotencyKey);
            noteQuiet(answer.message.id, answer.deferredUntil);
            trackInquiry('document_inquiry_replied', { side, has_file: false, filed_as_receipt: false, quick: 'none' });
            changed();
          }}
        />
      )}
      <Button type="button" variant={answered ? 'primary' : 'secondary'} onClick={() => void close()} isLoading={closing === 'busy'} keepLabelWhileLoading>
        {t('hosted.inquiry.close')}
      </Button>
    </>
  );
}

/** The failure line both sides share: closed meanwhile, the month's limit, a block, a rate. */
function useInquiryError(key: readonly unknown[], onBlocked: () => void, onClosed: () => void) {
  const t = useT();
  const base = useSendErrorText({ conversationKey: key, onBlocked });
  return (error: unknown): string | null => {
    if (error instanceof ApiError && error.code === 'INQUIRY_CLOSED') {
      onClosed();
      return t('hosted.inquiry.closedNow');
    }
    if (error instanceof ApiError && error.code === 'PLAN_LIMIT') {
      const { used, cap } = (error.details ?? {}) as { used?: number; cap?: number };
      return t('hosted.msg.send.limit', { n: String(used ?? cap ?? ''), cap: String(cap ?? '') });
    }
    return base(error);
  };
}

/** The ask button, then the composer in its place (Escape or Cancel puts the button back). */
function Ask({ profileId, subject, facts, place, startWith }: { profileId: string; subject: InquirySubject; facts: SubjectFacts; place: InquiryPlace; startWith?: InquiryReason | null | undefined }) {
  const t = useT();
  const [open, setOpen] = useState(startWith !== undefined);
  if (open) return <Composer profileId={profileId} subject={subject} facts={facts} place={place} startWith={startWith} title onDone={() => setOpen(false)} />;
  return (
    <Button type="button" variant="secondary" onClick={() => setOpen(true)} data-testid="ask-client">
      {t('hosted.inquiry.toClient')}
    </Button>
  );
}

function Composer({ profileId, subject, facts, place, startWith, title = false, onDone }: { profileId: string; subject: InquirySubject; facts: SubjectFacts; place: InquiryPlace; startWith?: InquiryReason | null | undefined; title?: boolean; onDone: () => void }) {
  const t = useT();
  const lineId = useId();
  const changed = useInquiryChanged(profileId);
  const [reason, setReason] = useState<InquiryReason | null>(startWith ?? null);
  const [line, setLine] = useState('');
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const describe = useInquiryError(recordInquiriesKey('accountant', profileId, subject), () => setBlocked(true), changed);
  const attempt = useRef<string | null>(null);
  const tracked = useRef(false);
  useEffect(() => {
    if (tracked.current) return;
    tracked.current = true;
    trackInquiry('document_inquiry_composer_opened', { place });
  }, [place]);

  const send = async () => {
    attempt.current ??= crypto.randomUUID();
    setSending(true);
    setFailure(null);
    const reasons = reason ? [reason] : [];
    try {
      const answer = await inquiriesApi.ask(profileId, subject, reasons, line.trim(), attempt.current);
      noteQuiet(answer.message.id, answer.deferredUntil);
      trackInquiry('document_inquiry_sent', { reason: reasonEvent(reasons), has_line: line.trim() !== '', place });
      changed();
      onDone();
    } catch (error) {
      setFailure(describe(error) ?? t(error instanceof ApiError && error.code === 'NETWORK' ? 'hosted.support.err.offline' : 'hosted.msg.send.failed'));
    } finally {
      setSending(false);
    }
  };
  if (blocked) return <p className="hp-support-replyby">{t('hosted.conv.notReaching')}</p>;
  return (
    <div
      className="hp-inquiry-composer"
      data-testid="inquiry-composer"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // The record's drawer stays: Escape here only puts the composer away.
        event.stopPropagation();
        onDone();
      }}
    >
      {title && <h3 className="hp-inquiry-title">{t('hosted.inquiry.toClient')}</h3>}
      <div className="hp-inquiry-chips" role="group" aria-label={t('hosted.inquiry.reasonButton')}>
        {reasonsFor(facts).map((value) => (
          <button
            key={value}
            type="button"
            className="hp-chip"
            aria-pressed={reason === value}
            onClick={() => {
              setReason(reason === value ? null : value);
              attempt.current = null;
            }}
          >
            {t(reasonKey(value, facts))}
          </button>
        ))}
      </div>
      <label htmlFor={lineId} className="sr-only">
        {t('hosted.inquiry.line')}
      </label>
      <input
        id={lineId}
        className="input"
        dir="auto"
        maxLength={2000}
        placeholder={t('hosted.inquiry.line')}
        value={line}
        onChange={(event) => {
          setLine(event.target.value);
          attempt.current = null;
        }}
      />
      {failure && <p className="hp-field-error" role="alert">{failure}</p>}
      <div className="drawer-footer-right">
        <Button type="button" variant="secondary" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="button" onClick={() => void send()} disabled={(!reason && !line.trim()) || sending} isLoading={sending} keepLabelWhileLoading>
          {t('hosted.support.ask.send')}
        </Button>
      </div>
    </div>
  );
}

const ACCEPT = 'application/pdf,image/jpeg,image/png';

function ClientReply({ thread, profileId, facts, describe, onSent }: { thread: InquiryThread; profileId: string; facts: SubjectFacts; describe: (error: unknown) => string | null; onSent: (receiptFiled?: boolean) => void }) {
  const t = useT();
  const lineId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [line, setLine] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [asReceipt, setAsReceipt] = useState(true);
  const [busy, setBusy] = useState<'reply' | 'quick' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = useRef<string | null>(null);
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  const missing = thread.inquiry?.reasons.includes('missing_receipt') === true;
  // MUT-2869: an unpaid business answers, and its expense takes no receipt.
  const { writable } = useWriteGate();
  const receiptOffered = writable && file !== null && missing && facts.expense && thread.inquiry?.subject.exists === true;
  const renew = () => {
    attempt.current = null;
    setProblem(null);
  };

  /** A file already up stays up for the retry. */
  const upload = async (picked: File): Promise<string> => {
    if (uploaded.current?.file === picked) return uploaded.current.id;
    const ref: ThreadRef = { side: 'client', threadId: thread.id };
    const started = await conversationsApi.startFile(ref, { filename: picked.name, mimeType: picked.type as 'application/pdf' | 'image/jpeg' | 'image/png', sizeBytes: picked.size });
    await putWithProgress(started.upload.url, started.upload.headers, picked, () => undefined);
    const ready = await conversationsApi.completeFile(ref, started.file!.id);
    uploaded.current = { file: picked, id: ready.id };
    return ready.id;
  };

  const send = async (quick: boolean) => {
    attempt.current ??= crypto.randomUUID();
    setBusy(quick ? 'quick' : 'reply');
    setProblem(null);
    try {
      const fileId = !quick && file ? await upload(file) : undefined;
      const answer = await inquiriesApi.answer(thread.id, quick ? { body: '', answerCode: 'no_receipt' } : { body: line.trim(), ...(fileId ? { fileId, ...(receiptOffered ? { fileAsReceipt: asReceipt } : {}) } : {}) }, attempt.current);
      attempt.current = null;
      if (!quick) {
        setLine('');
        setFile(null);
      }
      const filed = answer.message.filedAsReceipt === true;
      trackInquiry('document_inquiry_replied', { side: 'client', has_file: fileId !== undefined, filed_as_receipt: filed, quick: quick ? 'no_receipt' : 'none' });
      onSent(filed);
    } catch (error) {
      setProblem(describe(error) ?? t(error instanceof ApiError && error.code === 'NETWORK' ? 'hosted.support.err.offline' : 'hosted.msg.send.failed'));
    } finally {
      setBusy(null);
    }
  };

  const pick = (files: FileList | null) => {
    const plan = planPick([...(files ?? [])]);
    const refused = plan.problems[0];
    renew();
    if (refused) setProblem(t(refused.problem === 'tooLarge' ? 'hosted.invoices.errors.tooLarge' : 'hosted.invoices.errors.invalidType', { name: refused.name }));
    if (plan.accepted[0]) setFile(plan.accepted[0]);
    if (picker.current) picker.current.value = '';
  };

  return (
    <div className="hp-inquiry-composer" data-testid="inquiry-reply" data-profile={profileId}>
      {missing && thread.inquiry?.state === 'open' && (
        <Button type="button" variant="secondary" onClick={() => void send(true)} disabled={busy !== null} isLoading={busy === 'quick'} keepLabelWhileLoading>
          {t(facts.expense ? 'hosted.inquiry.noReceipt' : 'hosted.inquiry.noDocument')}
        </Button>
      )}
      <label htmlFor={lineId} className="sr-only">
        {t('hosted.support.thread.reply')}
      </label>
      <textarea
        id={lineId}
        className="input"
        dir="auto"
        rows={2}
        maxLength={2000}
        placeholder={t('hosted.support.thread.reply')}
        value={line}
        onChange={(event) => {
          setLine(event.target.value);
          renew();
        }}
      />
      {file && (
        <p className="hp-inquiry-line">
          <bdi dir="auto">{file.name}</bdi>
          <button
            type="button"
            className="hp-link-button"
            onClick={() => {
              setFile(null);
              renew();
            }}
          >
            {t('hosted.conv.files.remove')}
          </button>
        </p>
      )}
      {receiptOffered && (
        <label className="hp-inquiry-toggle">
          <input
            type="checkbox"
            role="switch"
            checked={asReceipt}
            onChange={(event) => {
              setAsReceipt(event.target.checked);
              attempt.current = null;
            }}
          />
          {t('hosted.inquiry.asReceipt')}
        </label>
      )}
      {problem && <p className="hp-field-error" role="alert">{problem}</p>}
      <div className="hp-support-composer-row">
        <input ref={picker} type="file" accept={ACCEPT} hidden onChange={(event) => pick(event.target.files)} data-testid="inquiry-file" />
        <Button type="button" variant="secondary" onClick={() => picker.current?.click()} disabled={busy !== null}>
          {t('hosted.inquiry.attach')}
        </Button>
        <Button type="button" onClick={() => void send(false)} disabled={(!line.trim() && !file) || busy !== null} isLoading={busy === 'reply'} keepLabelWhileLoading>
          {t('hosted.support.ask.send')}
        </Button>
      </div>
    </div>
  );
}
