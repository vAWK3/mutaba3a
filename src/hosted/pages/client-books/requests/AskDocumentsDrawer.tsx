import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useLanguage } from '../../../../lib/i18n/core';
import { Button } from '../../../../components/ui/Button';
import { DateField } from '../../../../components/ui/DateField';
import { SegmentedControl } from '../../../../components/ui/SegmentedControl';
import { todayLocalISO } from '../../../../lib/dates';
import { api, type AccountantClientWithStats, type DocumentRequestLink, type DocumentRequestOptions } from '../../../api/client';
import { Drawer } from '../../../components/Drawer';
import { Skeleton, Unreachable } from '../../../components/QueryView';
import { useToast } from '../../../components/Toast';
import { useAttemptKey } from '../../../data/attemptKey';
import { useMonthRefused, useRefetchRequests, useRequestOptions, useRequestUsage } from '../../../data/requestQueries';
import { LinkAndCode } from './LinkAndCode';
import { BiggerPlan, MonthBanner, MonthUsedUp } from './MonthLimit';
import { Problem } from './Problem';
import { askBody, askValid, biggerPlanUrl, choiceNamed, choicesOf, leftThisMonth, monthRefusal, NAME_MAX, requestProblem, typedKey, usedUp, type Month, type MonthRefusal } from './requestRules';
import { useShownName } from '../../../data/businessName';

/**
 * MUT-1850 (Basel 2026-12-25, side A): what to ask a client for and how it reaches them. By email Makhzan sends it; by
 * link and code the two are shown once, here, to pass on. MUT-2591 (side A): how many requests are left this month; when
 * they are used up it says so in place of the form, or beside it once something was typed.
 */
interface Props {
  client: AccountantClientWithStats;
  onClose: () => void;
  /** The request is made: show it. */
  onMade: (requestId: string) => void;
}

export function AskDocumentsDrawer({ client, onClose, onMade }: Props) {
  const { t } = useLanguage();
  const options = useRequestOptions(client.profileId, true);
  const month = useRequestUsage(client.profileId);
  if (options.data?.canSend) return <AskForm client={client} options={options.data} month={month.data} onClose={onClose} onMade={onMade} />;
  return (
    <Drawer title={t('hosted.docRequests.ask')} onClose={onClose} closeLabel={t('common.close')}>
      {options.isError ? <Unreachable onRetry={() => void options.refetch()} /> : options.isPending ? <Skeleton rows={6} /> : <Problem code="off" />}
    </Drawer>
  );
}

function AskForm({ client, options, month, onClose, onMade }: Props & { options: DocumentRequestOptions; month: Month }) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const ids = useId();
  const showToast = useToast();
  const refetch = useRefetchRequests(client.profileId);
  const monthRefused = useMonthRefused(client.profileId);
  const attempt = useAttemptKey();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [byEmail, setByEmail] = useState(true);
  const [email, setEmail] = useState(options.recipient.email ?? '');
  const [name, setName] = useState(options.recipient.name ?? client.ownerName ?? '');
  const [askName] = useState(() => name === '');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [refused, setRefused] = useState<MonthRefusal | null>(null);
  const [made, setMade] = useState<{ requestId: string; link: DocumentRequestLink } | null>(null);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // Send goes while it sends and when the month is full, and a plan button goes when it isn't: the keyboard stays in the drawer.
  const full = usedUp(month);
  const whoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) whoRef.current?.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
  }, [sending, full]);

  const phone = options.recipient.phone ?? client.contactPhone ?? client.ownerPhone ?? null;
  if (made) {
    return (
      <Drawer
        title={t('hosted.docRequests.linkAndCode')}
        onClose={onClose}
        closeLabel={t('common.close')}
        footer={
          <Button type="button" className="hp-req-main" onClick={() => onMade(made.requestId)}>
            {t('hosted.docRequests.done')}
          </Button>
        }
      >
        <p className="hp-muted">
          <bdi dir="auto">{bizName(client)}</bdi> · <bdi dir="auto">{name}</bdi>
        </p>
        <LinkAndCode link={made.link} phone={phone} language={options.language} />
      </Drawer>
    );
  }

  const choices = choicesOf(options, added, language);
  const form = { ticked: choices.filter((c) => ticked.has(c.key)), name, byEmail, email, dueOn, language: options.language };
  const tick = (key: string, on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const addName = (event: FormEvent) => {
    event.preventDefault();
    const value = typed.trim().replace(/\s+/g, ' ');
    if (!value) return;
    const known = choiceNamed(options, added, value);
    if (!known) setAdded((list) => [...list, value]);
    tick(known ?? typedKey(value), true);
    setTyped('');
  };

  const send = async () => {
    if (!askValid(form) || sending) return;
    const body = askBody(form);
    setProblem(null);
    setRefused(null);
    setSending(true);
    try {
      const request = await api.askForDocuments(client.profileId, body, attempt.keyFor(body));
      attempt.succeeded();
      void refetch();
      if (byEmail) {
        showToast(t('hosted.docRequests.sent'), { tone: 'info' });
        if (open.current) onMade(request.id);
        return;
      }
      try {
        const link = await api.documentRequestLink(client.profileId, request.id, false);
        setMade({ requestId: request.id, link });
      } catch (error) {
        // The request exists: its own drawer offers a new link and code.
        showToast(t(`hosted.docRequests.problem.${requestProblem(error)}`));
        if (open.current) onMade(request.id);
      }
    } catch (error) {
      const refusal = monthRefusal(error);
      if (refusal) {
        setRefused(refusal);
        monthRefused(refusal);
        return;
      }
      const code = requestProblem(error);
      setProblem(code);
      if (code === 'typeGone' || code === 'off') void refetch();
    } finally {
      setSending(false);
    }
  };

  const who = (
    <div ref={whoRef} className="hp-req-month">
      <p className="hp-muted">
        <bdi dir="auto">{bizName(client)}</bdi>
        {name && !askName && (
          <>
            {' · '}
            <bdi dir="auto">{name}</bdi>
          </>
        )}
      </p>
      {month && !usedUp(month) && (
        <p className="hp-muted" data-testid="request-month-left">
          {t('hosted.docRequests.month.left', { n: String(leftThisMonth(month)) })}
        </p>
      )}
    </div>
  );
  const planUrl = biggerPlanUrl(month);
  // Nothing typed yet: the form gives way. Otherwise it stays, whichever came first, the typing or the number.
  const untouched = ticked.size === 0 && added.length === 0 && typed === '' && dueOn === '' && byEmail && email === (options.recipient.email ?? '') && (!askName || name === '');
  if (full && untouched) {
    return (
      <Drawer title={t('hosted.docRequests.ask')} onClose={onClose} closeLabel={t('common.close')} footer={planUrl ? <BiggerPlan url={planUrl} /> : undefined}>
        <div className="hp-req-form">
          {who}
          <MonthUsedUp nextMonthStartsOn={month.nextMonthStartsOn} />
        </div>
      </Drawer>
    );
  }
  // Refused, and the month can't be read: what the refusal said is all there is, and Send stays to try again.
  const said = full ? month : month ? null : refused;

  return (
    <Drawer
      title={t('hosted.docRequests.ask')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <>
          {said && !sending && <MonthBanner nextMonthStartsOn={said.nextMonthStartsOn} refused={refused !== null} />}
          {full && !sending ? (
            planUrl && <BiggerPlan url={planUrl} />
          ) : (
            <Button type="button" className="hp-req-main" disabled={!askValid(form)} isLoading={sending} onClick={() => void send()} data-testid="request-send">
              {t(byEmail ? 'hosted.docRequests.send' : 'hosted.docRequests.createLink')}
            </Button>
          )}
        </>
      }
    >
      <div className="hp-req-form">
        {who}
        <Problem code={problem} />
        <fieldset className="hp-req-ticks">
          <legend className="sr-only">{t('hosted.docRequests.documents')}</legend>
          {choices.map((choice) => (
            <label key={choice.key} className="hp-req-tick">
              <input type="checkbox" checked={ticked.has(choice.key)} onChange={(e) => tick(choice.key, e.target.checked)} />
              <bdi dir="auto">{choice.label}</bdi>
            </label>
          ))}
        </fieldset>
        <form className="hp-req-add" onSubmit={addName} noValidate>
          <input className="input" dir="auto" maxLength={NAME_MAX} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={t('hosted.docRequests.other')} placeholder={t('hosted.docRequests.other')} data-testid="request-other" />
          <Button type="submit" variant="secondary" disabled={!typed.trim()}>
            {t('hosted.docRequests.add')}
          </Button>
        </form>
        {options.manageUrl && (
          <a href={options.manageUrl} target="_blank" rel="noopener noreferrer" className="hp-link-button">
            {t('hosted.papers.manageTypes')}
          </a>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-due`}>
            {t('hosted.docRequests.due')}
          </label>
          <DateField id={`${ids}-due`} value={dueOn} onValueChange={setDueOn} min={todayLocalISO()} />
        </div>
        <SegmentedControl<'email' | 'link'>
          ariaLabel={t('hosted.docRequests.how')}
          className="hp-req-how"
          value={byEmail ? 'email' : 'link'}
          onChange={(mode) => setByEmail(mode === 'email')}
          options={[
            { value: 'email', label: t('hosted.docRequests.byEmail') },
            { value: 'link', label: t('hosted.docRequests.byLink') },
          ]}
        />
        {askName && (
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-name`}>
              {t('hosted.docRequests.name')}
            </label>
            <input id={`${ids}-name`} className="input" dir="auto" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        {byEmail && (
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-email`}>
              {t('hosted.docRequests.email')}
            </label>
            <input id={`${ids}-email`} className="input" type="email" dir="ltr" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} data-testid="request-email" />
          </div>
        )}
      </div>
    </Drawer>
  );
}
