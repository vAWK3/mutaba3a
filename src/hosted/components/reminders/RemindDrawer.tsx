import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { WhatsappIcon, WhatsappRtlIcon } from '../../../components/icons/generated';
import { ApiError, type CollectionStage, type Currency, type HostedProfile, type ReminderDraft } from '../../api/client';
import { trackPayMethodsChanged } from '../../analytics/payMethodsAnalytics';
import { trackReminderSent } from '../../analytics/reminderAnalytics';
import { hasBank } from '../../data/payMethodRules';
import { usePayMethods } from '../../data/payMethodQueries';
import { useCustomer, useCustomerSummary } from '../../data/queries';
import { useUpdateCustomer } from '../../data/customerQueries';
import { useRecordReminder, useReminderDraft, useUndoReminder } from '../../data/reminderQueries';
import { composeStepMessage, stageLabelKey } from '../../data/collectionRules';
import { formatDay, todayInZone } from '../../format/dates';
import { composeReminder, daysSince, firstNameOf, lateCurrencies, mailtoUrl, messageLanguageOf, recordedIds, reminderItems, reminderSubject, whatsappUrl, type MessageLanguage, type ReminderChannel, type ReminderPlace } from '../../data/reminderRules';
import { useOnline } from '../../data/useOnline';
import { formatDecimal } from '../../format/DecimalAmount';
import { Drawer } from '../Drawer';
import { PayMethodsPane } from '../payMethods/PayMethodsPane';
import { RequestPayMethods } from '../payMethods/RequestPayMethods';
import { useToast } from '../Toast';
import './remind.css';

/**
 * MUT-2212 (epic MUT-2005, server MUT-2006, W1 final): the one Remind drawer every entry point opens (an Owed row, the
 * customer page, Home's weekly card). It drafts from the server (overdue items of one currency, the contact, the statement
 * link), composes the message in the customer's language from the shared deck (editable), and hands off to the person's
 * own WhatsApp, mail or the clipboard. The send is recorded at the tap; Undo in the toast removes our record only. A
 * reminder inside the last 7 days asks once in place (no dialog). No history in here: it lives collapsed on the customer page.
 */
export interface RemindDrawerProps {
  profile: HostedProfile;
  customerId: string;
  customerName: string;
  /** The Owed row's currency; absent, the first currency the customer is late in. */
  currency?: Currency;
  place: ReminderPlace;
  onClose: () => void;
  /** Home's queue: after a send the queue moves on instead of closing; `skip` moves on without sending. */
  queue?: { index: number; total: number; onNext: () => void; onSkip: () => void };
}

const LANGUAGE_LABELS: Readonly<Record<MessageLanguage, string>> = { ar: 'ع', en: 'EN', he: 'עב' };

export function RemindDrawer(props: RemindDrawerProps) {
  const { t } = useLanguage();
  return (
    <RemindPane
      {...props}
      frame={(body, footer) => (
        <Drawer title={t('hosted.remind.title', { name: props.customerName })} onClose={props.onClose} closeLabel={t('common.close')} footer={footer}>
          {body}
        </Drawer>
      )}
    />
  );
}

/** MUT-2324: the step this send is, when Collections opens the pane. */
export interface RemindStep {
  stage: CollectionStage;
  sequenceId: string;
  deadlineOn: string | null;
}

export interface RemindPaneProps extends RemindDrawerProps {
  /** The frame draws the drawer (or a pane of one) around the body and its footer. */
  frame: (body: ReactNode, footer: ReactNode) => ReactNode;
  step?: RemindStep | undefined;
  /** Final and pre-legal steps: print the letter instead of (or beside) a message. */
  onPrintLetter?: ((language: MessageLanguage) => void) | undefined;
  /** "I called instead": log the step as a call. */
  onCalledInstead?: (() => void) | undefined;
}

/** The Remind drawer's content; `RemindDrawer` frames it as the drawer, the chase drawer (MUT-2324) as its step pane. */
export function RemindPane({ profile, customerId, customerName, currency: given, place, onClose, queue, frame, step, onPrintLetter, onCalledInstead }: RemindPaneProps) {
  const { t, language: ui, direction } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const online = useOnline();
  const ids = useId();
  const summary = useCustomerSummary(profile.id, customerId);
  const customer = useCustomer(profile.id, customerId);
  const lates = useMemo(() => lateCurrencies(summary.data?.currencies ?? []), [summary.data]);
  const [picked, setPicked] = useState<Currency | undefined>(given);
  const currency = picked ?? given ?? lates[0];
  const [language, setLanguage] = useState<MessageLanguage | undefined>(undefined);
  const [draft, setDraft] = useState<ReminderDraft | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  // MUT-2277: this send's ways to pay, as the draft resolved them; null while the ways do not exist for this profile.
  const [ways, setWays] = useState<ReadonlySet<string> | null>(null);
  const [editingWays, setEditingWays] = useState(false);
  const business = usePayMethods(profile.id, draft?.payMethodIds !== undefined);
  const [edited, setEdited] = useState<string | null>(null);
  const [asking, setAsking] = useState<ReminderChannel | null>(null);
  const [adding, setAdding] = useState<'phone' | 'email' | null>(null);
  const [contact, setContact] = useState('');
  const draftMutation = useReminderDraft(profile.id, customerId);
  const record = useRecordReminder(profile.id, customerId);
  const undo = useUndoReminder(profile.id, customerId);
  const update = useUpdateCustomer(profile.id, customerId);
  const asked = useRef('');

  const refetch = useCallback(() => setNonce((n) => n + 1), []);

  // The draft: on open, and when the currency, the message language or a saved contact changes.
  useEffect(() => {
    if (!currency || !online) return;
    const key = `${currency}|${language ?? ''}|${nonce}`;
    if (asked.current === key) return;
    asked.current = key;
    setFailed(false);
    // mutateAsync and a `live` flag, not callbacks on mutate(): React StrictMode (the dev server, release QA) mounts the effect twice
    // and drops a mutate() callback of the first run, which left the drawer on "Loading..." for ever.
    let live = true;
    draftMutation
      .mutateAsync({ currency, language: language ?? 'ar', ...(step ? { stage: step.stage, sequenceId: step.sequenceId } : {}) })
      .then((next) => {
        if (!live) return;
        setDraft(next);
        setTicked(new Set(next.items.map((i) => i.receivableId)));
        setWays(next.payMethodIds ? new Set(next.payMethodIds) : null);
        setEdited(null);
        setAsking(null);
        if (language === undefined) setLanguage(messageLanguageOf(next.language));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      asked.current = '';
    };
    // draftMutation is stable enough: it only reports through the callbacks above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, language, nonce, online]);

  const messageLanguage = language ?? messageLanguageOf(draft?.language);
  const composed = useMemo(() => {
    if (!draft || !currency) return '';
    if (step) {
      return composeStepMessage({ stage: step.stage, language: messageLanguage, firstName: firstNameOf(draft.customerName), business: profile.name, currency, items: draft.items.filter((i) => ticked.has(i.receivableId)), statementUrl: draft.statementUrl, deadlineOn: step.deadlineOn, today: todayInZone(profile.timezone) });
    }
    return composeReminder({ language: messageLanguage, customerName: draft.customerName, business: profile.name, currency, items: draft.items, ticked, statementUrl: draft.statementUrl, hasPayMethods: (ways?.size ?? draft.payMethodIds?.length ?? 0) > 0 });
  }, [draft, currency, messageLanguage, profile.name, profile.timezone, ticked, ways, step]);
  const text = edited ?? composed;
  const shown = draft ? reminderItems({ items: draft.items, ticked }) : [];
  const ready = !!draft && !failed && online && shown.length > 0 && !editingWays;
  const whatsapp = draft ? whatsappUrl(draft.contact.whatsapp, text) : null;
  const mail = draft && currency ? mailtoUrl(draft.contact.email, reminderSubject(messageLanguage, profile.name), text) : null;

  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (next.has(id)) {
      if (next.size > 1) next.delete(id);
    } else next.add(id);
    setTicked(next);
    setEdited(null);
  };

  const toggleWay = (id: string) => {
    if (!ways) return;
    const next = new Set(ways);
    if (!next.delete(id)) next.add(id);
    setWays(next);
    setEdited(null);
  };

  const send = (channel: ReminderChannel) => {
    if (!draft || !currency || !ready) return;
    // The hand-off happens in this tap (a popup blocker lets only that through); the record follows.
    if (channel === 'whatsapp' && whatsapp) window.open(whatsapp, '_blank', 'noopener');
    if (channel === 'email' && mail) window.location.href = mail;
    if (channel === 'copy') void navigator.clipboard?.writeText(text);
    const receivableIds = recordedIds(draft.items, ticked);
    // Only a changed tick set is named (the latest send wins); unchanged, the send follows the customer, then the business.
    const resolved = draft.payMethodIds ?? [];
    const waysChanged = ways !== null && (ways.size !== resolved.length || resolved.some((id) => !ways.has(id)));
    const payMethodIds = waysChanged && ways ? [...ways] : undefined;
    record.mutate(
      { currency, channel, language: messageLanguage, surface: 'portal', ...(step ? { stage: step.stage, sequenceId: step.sequenceId } : {}), ...(receivableIds ? { receivableIds } : {}), ...(payMethodIds ? { payMethodIds } : {}) },
      {
        onSuccess: (done) => {
          trackReminderSent({ place, channel, isRepeat: draft.lastRemindedAt !== null, ...(ways ? { hasPayMethods: ways.size > 0 } : {}) });
          if (payMethodIds && business.data) trackPayMethodsChanged({ scope: 'request', count: payMethodIds.length, hasBank: hasBank(business.data, payMethodIds) });
          const sent = step ? t('hosted.collections.toastRec', { stage: t(stageLabelKey(step.stage)), name: customerName }) : t('hosted.remind.toastReminded', { name: customerName });
          showToast(channel === 'copy' && !step ? t('hosted.remind.toastCopied') : sent, {
            tone: 'info',
            motion: 'undo',
            action: { label: t('hosted.remind.undo'), onAction: () => undo.mutate(done.id) },
          });
          if (queue) queue.onNext();
          else onClose();
        },
        onError: (error) => showToast(error instanceof ApiError ? error.message : t('hosted.remind.linkErr')),
      },
    );
  };

  const onChannel = (channel: ReminderChannel) => {
    if (draft?.askFirst && asking === null) setAsking(channel);
    else send(channel);
  };

  const saveContact = () => {
    const version = customer.data?.version;
    const value = contact.trim();
    if (!value || version === undefined || !adding) return;
    update.mutate(
      { version, body: adding === 'phone' ? { phone: value } : { email: value } },
      {
        onSuccess: () => {
          setAdding(null);
          setContact('');
          refetch();
        },
      },
    );
  };

  const askLine = (): string => {
    if (!draft?.lastRemindedAt || !draft.lastChannel) return '';
    const channel = t(`hosted.remind.channel.${draft.lastChannel}`);
    const days = daysSince(draft.lastRemindedAt, new Date());
    return days === 0 ? t('hosted.remind.askAgainToday', { channel }) : tp('hosted.remind.askAgain', days, { channel });
  };

  const channelButtons = (
    <div className="hp-remind-channels" role="group" aria-label={t('hosted.remind.action')}>
      {onPrintLetter && (
        <Button type="button" variant="secondary" onClick={() => onPrintLetter(messageLanguage)} disabled={!ready} data-testid="remind-letter">
          {t('hosted.collections.printLetter')}
        </Button>
      )}
      {draft && !draft.contact.whatsapp ? (
        <Button type="button" variant="secondary" onClick={() => setAdding('phone')} disabled={!ready}>
          {t('hosted.remind.addMobile')}
        </Button>
      ) : (
        <Button type="button" onClick={() => onChannel('whatsapp')} disabled={!ready} data-testid="remind-whatsapp">
          {direction === 'rtl' ? <WhatsappRtlIcon size={20} /> : <WhatsappIcon size={20} />}
          {t('hosted.remind.whatsapp')}
        </Button>
      )}
      {draft && !draft.contact.email ? (
        <Button type="button" variant="secondary" onClick={() => setAdding('email')} disabled={!ready}>
          {t('hosted.remind.addEmail')}
        </Button>
      ) : (
        <Button type="button" variant="secondary" onClick={() => onChannel('email')} disabled={!ready} data-testid="remind-mail">
          {t('hosted.remind.mail')}
        </Button>
      )}
      <Button type="button" variant="secondary" onClick={() => onChannel('copy')} disabled={!ready} data-testid="remind-copy">
        {t('hosted.remind.copy')}
      </Button>
      {onCalledInstead && (
        <Button type="button" variant="ghost" onClick={onCalledInstead} disabled={!online} data-testid="remind-called">
          {t('hosted.collections.calledInstead')}
        </Button>
      )}
    </div>
  );

  const footer =
    asking !== null ? (
      <div className="hp-remind-ask" role="group" aria-label={askLine()}>
        <p>{askLine()}</p>
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={() => setAsking(null)}>
            {t('common.cancel')}
          </Button>
          <Button type="button" onClick={() => send(asking)} data-testid="remind-again">
            {t('hosted.remind.remindAgain')}
          </Button>
        </div>
      </div>
    ) : (
      channelButtons
    );

  return frame(
      <div className="hp-remind" data-testid="remind-drawer">
        {!online && (
          <p className="hp-banner hp-banner-info" role="status">
            {t('hosted.remind.offline')}
          </p>
        )}
        {failed && online && (
          <div className="hp-banner hp-banner-error" role="alert">
            <span>{t('hosted.remind.linkErr')}</span>
            <Button type="button" variant="ghost" size="sm" onClick={refetch}>
              {t('hosted.remind.retry')}
            </Button>
          </div>
        )}
        {queue && (
          <div className="hp-remind-queue">
            <span>{t('hosted.remind.ofN', { i: queue.index + 1, n: queue.total })}</span>
            <Button type="button" variant="ghost" size="sm" onClick={queue.onSkip} data-testid="remind-skip">
              {t('hosted.remind.skip')}
            </Button>
          </div>
        )}
        {!step && lates.length > 1 && (
          <SegmentedTabs<Currency> label={t('hosted.remind.currencyChoice')} options={lates.map((c) => ({ value: c, label: c }))} value={currency as Currency} onChange={(c) => { setPicked(c); setLanguage(undefined); }} />
        )}
        {draft && draft.items.length === 0 && <p className="hp-muted">{t('hosted.remind.noLate')}</p>}
        {editingWays && (
          <div className="hp-remind-ways" data-testid="remind-ways-pane">
            <PayMethodsPane profile={profile} />
            <Button
              type="button"
              onClick={() => {
                setEditingWays(false);
                refetch();
              }}
            >
              {t('hosted.payMethods.done')}
            </Button>
          </div>
        )}
        {!editingWays && draft && draft.items.length > 0 && currency && (
          <>
            <ul className="hp-remind-items" aria-label={t('hosted.remind.documentsTicked')}>
              {draft.items.map((item) => (
                <li key={item.receivableId}>
                  <label>
                    <input type="checkbox" checked={ticked.has(item.receivableId)} onChange={() => toggle(item.receivableId)} />
                    <span dir="auto">{item.documentNumber ?? formatDay(item.dueDate, ui)}</span>
                    <span className="hp-remind-late">{tp('hosted.remind.lateBy', item.daysLate)}</span>
                    <span className="hp-remind-amount">{formatDecimal(item.outstanding, currency, ui)}</span>
                  </label>
                </li>
              ))}
            </ul>
            <RequestPayMethods profile={profile} ticked={ways} onToggle={toggleWay} disabled={!online} onAdd={() => setEditingWays(true)} />
            <div className="hp-remind-message">
              <div className="hp-remind-message-head">
                <label htmlFor={`${ids}-text`}>{t('hosted.remind.message')}</label>
                <SegmentedTabs<MessageLanguage>
                  label={t('hosted.remind.messageLanguage')}
                  options={(['ar', 'en', 'he'] as const).map((value) => ({ value, label: LANGUAGE_LABELS[value] }))}
                  value={messageLanguage}
                  onChange={(value) => setLanguage(value)}
                />
              </div>
              <textarea id={`${ids}-text`} className="hp-remind-text" dir="auto" rows={9} value={text} onChange={(e) => setEdited(e.target.value)} />
            </div>
            <p className="hp-remind-link" dir="ltr">
              <span className="hp-muted">{t('hosted.remind.statementLink')}</span> {draft.statementUrl}
            </p>
          </>
        )}
        {adding && (
          <div className="hp-remind-contact">
            <Input
              label={adding === 'phone' ? t('hosted.remind.mobile') : t('hosted.remind.email')}
              value={contact}
              dir="ltr"
              inputMode={adding === 'phone' ? 'tel' : 'email'}
              onChange={(e) => setContact(e.target.value)}
            />
            <Button type="button" onClick={saveContact} isLoading={update.isPending} disabled={!contact.trim()}>
              {t('common.save')}
            </Button>
          </div>
        )}
        {!draft && !failed && online && <p className="hp-muted" aria-live="polite">{t('common.loading')}</p>}
      </div>,
    footer,
  );
}
