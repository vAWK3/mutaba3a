import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/Input';
import { useT } from '../../../lib/i18n/core';
import { parseAmountInput } from '../../../lib/utils';
import { ApiError } from '../../api/client';
import {
  SUPPORT_CALL_OUTCOMES,
  supportDeskApi,
  useSupportThreadWrite,
  type OperatorSupportCall,
  type OperatorSupportThread as Thread,
  type SupportCallOffer,
  type SupportCallOutcome,
} from '../../data/operatorSupportQueries';
import { fromLocalInput, toLocalInput } from '../../operator/callTimes';
import { useCallTime } from '../../support/useCallTime';

type OfferKind = SupportCallOffer['kind'];
const KINDS = ['callback', 'online', 'onsite'] as const satisfies readonly OfferKind[];
const CURRENCIES = ['ILS', 'USD', 'EUR', 'JOD'] as const;
const SLOT_FIELDS = 3;

/** What a failed offer says: the plan's plain reply (a refusal), or that it wasn't sent. */
interface Refusal {
  reply: string | null;
}

function refusalOf(error: unknown): Refusal | 'failed' {
  if (error instanceof ApiError && error.code === 'CALL_NOT_IN_PLAN') {
    const reply = (error.details as { reply?: unknown } | null)?.reply;
    return { reply: typeof reply === 'string' ? reply : null };
  }
  return 'failed';
}

/**
 * MUT-1245 (S6, ADR-498): calls on a thread. Staff offer a callback (up to three times, the next Tuesday and Thursday
 * windows suggested), an online call (a Google appointment link) or an on-site quote (a note, never self-booked). The
 * allowance line says what the plan includes this quarter; past it the offer is refused with a plain reply to send, unless
 * Exception is ticked. Each call below the form takes its booked time (online) and its outcome.
 */
export function OperatorSupportCalls({ thread }: { thread: Thread }) {
  const t = useT();
  return (
    <section className="hp-operator-support-panel" aria-label={t('hosted.operator.support.call.title')}>
      <h3>{t('hosted.operator.support.call.title')}</h3>
      {thread.calls.length > 0 && (
        <ul className="hp-operator-support-calls">
          {thread.calls.map((call) => (
            <CallRow key={call.id} call={call} threadId={thread.id} />
          ))}
        </ul>
      )}
      {thread.status === 'open' && <OfferForm thread={thread} />}
    </section>
  );
}

function OfferForm({ thread }: { thread: Thread }) {
  const t = useT();
  const [kind, setKind] = useState<OfferKind>('callback');
  const [slots, setSlots] = useState<string[]>(() => Array.from({ length: SLOT_FIELDS }, (_, i) => (thread.callSlotSuggestions[i] ? toLocalInput(thread.callSlotSuggestions[i]!) : '')));
  const [link, setLink] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<(typeof CURRENCIES)[number]>('ILS');
  const [note, setNote] = useState('');
  const [exception, setException] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | 'failed' | null>(null);
  const ids = { kind: useId(), link: useId(), amount: useId(), currency: useId(), note: useId() };
  const { allowance, plan, used } = thread.callAllowance;
  const offer = useSupportThreadWrite(thread.id, (body: SupportCallOffer) => supportDeskApi.offerCall(thread.id, body));
  const send = useSupportThreadWrite(thread.id, (body: string) => supportDeskApi.write(thread.id, 'reply', body));

  const times = slots.map(fromLocalInput).filter((s): s is string => s !== null);
  const quoteMinor = kind === 'onsite' ? parseAmountInput(amount, { currency }) : null;
  const ready = kind === 'callback' ? times.length > 0 : kind === 'online' ? link.trim().length > 0 : quoteMinor !== null && quoteMinor > 0;

  function body(): SupportCallOffer {
    if (kind === 'callback') return { kind, slots: times, exception };
    if (kind === 'online') return { kind, link: link.trim(), exception };
    return { kind, quoteMinor: quoteMinor!, quoteCurrency: currency, ...(note.trim() ? { note: note.trim() } : {}) };
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setRefusal(null);
    offer.mutate(body(), {
      onSuccess: () => {
        setLink('');
        setAmount('');
        setNote('');
        setException(false);
      },
      onError: (error) => setRefusal(refusalOf(error)),
    });
  }

  return (
    <form className="hp-operator-support-settings" onSubmit={submit}>
      <p className="hp-option-sub" data-testid="call-allowance">
        {allowance === null ? t('hosted.operator.support.call.allowanceNone', { plan: t(`hosted.operator.usage.plan.${plan}`), used }) : t('hosted.operator.support.call.allowance', { plan: t(`hosted.operator.usage.plan.${plan}`), allowance, used })}
      </p>
      <Select id={ids.kind} label={t('hosted.operator.support.call.kindLabel')} value={kind} onChange={(e) => setKind(e.target.value as OfferKind)}>
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {t(`hosted.operator.support.call.kind.${k}`)}
          </option>
        ))}
      </Select>
      {kind === 'callback' &&
        slots.map((value, i) => (
          <Input key={i} id={`${ids.kind}-slot-${i}`} label={t('hosted.operator.support.call.slot', { n: i + 1 })} type="datetime-local" dir="ltr" value={value} onChange={(e) => setSlots((now) => now.map((s, j) => (j === i ? e.target.value : s)))} />
        ))}
      {kind === 'online' && <Input id={ids.link} label={t('hosted.operator.support.call.link')} type="url" dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} />}
      {kind === 'onsite' && (
        <>
          <Input id={ids.amount} label={t('hosted.operator.support.call.quote')} type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Select id={ids.currency} label={t('hosted.operator.support.call.currency')} value={currency} onChange={(e) => setCurrency(e.target.value as (typeof CURRENCIES)[number])}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Input id={ids.note} label={t('hosted.operator.support.call.note')} dir="auto" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </>
      )}
      {kind !== 'onsite' && (
        <label className="hp-check-row">
          <input type="checkbox" checked={exception} onChange={(e) => setException(e.target.checked)} />
          {t('hosted.operator.support.call.exception')}
        </label>
      )}
      <div className="hp-operator-support-send">
        <Button type="submit" variant="secondary" size="sm" disabled={!ready || offer.isPending}>
          {t(kind === 'onsite' ? 'hosted.operator.support.call.addQuote' : 'hosted.operator.support.call.offer')}
        </Button>
        {refusal === 'failed' && (
          <span className="hp-field-error" role="alert">
            {t('hosted.operator.support.notSaved')}
          </span>
        )}
        {refusal && refusal !== 'failed' && (
          <span role="alert" className="hp-field-error">
            {t('hosted.operator.support.call.refused')}
            {refusal.reply && (
              <Button type="button" variant="ghost" size="sm" disabled={send.isPending} onClick={() => send.mutate(refusal.reply!, { onSuccess: () => setRefusal(null) })}>
                {t('hosted.operator.support.call.sendRefusal')}
              </Button>
            )}
          </span>
        )}
      </div>
    </form>
  );
}

function CallRow({ call, threadId }: { call: OperatorSupportCall; threadId: string }) {
  const t = useT();
  const time = useCallTime();
  const open = call.status === 'offered' || call.status === 'booked';
  return (
    <li className="hp-operator-support-call" data-status={call.status}>
      <span>
        {t(`hosted.operator.support.call.kind.${call.kind}`)} · {t(`hosted.operator.support.call.status.${call.status}`)}
        {call.exception && <> · {t('hosted.operator.support.call.exceptionTag')}</>}
      </span>
      {call.slotAt && <span> · {time(call.slotAt)}</span>}
      {call.phone && (
        <>
          {' · '}
          <bdi dir="ltr">{call.phone}</bdi>
        </>
      )}
      {call.kind === 'onsite' && call.quoteMinor !== null && call.quoteCurrency && (
        <>
          {' · '}
          <bdi>
            {call.quoteCurrency} {(call.quoteMinor / 100).toFixed(2)}
          </bdi>
        </>
      )}
      {call.kind === 'callback' && call.status === 'offered' && <span> · {call.slots.map(time).join(' / ')}</span>}
      {open && call.kind === 'online' && <BookedForm callId={call.id} threadId={threadId} />}
      {open && call.kind !== 'onsite' && <OutcomeForm callId={call.id} threadId={threadId} />}
    </li>
  );
}

function BookedForm({ callId, threadId }: { callId: string; threadId: string }) {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState('');
  const booked = useSupportThreadWrite(threadId, (slotAt: string) => supportDeskApi.callBooked(callId, slotAt));
  const slotAt = fromLocalInput(value);
  return (
    <div className="hp-operator-support-send">
      <Input id={id} label={t('hosted.operator.support.call.bookedFor')} type="datetime-local" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} />
      <Button type="button" variant="secondary" size="sm" disabled={!slotAt || booked.isPending} onClick={() => slotAt && booked.mutate(slotAt)}>
        {t('hosted.operator.support.call.recordBooked')}
      </Button>
      {booked.isError && (
        <span className="hp-field-error" role="alert">
          {t('hosted.operator.support.notSaved')}
        </span>
      )}
    </div>
  );
}

function OutcomeForm({ callId, threadId }: { callId: string; threadId: string }) {
  const t = useT();
  const id = useId();
  const [outcome, setOutcome] = useState<SupportCallOutcome>('held');
  const [note, setNote] = useState('');
  const close = useSupportThreadWrite(threadId, (input: { outcome: SupportCallOutcome; note: string | null }) => supportDeskApi.callOutcome(callId, input.outcome, input.note));
  return (
    <div className="hp-operator-support-send">
      <Select id={id} label={t('hosted.operator.support.call.outcome')} value={outcome} onChange={(e) => setOutcome(e.target.value as SupportCallOutcome)}>
        {SUPPORT_CALL_OUTCOMES.map((o) => (
          <option key={o} value={o}>
            {t(`hosted.operator.support.call.status.${o}`)}
          </option>
        ))}
      </Select>
      <Input id={`${id}-note`} label={t('hosted.operator.support.call.note')} dir="auto" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="button" variant="secondary" size="sm" disabled={close.isPending} onClick={() => close.mutate({ outcome, note: note.trim() || null })}>
        {t('hosted.operator.support.call.recordOutcome')}
      </Button>
      {close.isError && (
        <span className="hp-field-error" role="alert">
          {t('hosted.operator.support.notSaved')}
        </span>
      )}
    </div>
  );
}
