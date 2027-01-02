import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { SearchInput } from '../../../../components/filters/SearchInput';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import { ApiError, type MessageRecipients } from '../../../api/client';
import { trackAccountantMessage } from '../../../analytics/accountantMessageAnalytics';
import { DateInput } from '../../../../components/ui/DateInput';
import { Drawer } from '../../../components/Drawer';
import { QueryView, Skeleton } from '../../../components/QueryView';
import { useClientBooks, useClientIdLookup } from '../../../data/clientBooksQueries';
import { useOnline } from '../../../data/useOnline';
import { clientIdentityOn } from '../../../data/taxIdentityRules';
import { useMe } from '../../../session/me';
import { trackClientSearch } from '../../../analytics/portalAnalytics';
import { fullIdQuery, matchClient, matchedFieldEvent, type MatchField, type SearchableClient } from '../clientSearch';
import { useMessageRecipients, useMessageStarters, useMessageTemplates, useSendMessage } from '../../../data/accountantMessageQueries';
import { CheckStep } from './CheckStep';
import { HoldNote } from './HoldNote';
import { MessageFields } from './MessageFields';
import { channelsKey, earliestScheduleDay, jerusalemInstant, recipientsBucket, scheduleTimes } from './messageRules';
import { contentOf, filterOf, goingIds, initialSend, sendBody, sendReducer, type PeriodKind, type SendState, type Source, type Step, type WhoKind } from './sendRules';
import { useShownName } from '../../../data/businessName';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sourceOfRef = (ref: string | undefined): Source | null => (!ref ? null : ref.startsWith('starter:') ? { kind: 'starter', key: ref.slice(8) } : UUID.test(ref) ? { kind: 'template', id: ref } : null);
const STEPS: readonly Step[] = [1, 2, 3, 4];
type Failure = 'failed' | 'limit' | 'rate' | 'time' | null;

/**
 * MUT-983 (design A): the send drawer on Client books (`?send=1`, optionally `&tpl=`): four numbered steps, one decision
 * each, Back and Next. Nothing is sent before step 4's button. The server's resolver is the only one: Who and Check show
 * its answer, and Send sends exactly the ids Check listed (`confirmedIds`); a changed list goes back to Check.
 */
export function SendFlow({ tpl, onClose, onSent }: { tpl: string | undefined; onClose: () => void; onSent: (scheduled: boolean) => void }) {
  const { t } = useLanguage();
  const templates = useMessageTemplates();
  const starters = useMessageStarters();
  const send = useSendMessage();
  const [state, dispatch] = useReducer(sendReducer, tpl, (ref) => initialSend(sourceOfRef(ref)));
  const [failure, setFailure] = useState<Failure>(null);
  const [limit, setLimit] = useState<{ n: number; cap: number } | null>(null);
  const [changed, setChanged] = useState(false);
  const key = useRef<string>(crypto.randomUUID());
  const viewed = useRef(new Set<Step>());

  const content = useMemo(() => contentOf(state, starters.data?.items ?? [], templates.data?.items ?? []), [state, starters.data, templates.data]);
  const filter = filterOf(state);
  const scheduledFor = state.when === 'schedule' && state.day ? jerusalemInstant(state.day, state.time) : undefined;
  const recipients = useMessageRecipients(state.step >= 2 && content && filter ? { filter, message: content, ...(scheduledFor ? { scheduledFor } : {}) } : null);
  const data: MessageRecipients | undefined = recipients.data;

  useEffect(() => {
    trackAccountantMessage('acct_msg_send_started', { entry: !tpl ? 'desk_button' : tpl.startsWith('starter:') ? 'ready_made' : 'template' });
  }, [tpl]);
  useEffect(() => {
    if (viewed.current.has(state.step)) return;
    viewed.current.add(state.step);
    trackAccountantMessage('acct_msg_step_viewed', { step: (['message', 'who', 'check', 'send'] as const)[state.step - 1] });
  }, [state.step]);

  const go = (step: Step) => {
    if (step === 3) key.current = crypto.randomUUID();
    setFailure(null);
    dispatch({ type: 'go', step });
  };
  const going = data ? goingIds(data.recipients, state.sendAnyway) : [];
  const timeOk = state.when === 'now' || (state.day !== '' && state.day >= earliestScheduleDay(new Date()));
  const canNext = state.step === 1 ? content !== null : state.step === 2 ? (data?.recipients.some((r) => r.excluded === null) ?? false) : state.step === 3 ? data !== undefined : false;
  const canSend = state.step === 4 && data !== undefined && going.length > 0 && timeOk && !send.isPending && !recipients.isFetching;

  const submit = async () => {
    if (!data || !content || !filter) return;
    setFailure(null);
    setChanged(false);
    try {
      await send.mutateAsync({ body: sendBody(content, filter, data.recipients, state.sendAnyway, scheduledFor), key: key.current });
      trackAccountantMessage('acct_msg_sent', {
        recipients_bucket: recipientsBucket(going.length),
        scheduled: scheduledFor !== undefined,
        used_template: state.source?.kind !== 'write',
        channels: channelsKey(data.recipients.filter((r) => going.includes(r.profileId))),
      });
      onSent(scheduledFor !== undefined);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'RECIPIENTS_CHANGED') {
        setChanged(true);
        await recipients.refetch();
        go(3);
      } else if (error instanceof ApiError && error.code === 'PLAN_LIMIT') {
        const details = (error.details ?? {}) as { used?: number; cap?: number };
        setLimit({ n: details.used ?? 0, cap: details.cap ?? 0 });
        setFailure('limit');
      } else if (error instanceof ApiError && error.status === 429) setFailure('rate');
      else if (error instanceof ApiError && (error.code === 'QUIET_HOURS' || error.code === 'PAST')) setFailure('time');
      else setFailure('failed');
    }
  };

  const banner =
    failure === 'limit' && limit ? t('hosted.msg.send.limit', { n: limit.n, cap: limit.cap }) : failure === 'rate' ? t('hosted.msg.send.rate') : failure === 'time' ? t('hosted.msg.send.timeBad') : failure === 'failed' ? t('hosted.msg.send.failed') : null;

  const footer = (
    <div className="hp-msg-footer">
      <Button type="button" variant="secondary" onClick={() => go((state.step - 1) as Step)} disabled={state.step === 1 || send.isPending}>
        {t('hosted.msg.send.back')}
      </Button>
      {state.step < 4 ? (
        <Button type="button" onClick={() => go((state.step + 1) as Step)} disabled={!canNext} data-testid="send-next">
          {t('hosted.msg.send.next')}
        </Button>
      ) : (
        <Button type="button" onClick={() => void submit()} disabled={!canSend} isLoading={send.isPending} keepLabelWhileLoading data-testid="send-submit">
          {t(scheduledFor ? 'hosted.msg.send.scheduleButton' : 'hosted.msg.send.button', { n: going.length })}
        </Button>
      )}
    </div>
  );

  return (
    <Drawer title={t('hosted.msg.send.cta')} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <ol className="hp-msg-steps" aria-label={t('hosted.msg.send.step', { n: state.step })}>
        {STEPS.map((step) => (
          <li key={step} aria-current={step === state.step ? 'step' : undefined} data-done={step < state.step || undefined}>
            <span className="hp-msg-step-n">{step}</span> {t(`hosted.msg.step.${step}`)}
          </li>
        ))}
      </ol>
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert" data-testid="send-banner">
          <span>{banner}</span>
        </div>
      )}
      {state.step === 1 && <MessageStep state={state} dispatch={dispatch} />}
      {state.step === 2 && <WhoStep state={state} dispatch={dispatch} data={data} loading={recipients.isFetching} />}
      {state.step === 3 && content && (
        <QueryView queries={[recipients]} data={data} loading={<Skeleton rows={3} />}>
          {(result) => <CheckStep data={result} content={content} sendAnyway={state.sendAnyway} changed={changed} dispatch={dispatch} />}
        </QueryView>
      )}
      {state.step === 4 && <SendStep state={state} dispatch={dispatch} going={going.length} holdUntil={data?.holdUntil ?? null} />}
    </Drawer>
  );
}

type Dispatch = (action: Parameters<typeof sendReducer>[1]) => void;

/** Step 1: write one, or pick one of mine or a ready-made one. */
function MessageStep({ state, dispatch }: { state: SendState; dispatch: Dispatch }) {
  const { t, language } = useLanguage();
  const templates = useMessageTemplates();
  const starters = useMessageStarters();
  const locale = language === 'he' ? 'he' : language === 'en' ? 'en' : 'ar';
  const picked = (source: Source) => {
    const now = state.source;
    return now?.kind === source.kind && (source.kind === 'write' || (now.kind === 'template' && source.kind === 'template' && now.id === source.id) || (now.kind === 'starter' && source.kind === 'starter' && now.key === source.key));
  };
  const option = (label: string, source: Source, testId: string) => (
    <label key={label + testId} className="hp-msg-option">
      <input type="radio" name="msg-source" checked={picked(source)} onChange={() => dispatch({ type: 'source', source })} data-testid={testId} />
      <span dir="auto">{label}</span>
    </label>
  );
  return (
    <div className="hp-msg-source">
      {option(t('hosted.msg.send.write'), { kind: 'write' }, 'source-write')}
      {state.source?.kind === 'write' && <MessageFields texts={state.texts} onChange={(l, text) => dispatch({ type: 'text', locale: l, text })} />}
      {(templates.data?.items.length ?? 0) > 0 && <h3 className="hp-msg-h">{t('hosted.msg.tpl.mine')}</h3>}
      {templates.data?.items.map((item) => option(item.name, { kind: 'template', id: item.id }, 'source-template'))}
      {(starters.data?.items.length ?? 0) > 0 && <h3 className="hp-msg-h">{t('hosted.msg.tpl.ready')}</h3>}
      {starters.data?.items.map((item) => option(item.name[locale], { kind: 'starter', key: item.key }, 'source-starter'))}
    </div>
  );
}

/** Step 2: who. One choice, and the live count from the resolver. */
function WhoStep({ state, dispatch, data, loading }: { state: SendState; dispatch: Dispatch; data: MessageRecipients | undefined; loading: boolean }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const books = useClientBooks();
  const readable = (books.data?.items ?? []).filter((book) => book.status === 'active' && !book.needsPlan);
  const kinds: WhoKind[] = ['all', 'pick', 'period', 'noReceipts'];
  // MUT-1408: one search over every way the accountant knows a client; picked clients stay picked while it filters.
  const [find, setFind] = useState('');
  const online = useOnline();
  const me = useMe();
  const idQuery = fullIdQuery(find);
  const localMatches = useMemo(() => new Map(readable.flatMap((book) => { const field = matchClient(book as SearchableClient, find); return field ? [[book.profileId, field] as [string, MatchField]] : []; })), [readable, find]);
  const lookup = useClientIdLookup(state.who === 'pick' && idQuery !== null && localMatches.size === 0 && online ? idQuery : null);
  const shown = find.trim() === '' ? readable : readable.filter((book) => localMatches.has(book.profileId) || (lookup.data?.items ?? []).some((hit) => hit.profileId === book.profileId));
  const reported = useRef<string | null>(null);
  const firstField = shown.length > 0 && find.trim() !== '' ? (localMatches.get(shown[0]!.profileId) ?? 'idLookup') : null;
  useEffect(() => {
    if (state.who !== 'pick' || firstField === null) return;
    const timer = window.setTimeout(() => {
      if (reported.current === find) return;
      reported.current = find;
      trackClientSearch(matchedFieldEvent(firstField), 'who');
    }, 800);
    return () => window.clearTimeout(timer);
  }, [state.who, find, firstField]);
  const count = data ? data.recipients.filter((r) => r.excluded === null).length : null;
  return (
    <div className="hp-msg-who">
      {kinds.map((kind) => (
        <label key={kind} className="hp-msg-option">
          <input type="radio" name="msg-who" checked={state.who === kind} onChange={() => dispatch({ type: 'who', who: kind })} data-testid={`who-${kind}`} />
          <span>{t(`hosted.msg.who.${kind}`)}</span>
        </label>
      ))}
      {state.who === 'pick' && (
        <>
          <div className="hp-search">
            <SearchInput value={find} onChange={setFind} placeholder={t(clientIdentityOn(me) ? 'hosted.desk.search' : 'hosted.clientBooks.search')} />
          </div>
          <ul className="hp-msg-list">
            {shown.map((book) => (
              <li key={book.profileId} className="hp-msg-row">
                <label className="hp-msg-option">
                  <input type="checkbox" checked={state.picked.includes(book.profileId)} onChange={() => dispatch({ type: 'pick', id: book.profileId })} />
                  {book.clientNumber != null && (
                    <span className="hp-muted hp-msg-number" dir="ltr">
                      {book.clientNumber}
                    </span>
                  )}
                  <span dir="auto">{bizName(book)}</span>
                </label>
              </li>
            ))}
          </ul>
          {shown.length === 0 && find.trim() !== '' && (
            <p className="hp-muted" role="status">
              {lookup.isFetching ? t('hosted.desk.lookingUp') : idQuery !== null && !online ? t('hosted.taxIdentity.offline') : t('hosted.clientBooks.searchEmpty', { query: find.trim() })}
            </p>
          )}
        </>
      )}
      {state.who === 'period' && (
        <select className="input" value={state.periodKind} aria-label={t('hosted.msg.who.period')} onChange={(event) => dispatch({ type: 'periodKind', kind: event.target.value as PeriodKind })}>
          {(['MONTHLY', 'BIMONTHLY', 'YEARLY'] as const).map((kind) => (
            <option key={kind} value={kind}>
              {t(`hosted.msg.who.kind.${kind}`)}
            </option>
          ))}
        </select>
      )}
      <p className="hp-msg-count" aria-live="polite" data-testid="who-count">
        {count === null ? (loading ? '…' : '') : count === 0 ? t('hosted.msg.who.none') : t('hosted.msg.who.count', { n: count })}
      </p>
    </div>
  );
}

/** Step 4: now, or a day and a half-hour between 08:30 and 20:30 (Jerusalem). */
function SendStep({ state, dispatch, going, holdUntil }: { state: SendState; dispatch: Dispatch; going: number; holdUntil: string | null }) {
  const { t } = useLanguage();
  const min = earliestScheduleDay(new Date());
  return (
    <div className="hp-msg-when">
      {(['now', 'schedule'] as const).map((when) => (
        <label key={when} className="hp-msg-option">
          <input type="radio" name="msg-when" checked={state.when === when} onChange={() => dispatch({ type: 'when', when })} data-testid={`when-${when}`} />
          <span>{t(`hosted.msg.send.${when}`)}</span>
        </label>
      ))}
      {state.when === 'schedule' && (
        <div className="hp-msg-schedule">
          <label className="form-label">
            {t('hosted.msg.send.day')}
            <DateInput min={min} value={state.day} onChange={(event) => dispatch({ type: 'day', day: event.target.value })} data-testid="send-day" />
          </label>
          <label className="form-label">
            {t('hosted.msg.send.time')}
            <select className="input" value={state.time} onChange={(event) => dispatch({ type: 'time', time: event.target.value })} data-testid="send-time">
              {scheduleTimes().map((time) => (
                <option key={time} value={time}>
                  {time}
                </option>
              ))}
            </select>
          </label>
                  </div>
      )}
      {state.when === 'now' && <HoldNote holdUntil={holdUntil} />}
      {going === 0 && <p className="hp-muted">{t('hosted.msg.send.nobody')}</p>}
    </div>
  );
}
