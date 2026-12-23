import { useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input, Select, Textarea } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { ApiError } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { QueryView } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { formatInstant, formatInstantTime } from '../../format/dates';
import { STATUS_LABEL, latestVersion, liveDecisions, textIn } from '../../reviews/reviewRules';
import type { OperatorReview, ReviewDecision, ReviewFile, ReviewLocale, ReviewText } from '../../reviews/reviewsApi';
import { useAddVersion, useCloseReview, useCreateReview, useMeetingAnswer, useOperatorNote, useOperatorReview, useReviewerRoster } from '../../reviews/useOperatorReviews';
import { StepUpFailureBanner, type useOperatorRun } from '../../operator/OperatorStepUp';
import { onSite, siteDomain } from '../../reviews/site';
import { useReviewWrite } from '../../reviews/useReviewWrite';
import { ReplyComposer } from '../../support/ReplyComposer';
import '../../support/support.css';

const lang = (language: string): ReviewLocale => (language === 'ar' || language === 'en' ? language : 'he');
const OUTCOME: Record<ReviewDecision['outcome'], string> = {
  answered: 'hosted.operator.reviews.statusAnswered',
  approved: 'hosted.operator.reviews.statusApproved',
  changes_asked: 'hosted.operator.reviews.statusChangesAsked',
  confirmed: 'hosted.operator.reviews.outcomeConfirmed',
  corrected: 'hosted.operator.reviews.outcomeCorrected',
};
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const today = () => new Date().toISOString().slice(0, 10);

function StepUpLine({ run }: { run: ReturnType<typeof useOperatorRun> }) {
  return run.failure ? <StepUpFailureBanner failure={run.failure} error={run.failureError} /> : null;
}

/** MUT-2271 (ux.md O2–O4): one item, its record, and the operator's actions; each action swaps the drawer to a pane. */
export function OperatorReviewDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const item = useOperatorReview(id);
  return (
    <Drawer title={item.data ? textIn(item.data.title, lang(language)) || t('hosted.operator.reviews.tab') : t('hosted.operator.reviews.tab')} onClose={onClose} closeLabel={t('common.close')} size="wide">
      <QueryView queries={[item]} data={item.data}>
        {(review) => <ItemBody review={review} onClose={onClose} />}
      </QueryView>
    </Drawer>
  );
}

type Pane = 'record' | 'meeting' | 'version';

function ItemBody({ review, onClose }: { review: OperatorReview; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const showToast = useToast();
  const [pane, setPane] = useState<Pane>('record');
  const close = useCloseReview(review.id);
  const { run, write } = useReviewWrite();
  const latest = latestVersion(review);
  const closed = review.status === 'closed';
  if (pane === 'meeting' && latest) return <MeetingPane review={review} versionId={latest.id} onDone={() => setPane('record')} />;
  if (pane === 'version' && latest) return <VersionPane review={review} body={latest.body} onDone={() => setPane('record')} />;
  const decisions = liveDecisions(review);
  const approved = decisions.filter((d) => d.outcome === 'approved').at(-1);
  return (
    <div className="hp-review-item">
      <p className="hp-option-sub">
        {[t(STATUS_LABEL[review.status]), review.ticketKey, latest ? t('hosted.reviews.version', { n: latest.n }) : null].filter(Boolean).join(' · ')}
      </p>
      {review.contextUrl && (
        <a className="hp-link-button" href={review.contextUrl} target="_blank" rel="noopener noreferrer">
          {review.contextUrl}
          <span className="sr-only">{t('common.opensInNewTab')}</span>
        </a>
      )}
      {review.options.length > 0 && (
        <section>
          <h3>{t('hosted.operator.reviews.fieldOptions')}</h3>
          <ul>
            {review.options.map((o) => (
              <li key={o.key}>{textIn(o.label, l)}</li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>{t('hosted.operator.reviews.versions')}</h3>
        <ol className="hp-operator-review-versions">
          {[...review.versions].reverse().map((v) => (
            <li key={v.id}>
              <p className="hp-option-sub">
                {[t('hosted.reviews.version', { n: v.n }), v.sentAt ? formatInstantTime(v.sentAt, language) : null].filter(Boolean).join(' · ')}
              </p>
              {v.whatChanged && <p>{textIn(v.whatChanged, l)}</p>}
              <div className="hp-review-page">{textIn(v.body, l)}</div>
              {v.files.length > 0 && <p className="hp-option-sub">{v.files.map((f) => f.name).join(', ')}</p>}
              {review.decisions
                .filter((d) => d.versionId === v.id)
                .map((d) => (
                  <DecisionLine key={d.id} review={review} d={d} />
                ))}
            </li>
          ))}
        </ol>
      </section>
      {approved?.reviewer && (
        <p className="hp-review-byline">
          {t('hosted.operator.reviews.onPage')}:{' '}
          {t('hosted.reviews.byline', {
            name: [textIn(approved.reviewer.names, l), textIn(approved.reviewer.titles, l)].filter(Boolean).join(t('hosted.reviews.nameTitleSep')),
            date: formatInstant(approved.at, language),
          })}
        </p>
      )}
      <section className="hp-review-notes" aria-label={t('hosted.operator.reviews.notes')}>
        <h3>{t('hosted.operator.reviews.notes')}</h3>
        <Notes review={review} />
      </section>
      {!closed && (
        <div className="hp-review-actions">
          {review.kind === 'question' && review.status === 'open' && (
            <Button variant="primary" onClick={() => setPane('meeting')}>
              {t('hosted.operator.reviews.recordMeeting')}
            </Button>
          )}
          {review.kind === 'content' && (review.status === 'changes_asked' || review.status === 'open') && (
            <Button variant={review.status === 'changes_asked' ? 'primary' : 'secondary'} onClick={() => setPane('version')}>
              {t('hosted.operator.reviews.newVersion')}
            </Button>
          )}
          <Button
            variant="ghost"
            isLoading={close.isPending || run.busy}
            onClick={async () => {
              if ((await write(() => close.mutateAsync(undefined))) === null) return;
              showToast(t('hosted.operator.reviews.toastClosed'), { tone: 'info' });
              onClose();
            }}
          >
            {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.close')}
          </Button>
        </div>
      )}
      <StepUpLine run={run} />
    </div>
  );
}

function DecisionLine({ review, d }: { review: OperatorReview; d: ReviewDecision }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const option = d.optionKey ? review.options.find((o) => o.key === d.optionKey) : null;
  const who = d.source === 'meeting' ? t('hosted.operator.reviews.fromMeeting', { date: d.saidOn ? formatInstant(`${d.saidOn}T12:00:00Z`, language) : formatInstant(d.at, language) }) : t('hosted.operator.reviews.sourceReviewer');
  return (
    <div className="hp-operator-review-decision" data-withdrawn={d.withdrawn || undefined}>
      <p className="hp-option-sub">
        {[t(OUTCOME[d.outcome]), who, formatInstantTime(d.at, language), d.withdrawn ? t('hosted.operator.reviews.withdrawn') : null].filter(Boolean).join(' · ')}
      </p>
      {(option || d.text) && <blockquote className="hp-review-quote">{[option ? textIn(option.label, l) : null, d.text].filter(Boolean).join('\n')}</blockquote>}
    </div>
  );
}

function Notes({ review }: { review: OperatorReview }) {
  const t = useT();
  const { language } = useLanguage();
  const note = useOperatorNote(review.id);
  const { run } = useReviewWrite();
  return (
    <>
      {review.notes.length > 0 && (
        <ol className="hp-support-thread">
          {review.notes.map((n) => (
            <li key={n.id} className={`hp-support-bubble ${n.mine ? 'hp-support-bubble--team' : 'hp-support-bubble--you'}`}>
              <span className="hp-support-bubble-by">{[n.authorName, formatInstantTime(n.at, language)].filter(Boolean).join(' · ')}</span>
              {n.body}
            </li>
          ))}
        </ol>
      )}
      <ReplyComposer
        label={t('hosted.operator.reviews.writeNote')}
        send={async (body, idempotencyKey) => {
          // Null: the step-up stopped it; throwing keeps the text in the composer.
          if ((await run.run(() => note.mutateAsync({ body, idempotencyKey }))) === null) throw new Error('step-up');
        }}
      />
      <StepUpLine run={run} />
    </>
  );
}

function MeetingPane({ review, versionId, onDone }: { review: OperatorReview; versionId: string; onDone: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const showToast = useToast();
  const meeting = useMeetingAnswer(review.id);
  const { run, write } = useReviewWrite();
  const [optionKey, setOptionKey] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [saidOn, setSaidOn] = useState(today());
  const key = useRef(crypto.randomUUID());
  const ready = (optionKey !== null || text.trim().length > 0) && /^\d{4}-\d{2}-\d{2}$/.test(saidOn);
  return (
    <form
      className="hp-review-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        if ((await write(() => meeting.mutateAsync({ body: { versionId, optionKey, text: text.trim() || null, saidOn }, idempotencyKey: key.current }))) === null) return;
        showToast(t('hosted.operator.reviews.toastSent'), { tone: 'info' });
        onDone();
      }}
    >
      <h3>{t('hosted.operator.reviews.recordMeeting')}</h3>
      {review.options.length > 0 && (
        <fieldset className="hp-review-options">
          <legend>{t('hosted.operator.reviews.fieldOptions')}</legend>
          {review.options.map((o) => (
            <label key={o.key} className="hp-radio hp-review-option">
              <input type="radio" name="meeting-option" checked={optionKey === o.key} onChange={() => setOptionKey(o.key)} />
              <span>{textIn(o.label, l)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Textarea label={t('hosted.operator.reviews.answer')} value={text} onChange={(e) => setText(e.target.value)} rows={4} />
      <Input id="hp-operator-said-on" type="date" label={t('hosted.operator.reviews.saidOn')} value={saidOn} onChange={(e) => setSaidOn(e.target.value)} max={today()} />
      {meeting.isError && <WriteError error={meeting.error} />}
      <StepUpLine run={run} />
      <div className="hp-review-actions">
        <Button type="submit" variant="primary" disabled={!ready} isLoading={meeting.isPending || run.busy}>
          {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.sendToConfirm')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

function VersionPane({ review, body, onDone }: { review: OperatorReview; body: ReviewText; onDone: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const showToast = useToast();
  const add = useAddVersion(review.id);
  const { run, write } = useReviewWrite();
  const [text, setText] = useState(textIn(body, l));
  const [changed, setChanged] = useState('');
  const key = useRef(crypto.randomUUID());
  const ready = text.trim().length > 0 && changed.trim().length > 0;
  return (
    <form
      className="hp-review-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        if ((await write(() => add.mutateAsync({ body: { body: { ...body, [l]: text.trim() }, whatChanged: { [l]: changed.trim() } }, idempotencyKey: key.current }))) === null) return;
        showToast(t('hosted.operator.reviews.toastSent'), { tone: 'info' });
        onDone();
      }}
    >
      <h3>{t('hosted.operator.reviews.newVersion')}</h3>
      <Textarea label={t('hosted.operator.reviews.fieldText')} value={text} onChange={(e) => setText(e.target.value)} rows={10} />
      <Input id="hp-operator-what-changed" label={t('hosted.operator.reviews.whatChanged')} value={changed} onChange={(e) => setChanged(e.target.value)} />
      {add.isError && <WriteError error={add.error} />}
      <StepUpLine run={run} />
      <div className="hp-review-actions">
        <Button type="submit" variant="primary" disabled={!ready} isLoading={add.isPending || run.busy}>
          {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.send')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** The refusal's field (`details.field`), for 422 and REVIEW_PERSONAL_DATA. */
function refusedField(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const field = (error.details as { field?: unknown } | null)?.field;
  return typeof field === 'string' ? field.split('.')[0]! : null;
}

function WriteError({ error }: { error: unknown }) {
  const t = useT();
  const personal = error instanceof ApiError && (error.code === 'REVIEW_PERSONAL_DATA' || error.message === 'REVIEW_PERSONAL_DATA');
  return (
    <p className="hp-field-error" role="alert">
      {personal ? t('hosted.operator.reviews.errPersonal') : t('hosted.reviews.sendFailed')}
    </p>
  );
}

async function factsOf(file: File): Promise<ReviewFile> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { name: file.name.slice(0, 200), mimeType: file.type, sizeBytes: file.size, sha256 };
}

/** MUT-2271 (ux.md O1): New review. Links only to our website (siteDomain); 2 to 6 options on a question; files PDF or image up to 10 MB. */
export function OperatorNewReviewDrawer({ onClose }: { onClose: (id: string | null) => void }) {
  const t = useT();
  const { language } = useLanguage();
  const l = lang(language);
  const showToast = useToast();
  const create = useCreateReview();
  const roster = useReviewerRoster();
  const { run, write } = useReviewWrite();
  const [kind, setKind] = useState<'question' | 'content'>('question');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [options, setOptions] = useState<string[]>([]);
  const [link, setLink] = useState('');
  const [ticket, setTicket] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [reviewer, setReviewer] = useState('');
  const [tried, setTried] = useState(false);
  const key = useRef(crypto.randomUUID());
  const reviewers = roster.data?.reviewers ?? [];
  const site = siteDomain();
  const chosen = reviewer || (reviewers.length === 1 ? reviewers[0]!.userId : '');
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const errors = {
    title: !title.trim() ? t('hosted.operator.reviews.errTitle') : null,
    link: link.trim() && site && !onSite(link.trim(), site) ? t('hosted.operator.reviews.errLink', { host: site }) : null,
    options: kind === 'question' && filled.length > 0 && (filled.length < 2 || filled.length > 6) ? t('hosted.operator.reviews.errOptions') : null,
    files: files.some((f) => !FILE_TYPES.includes(f.type) || f.size > MAX_FILE_BYTES) || files.length > 10 ? t('hosted.operator.reviews.errFiles') : null,
  };
  const refused = create.isError ? refusedField(create.error) : null;
  const personal = create.error instanceof ApiError && (create.error.code === 'REVIEW_PERSONAL_DATA' || create.error.message === 'REVIEW_PERSONAL_DATA');
  const fieldError = (name: string) => (personal && refused === name ? t('hosted.operator.reviews.errPersonal') : undefined);
  const submit = async () => {
    setTried(true);
    if (Object.values(errors).some(Boolean) || !chosen) return;
    const facts = await Promise.all(files.map(factsOf));
    const item = await write(() =>
      create.mutateAsync({
        body: {
          kind,
          contentKind: kind === 'content' ? 'help_page' : null,
          title: { [l]: title.trim() },
          body: { [l]: body.trim() },
          ...(kind === 'question' && filled.length ? { options: filled.map((label, i) => ({ key: `o${i + 1}`, label: { [l]: label } })) } : {}),
          contextUrl: link.trim() || null,
          ticketKey: ticket.trim() || null,
          ...(facts.length ? { files: facts } : {}),
          reviewerUserId: chosen,
        },
        idempotencyKey: key.current,
      }),
    );
    if (!item) return;
    showToast(t('hosted.operator.reviews.toastSent'), { tone: 'info' });
    onClose(item.id);
  };
  return (
    <Drawer
      title={t('hosted.operator.reviews.new')}
      onClose={() => onClose(null)}
      closeLabel={t('common.close')}
      size="wide"
      footer={
        <Button variant="primary" isLoading={create.isPending || run.busy} onClick={() => void submit()}>
          {run.label === 'confirm' ? t('hosted.operator.stepUp.confirmWithPasskey') : t('hosted.operator.reviews.send')}
        </Button>
      }
    >
      <form
        className="hp-review-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <SegmentedControl
          ariaLabel={t('hosted.operator.reviews.kindLabel')}
          value={kind}
          onChange={setKind}
          options={[
            { value: 'question', label: t('hosted.operator.reviews.kindQuestion') },
            { value: 'content', label: t('hosted.operator.reviews.kindPage') },
          ]}
        />
        <Input id="hp-new-review-title" label={t('hosted.operator.reviews.fieldTitle')} value={title} onChange={(e) => setTitle(e.target.value)} error={(tried ? errors.title : null) ?? fieldError('title')} />
        <Textarea label={t('hosted.operator.reviews.fieldText')} value={body} onChange={(e) => setBody(e.target.value)} rows={6} error={fieldError('body')} />
        {kind === 'question' && (
          <fieldset className="hp-review-options">
            <legend>{t('hosted.operator.reviews.fieldOptions')}</legend>
            {options.map((o, i) => (
              <div key={i} className="hp-review-actions">
                <Input id={`hp-new-review-option-${i}`} label={`${i + 1}`} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
                <Button type="button" variant="ghost" size="sm" onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                  {t('hosted.operator.reviews.removeOption')}
                </Button>
              </div>
            ))}
            {options.length < 6 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setOptions([...options, ''])}>
                {t('hosted.operator.reviews.addOption')}
              </Button>
            )}
            {(tried || personal) && (errors.options ?? fieldError('options')) && (
              <p className="hp-field-error" role="alert">
                {errors.options ?? fieldError('options')}
              </p>
            )}
          </fieldset>
        )}
        <Input id="hp-new-review-link" type="url" dir="ltr" label={t('hosted.operator.reviews.fieldLink')} value={link} onChange={(e) => setLink(e.target.value)} error={errors.link ?? (refused === 'contextUrl' ? t('hosted.operator.reviews.errLink', { host: site ?? '' }) : undefined)} />
        <Input id="hp-new-review-ticket" dir="ltr" label={t('hosted.operator.reviews.fieldTicket')} value={ticket} onChange={(e) => setTicket(e.target.value)} />
        <label className="input-label" htmlFor="hp-new-review-files">
          {t('hosted.operator.reviews.fieldFiles')}
        </label>
        <input id="hp-new-review-files" type="file" multiple accept={FILE_TYPES.join(',')} onChange={(e) => setFiles([...(e.target.files ?? [])])} />
        {errors.files && (
          <p className="hp-field-error" role="alert">
            {errors.files}
          </p>
        )}
        {reviewers.length > 1 && (
          <Select id="hp-new-review-reviewer" label={t('hosted.operator.reviews.fieldReviewer')} value={reviewer} onChange={(e) => setReviewer(e.target.value)}>
            <option value="" />
            {reviewers.map((r) => (
              <option key={r.userId} value={r.userId}>
                {r.name ?? r.email ?? r.userId}
              </option>
            ))}
          </Select>
        )}
        {create.isError && !personal && refused !== 'contextUrl' && <WriteError error={create.error} />}
        <StepUpLine run={run} />
      </form>
    </Drawer>
  );
}
