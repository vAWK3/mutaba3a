import { useId, useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { LockIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import {
  SUPPORT_OUTCOMES,
  SUPPORT_PRIORITIES,
  supportDeskApi,
  useDraftsOff,
  useSavedReplies,
  useSupportThread,
  useSupportThreadWrite,
  type OperatorSupportThread as Thread,
  type SupportOutcome,
  type SupportPriority,
  type SupportSavedReply,
  type SupportDraft,
  type SupportDraftRefusal,
} from '../../data/operatorSupportQueries';
import { ApiError } from '../../api/client';
import { formatInstant } from '../../format/dates';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { dayText } from '../../operator/time';
import { closedText, useSupportClockText } from '../../operator/useSupportClockText';
import { useMe } from '../../session/me';
import { OperatorSupportCalls } from './OperatorSupportCalls';

const SKELETON_ROWS = 5;
type Kind = 'reply' | 'note';

/** The context pack's keys, in the order staff read them (ADR-470 d4: the allow-list; anything else never arrives). */
const CONTEXT_KEYS = ['route', 'screen', 'plan', 'locale', 'platform', 'appVersion', 'lastErrorId', 'lastRequestIds', 'guideId'] as const;

/**
 * MUT-1385 (S1d): one thread in a wide drawer over the queue. Its state and owner (Take / Unassign), the priority (the
 * server moves the reply-by), the incident procedure on a security thread; the messages with staff notes set apart;
 * beside them the context pack and the account in brief (plan, created, profiles: no money). The composer replies (the
 * server sends it in the app and by email) or adds a note; a saved reply goes into the box in the thread's language,
 * to edit, never sent by itself. Closing asks how it ended. The S5b Draft button's place is the composer's toolbar.
 */
export function OperatorSupportThread({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const query = useSupportThread(id);
  const title = query.data ? t(`hosted.support.cat.${query.data.category}`) : t('hosted.operator.support.thread');
  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')} size="wide">
      <QueryView queries={[query]} data={query.data} loading={<Skeleton rows={SKELETON_ROWS} />}>
        {(thread) => <ThreadBody thread={thread} />}
      </QueryView>
    </Drawer>
  );
}

function ThreadBody({ thread }: { thread: Thread }) {
  return (
    <div className="hp-operator-support-thread">
      <div className="hp-operator-support-main">
        <Facts thread={thread} />
        <Messages thread={thread} />
        {thread.status === 'closed' ? <Reopen thread={thread} /> : <Composer thread={thread} />}
      </div>
      <aside className="hp-operator-support-side">
        <ContextPack thread={thread} />
        <AccountBrief thread={thread} />
        <OperatorSupportCalls thread={thread} />
      </aside>
    </div>
  );
}

function Facts({ thread }: { thread: Thread }) {
  const t = useT();
  const myId = useMe().user.id;
  const clock = useSupportClockText();
  const assign = useSupportThreadWrite(thread.id, (ownerId: string | null) => supportDeskApi.assign(thread.id, ownerId));
  const priority = useSupportThreadWrite(thread.id, (next: SupportPriority) => supportDeskApi.priority(thread.id, next));
  const priorityId = useId();
  const state = clock.state(thread);
  const status = thread.status === 'closed' ? closedText(t, thread.outcome) : t(`hosted.operator.support.status.${thread.status}`);
  return (
    <section className="hp-operator-support-facts" aria-label={t('hosted.operator.support.facts')}>
      <dl className="hp-partner-facts">
        <Fact label={t('hosted.operator.support.statusLabel')}>
          <span>{status}</span>
        </Fact>
        {thread.status === 'open' && (
          <Fact label={t('hosted.operator.support.replyByLabel')}>
            <span>{clock.replyBy(thread.replyBy)}</span>
            {state && <span className="hp-operator-support-due" data-due={thread.dueState}>{state}</span>}
          </Fact>
        )}
        <Fact label={t('hosted.operator.support.owner')}>
          <span>{thread.ownerName ? <bdi>{thread.ownerName}</bdi> : t('hosted.operator.support.unassigned')}</span>
          {thread.ownerId === myId ? (
            <Button type="button" variant="ghost" size="sm" disabled={assign.isPending} onClick={() => assign.mutate(null)}>
              {t('hosted.operator.support.unassign')}
            </Button>
          ) : (
            <Button type="button" variant="secondary" size="sm" disabled={assign.isPending} onClick={() => assign.mutate(myId)}>
              {t('hosted.operator.support.take')}
            </Button>
          )}
        </Fact>
        <Fact label={<label htmlFor={priorityId}>{t('hosted.operator.support.priority')}</label>}>
          <select id={priorityId} className="input hp-operator-support-select" value={thread.priority} disabled={priority.isPending} onChange={(e) => priority.mutate(e.target.value as SupportPriority)}>
            {SUPPORT_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </Fact>
      </dl>
      {(assign.isError || priority.isError) && <p className="hp-field-error" role="alert">{t('hosted.operator.support.notSaved')}</p>}
      {thread.unverifiedSender && <p className="hp-operator-support-flag">{t('hosted.operator.support.unverified')}</p>}
      {thread.incidentLink && <IncidentLink href={thread.incidentLink} />}
    </section>
  );
}

/** The incident procedure: a link when the server gives an address; otherwise its name and where it lives, as text. */
function IncidentLink({ href }: { href: string }) {
  const t = useT();
  const label = t('hosted.operator.support.incident');
  if (!/^https:\/\//.test(href)) {
    return (
      <p className="hp-operator-support-flag">
        {label}: <bdi>{href}</bdi>
      </p>
    );
  }
  return (
    <p className="hp-operator-support-flag">
      <a className="hp-link" href={href} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    </p>
  );
}

function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Every message as text (never HTML): the person, staff replies, and staff-only notes set apart with the lock. */
function Messages({ thread }: { thread: Thread }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <ol className="hp-operator-support-messages" aria-label={t('hosted.operator.support.conversation')}>
      {thread.messages.map((m) => {
        const note = m.kind === 'note';
        const author = m.authorKind === 'system' ? t('hosted.operator.support.system') : (m.authorName ?? (m.authorKind === 'person' ? (thread.requester.email ?? '') : ''));
        return (
          <li key={m.id} className="hp-operator-support-message" data-author={m.authorKind} data-kind={m.kind}>
            <span className="hp-operator-support-meta">
              {note && (
                <span className="hp-operator-support-note-label">
                  <LockIcon />
                  {t('hosted.operator.support.note')}
                </span>
              )}
              <bdi>{author}</bdi> · <span>{formatInstant(m.createdAt, language)}</span>
            </span>
            <p className="hp-operator-support-body" dir="auto">
              {m.body}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/** The thread's language first, then any language the saved reply has. */
function savedText(reply: SupportSavedReply, locale: Thread['locale']): string {
  return reply.body[locale] ?? reply.body.ar ?? reply.body.en ?? reply.body.he ?? '';
}

function Composer({ thread }: { thread: Thread }) {
  const t = useT();
  const [kind, setKind] = useState<Kind>('reply');
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const textId = useId();
  const savedId = useId();
  const saved = useSavedReplies();
  // MUT-1386: the reply started from an AI draft (sent with draftUsed); cleared once sent or the box is emptied.
  const [fromDraft, setFromDraft] = useState(false);
  const write = useSupportThreadWrite(thread.id, (input: { kind: Kind; body: string; draftUsed: boolean }) => supportDeskApi.write(thread.id, input.kind, input.body, input.draftUsed));

  function takeDraft(body: string) {
    setKind('reply');
    setSent(false);
    setFromDraft(true);
    setText((current) => (current.trim() ? `${current.trimEnd()}\n\n${body}` : body));
  }

  function insert(replyId: string) {
    const reply = saved.data?.replies.find((r) => r.id === replyId);
    if (!reply) return;
    const body = savedText(reply, thread.locale);
    setText((current) => (current.trim() ? `${current.trimEnd()}\n\n${body}` : body));
  }

  function send() {
    const body = text.trim();
    if (!body) return;
    setSent(false);
    write.mutate(
      { kind, body, draftUsed: fromDraft && kind === 'reply' },
      {
        onSuccess: () => {
          setText('');
          if (kind === 'reply') setFromDraft(false);
          setSent(kind === 'reply');
        },
      },
    );
  }

  return (
    <section className="hp-operator-support-composer" data-kind={kind} aria-label={t('hosted.operator.support.write')}>
      <div className="hp-operator-support-toolbar">
        <SegmentedControl
          ariaLabel={t('hosted.operator.support.write')}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setSent(false);
          }}
          options={[
            { value: 'reply', label: t('hosted.operator.support.reply') },
            { value: 'note', label: t('hosted.operator.support.note') },
          ]}
        />
        {saved.data && saved.data.replies.length > 0 && (
          <span className="hp-operator-support-saved">
            <label className="sr-only" htmlFor={savedId}>
              {t('hosted.operator.support.savedReplies')}
            </label>
            <select id={savedId} className="input hp-operator-support-select" value="" onChange={(e) => insert(e.target.value)}>
              <option value="">{t('hosted.operator.support.savedReplies')}</option>
              {saved.data.replies.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </span>
        )}
        <DraftButton threadId={thread.id} onDraft={takeDraft} />
      </div>
      <label className="sr-only" htmlFor={textId}>
        {t('hosted.operator.support.message')}
      </label>
      <textarea
        id={textId}
        className="textarea hp-operator-support-text"
        dir="auto"
        value={text}
        maxLength={5000}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim()) setFromDraft(false);
        }}
      />
      <div className="hp-operator-support-send">
        <Button type="button" variant={kind === 'reply' ? 'primary' : 'secondary'} size="sm" disabled={!text.trim() || write.isPending} onClick={send}>
          {kind === 'reply' ? t('hosted.operator.support.send') : t('hosted.operator.support.addNote')}
        </Button>
        {write.isError && (
          <span className="hp-field-error" role="alert">
            {t('hosted.operator.support.notSent')}
          </span>
        )}
        {sent && !write.isError && <span role="status">{t('hosted.operator.support.sent')}</span>}
      </div>
      <CloseThread thread={thread} />
    </section>
  );
}

const REFUSAL_KEYS: Record<SupportDraftRefusal, string> = {
  money_amount: 'hosted.operator.support.draft.refused.money_amount',
  tax_advice: 'hosted.operator.support.draft.refused.tax_advice',
  refund: 'hosted.operator.support.draft.refused.refund',
  account_change: 'hosted.operator.support.draft.refused.account_change',
  legal: 'hosted.operator.support.draft.refused.legal',
  no_source: 'hosted.operator.support.draft.refused.no_source',
};

/**
 * MUT-1386 (S5b; MUT-1244, ADR-471): Draft asks the server for an AI draft and puts it in the reply box to edit; it
 * never sends. The guides it leaned on are listed and open in the guide drawer; a refusal says why and adds nothing.
 * A 404 means drafts are switched off: the button goes away for the session.
 */
function DraftButton({ threadId, onDraft }: { threadId: string; onDraft: (text: string) => void }) {
  const t = useT();
  const [off, setOff] = useDraftsOff();
  const guides = useAccountDrawers();
  const [result, setResult] = useState<SupportDraft | null>(null);
  const ask = useMutation({
    mutationFn: () => supportDeskApi.draft(threadId),
    onMutate: () => setResult(null),
    onSuccess: (draft) => {
      setResult(draft);
      if (draft.text && !draft.refused) onDraft(draft.text);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 404) setOff();
    },
  });
  if (off) return null;
  const limited = ask.error instanceof ApiError && ask.error.status === 429;
  return (
    <span className="hp-operator-support-draft">
      <Button type="button" variant="secondary" size="sm" disabled={ask.isPending} onClick={() => ask.mutate()}>
        {ask.isPending ? t('hosted.operator.support.draft.pending') : t('hosted.operator.support.draft.button')}
      </Button>
      {ask.isError && (
        <span className="hp-field-error" role="alert">
          {limited ? t('hosted.operator.support.draft.limited') : t('hosted.operator.support.draft.failed')}
        </span>
      )}
      {result?.refused && <span role="status">{t('hosted.operator.support.draft.refusedAs', { reason: t(REFUSAL_KEYS[result.refused]) })}</span>}
      {result && !result.refused && result.sources.length > 0 && (
        <span className="hp-operator-support-sources">
          {t('hosted.operator.support.draft.sources')}{' '}
          {result.sources.map((source) => (
            <button key={source.guideId} type="button" className="hp-link hp-link-button press" onClick={() => guides.openGuide(source.guideId)}>
              {source.title}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** Closing asks how it ended (the server refuses a close without it, 409): Fixed in product, Guide written, Answered. */
function CloseThread({ thread }: { thread: Thread }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const [outcome, setOutcome] = useState<SupportOutcome | null>(null);
  const close = useSupportThreadWrite(thread.id, (chosen: SupportOutcome) => supportDeskApi.status(thread.id, 'closed', chosen));
  const groupName = useId();
  if (!asking) {
    return (
      <div className="hp-operator-support-close">
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(true)}>
          {t('hosted.operator.support.closeAsk')}
        </Button>
      </div>
    );
  }
  return (
    <div className="hp-operator-support-close">
      <fieldset role="radiogroup" aria-label={t('hosted.operator.support.howEnded')} className="hp-operator-support-outcomes">
        <legend>{t('hosted.operator.support.howEnded')}</legend>
        {SUPPORT_OUTCOMES.map((value) => (
          <label key={value} className="hp-check-row">
            <input type="radio" name={groupName} value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
            {t(`hosted.operator.support.outcome.${value}`)}
          </label>
        ))}
      </fieldset>
      <Button type="button" variant="primary" size="sm" disabled={!outcome || close.isPending} onClick={() => outcome && close.mutate(outcome)}>
        {t('hosted.operator.support.closeConfirm')}
      </Button>
      {close.isError && (
        <span className="hp-field-error" role="alert">
          {t('hosted.operator.support.notSaved')}
        </span>
      )}
    </div>
  );
}

function Reopen({ thread }: { thread: Thread }) {
  const t = useT();
  const reopen = useSupportThreadWrite(thread.id, () => supportDeskApi.status(thread.id, 'open'));
  return (
    <div className="hp-operator-support-close">
      <Button type="button" variant="secondary" size="sm" disabled={reopen.isPending} onClick={() => reopen.mutate(undefined)}>
        {t('hosted.operator.support.reopen')}
      </Button>
      {reopen.isError && (
        <span className="hp-field-error" role="alert">
          {t('hosted.operator.support.notSaved')}
        </span>
      )}
    </div>
  );
}

function contextValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(', ');
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** The context pack the person sent (or that they removed it). Only the allow-listed keys, each as text. */
function ContextPack({ thread }: { thread: Thread }) {
  const t = useT();
  const pack = thread.context;
  const rows = pack ? CONTEXT_KEYS.filter((key) => contextValue(pack[key]) !== '') : [];
  return (
    <section className="hp-operator-support-panel" aria-label={t('hosted.operator.support.context')}>
      <h3>{t('hosted.operator.support.context')}</h3>
      {pack === null ? (
        <p className="hp-option-sub">{t('hosted.operator.support.contextRemoved')}</p>
      ) : (
        <dl className="hp-support-context-details">
          {rows.map((key) => (
            <Fact key={key} label={t(`hosted.operator.support.ctx.${key}`)}>
              <bdi>{contextValue(pack[key])}</bdi>
            </Fact>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Who asked: an account's plan, when it was made and how many profiles it owns, with the way to it; or just an address. */
function AccountBrief({ thread }: { thread: Thread }) {
  const t = useT();
  const { language } = useLanguage();
  const { requester, account } = thread;
  return (
    <section className="hp-operator-support-panel" aria-label={t('hosted.operator.support.account')}>
      <h3>{t('hosted.operator.support.account')}</h3>
      <dl className="hp-support-context-details">
        {requester.name && (
          <Fact label={t('hosted.operator.support.name')}>
            <bdi>{requester.name}</bdi>
          </Fact>
        )}
        {requester.email && (
          <Fact label={t('hosted.operator.support.email')}>
            <bdi>{requester.email}</bdi>
          </Fact>
        )}
        {account && (
          <>
            <Fact label={t('hosted.operator.support.ctx.plan')}>{t(`hosted.operator.usage.plan.${account.plan}`)}</Fact>
            <Fact label={t('hosted.operator.support.created')}>{dayText(account.createdAt, language)}</Fact>
            <Fact label={t('hosted.operator.support.profiles')}>
              <bdi>{account.profileCount}</bdi>
            </Fact>
          </>
        )}
      </dl>
      {requester.userId && (
        <Link className="hp-link" to="/operator/accounts/$userId" params={{ userId: requester.userId }}>
          {t('hosted.operator.support.openAccount')}
        </Link>
      )}
    </section>
  );
}
