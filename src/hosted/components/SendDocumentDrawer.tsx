import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { CloseIcon } from '../../components/icons/generated';
import { Input } from '../../components/ui/Input';
import { api, ApiError, type HostedProfile, type IssuedDocument, type SendIssuedDocumentRequest } from '../api/client';
import { trackDocumentSent } from '../analytics/documentSent';
import { createAttemptKey, type AttemptKey } from '../data/attemptKey';
import { useSendIssuedDocument } from '../data/issuedQueries';
import { profileKey } from '../session/me';
import { Drawer } from './Drawer';
import { SettleFooter } from './SettleFields';
import { useToast } from './Toast';

/**
 * MUT-1411, MUT-1582 (server MUT-1435, consent MUT-1184): send an issued document by email, to the customer and to extra
 * addresses. Each address is a chip, checked on Enter, comma or blur (at most five, duplicates ignored). An address with no
 * consent on record carries its own tick, and Send waits for it (or for the address to be removed). One Send is one POST per
 * address, each with its own Idempotency-Key, so a retry sends once; a partial failure keeps the drawer and Try again resends
 * only the addresses that did not go. Closing sends nothing.
 */

/** The wording version the consent box shows; the server stores it so the wording can change without a server change. */
export const CONSENT_WORDING_VERSION = 'v1';
export const MAX_RECIPIENTS = 5;
const FORM_ID = 'hosted-send-document-form';
/** The same shape the server accepts (a basic address check); the server has the last word. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const isEmail = (value: string) => EMAIL_SHAPE.test(value) && value.length <= 254;

type Outcome = 'sent' | 'failed' | 'limited' | 'consent';

export interface SendDocumentDrawerProps {
  profile: HostedProfile;
  document: Pick<IssuedDocument, 'id' | 'customerId'>;
  /** The customer's email, when it has one: the first chip, and never overwritten by a send. */
  customerEmail: string | null;
  online: boolean;
  /** Closed without sending anything more (✕, Escape, Cancel). `sentAny`: some address already went. */
  onClose: (sentAny: boolean) => void;
  /** Every address went. `count` of them. */
  onSent: (count: number) => void;
}

export function SendDocumentDrawer({ profile, document: doc, customerEmail, online, onClose, onSent }: SendDocumentDrawerProps) {
  const { t } = useLanguage();
  const toast = useToast();
  const send = useSendIssuedDocument(profile.id);
  const [recipients, setRecipients] = useState<string[]>(customerEmail && isEmail(customerEmail.trim().toLowerCase()) ? [customerEmail.trim().toLowerCase()] : []);
  const [draft, setDraft] = useState('');
  const [draftInvalid, setDraftInvalid] = useState(false);
  const [agreed, setAgreed] = useState<ReadonlySet<string>>(new Set());
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Outcome>>(new Map());
  const [busy, setBusy] = useState(false);
  // "Save to customer": on by default, only while the customer has no email; the first address that goes saves it.
  const [saveFirst, setSaveFirst] = useState(true);
  // One attempt per address: the key follows the body, so a retry after a lost answer replays the first send.
  const attempts = useRef(new Map<string, AttemptKey>());

  const consents = useQueries({
    queries: recipients.map((address) => ({
      queryKey: profileKey(profile.id, 'document-consent', address),
      queryFn: () => api.documentConsents(profile.id, address),
      staleTime: 0,
    })),
  });
  const consentOf = (index: number) => {
    const q = consents[index];
    return { reading: !q || q.isPending, onRecord: q?.data?.contacts[0]?.current.state === 'GIVEN' };
  };
  const asksFor = (address: string, index: number) => !consentOf(index).reading && !consentOf(index).onRecord && outcomes.get(address) !== 'sent';
  const pending = recipients.filter((address) => outcomes.get(address) !== 'sent');
  const consentWaiting = recipients.some((address, index) => outcomes.get(address) !== 'sent' && (consentOf(index).reading || (asksFor(address, index) && !agreed.has(address))));
  const blocked = pending.length === 0 || consentWaiting || !online || busy;

  const addDraft = (): boolean => {
    const address = draft.trim().replace(/,$/, '').trim().toLowerCase();
    if (address === '') return true;
    if (!isEmail(address)) {
      setDraftInvalid(true);
      return false;
    }
    if (recipients.length < MAX_RECIPIENTS && !recipients.includes(address)) setRecipients([...recipients, address]);
    setDraft('');
    setDraftInvalid(false);
    return true;
  };
  const onDraftKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addDraft();
    }
  };
  const remove = (address: string) => {
    setRecipients(recipients.filter((a) => a !== address));
    setOutcomes((m) => new Map([...m].filter(([a]) => a !== address)));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!addDraft()) return;
    // A typed address that has not been checked yet joins before the send; the next render has its consent read.
    if (blocked) return;
    setBusy(true);
    const results = new Map(outcomes);
    // The customer's own address is saved to the customer only when it had none: the first address, once.
    let saveToCustomer = saveFirst && !customerEmail && !!doc.customerId;
    for (const address of pending) {
      const attempt = attempts.current.get(address) ?? createAttemptKey();
      attempts.current.set(address, attempt);
      const body: SendIssuedDocumentRequest = {
        channel: 'EMAIL',
        to: address,
        ...(asksFor(address, recipients.indexOf(address)) && agreed.has(address) ? { consent: { method: 'ELECTRONIC' as const, wordingVersion: CONSENT_WORDING_VERSION, source: 'portal' } } : {}),
        ...(saveToCustomer ? { saveToCustomer: true } : {}),
      };
      saveToCustomer = false;
      try {
        await send.mutateAsync({ documentId: doc.id, body, key: attempt.keyFor(body) });
        attempt.succeeded();
        results.set(address, 'sent');
      } catch (error) {
        results.set(address, error instanceof ApiError && error.status === 429 ? 'limited' : error instanceof ApiError && error.code === 'DIGITAL_CONSENT_REQUIRED' ? 'consent' : 'failed');
      }
    }
    setOutcomes(results);
    setBusy(false);
    const sentCount = recipients.filter((a) => results.get(a) === 'sent').length;
    if (sentCount > 0) trackDocumentSent('email', sentCount);
    if (sentCount === recipients.length) {
      toast(sentCount === 1 ? t('hosted.issue.send.sent', { email: recipients[0]! }) : t('hosted.issue.send.sentMore', { email: recipients[0]!, n: String(sentCount - 1) }));
      onSent(sentCount);
    }
  };

  const failedAny = [...outcomes.values()].some((o) => o !== 'sent');
  const limited = [...outcomes.values()].includes('limited');
  const sentAny = [...outcomes.values()].includes('sent');
  const label = pending.length > 1 ? t('hosted.issue.send.goN', { n: String(pending.length) }) : failedAny ? t('hosted.issue.send.retry') : t('hosted.issue.send.go');

  return (
    <Drawer
      title={t('hosted.issue.send.title')}
      onClose={() => onClose(sentAny)}
      closeLabel={t('common.close')}
      footer={<SettleFooter formId={FORM_ID} onCancel={() => onClose(sentAny)} disabled={blocked} saving={busy} label={label} />}
    >
      <form id={FORM_ID} className="hp-send-form" onSubmit={(e) => void submit(e)} noValidate>
        {recipients.length > 0 && (
          <ul className="hp-send-chips" aria-label={t('hosted.issue.send.to')}>
            {recipients.map((address, index) => {
              const outcome = outcomes.get(address);
              return (
                <li key={address} className="hp-send-recipient" data-state={outcome ?? 'idle'}>
                  <span className="hp-send-chip">
                    <bdi dir="ltr">{address}</bdi>
                    {outcome === 'failed' || outcome === 'limited' || outcome === 'consent' ? <em className="hp-send-notsent">{t('hosted.issue.send.notSent')}</em> : null}
                    <button type="button" className="hp-send-chip-x" aria-label={t('hosted.issue.send.remove', { email: address })} onClick={() => remove(address)} disabled={busy}>
                      <CloseIcon width={14} height={14} aria-hidden />
                    </button>
                  </span>
                  {(asksFor(address, index) || outcome === 'consent') && (
                    <label className="hp-send-consent">
                      <input
                        type="checkbox"
                        checked={agreed.has(address)}
                        onChange={(e) => setAgreed((set) => (e.target.checked ? new Set([...set, address]) : new Set([...set].filter((a) => a !== address))))}
                        data-testid="send-consent"
                      />
                      <span>{t('hosted.issue.send.consentFor', { email: address })}</span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {recipients.length < MAX_RECIPIENTS ? (
          <Input
            label={recipients.length === 0 ? t('hosted.issue.send.to') : t('hosted.issue.send.add')}
            id="hp-send-to"
            type="email"
            value={draft}
            dir="ltr"
            inputMode="email"
            autoComplete="off"
            maxLength={254}
            autoFocus={recipients.length === 0}
            onChange={(e) => {
              setDraft(e.target.value);
              setDraftInvalid(false);
            }}
            onKeyDown={onDraftKey}
            onBlur={() => void addDraft()}
            error={draftInvalid ? t('hosted.issue.send.invalid') : undefined}
          />
        ) : (
          <p className="hp-muted">{t('hosted.issue.send.max', { n: String(MAX_RECIPIENTS) })}</p>
        )}
        {!customerEmail && doc.customerId && recipients.length > 0 && (
          <label className="hp-send-consent">
            <input type="checkbox" checked={saveFirst} onChange={(e) => setSaveFirst(e.target.checked)} data-testid="send-save-to-customer" />
            <span>{t('hosted.issue.send.saveToCustomer')}</span>
          </label>
        )}
        {failedAny && (
          <p className="input-error-message" role="alert" data-testid="send-failed">
            {limited ? t('hosted.issue.send.limited') : [...outcomes.values()].includes('consent') ? t('hosted.issue.send.consentNeeded') : t('hosted.issue.send.failed')}
          </p>
        )}
      </form>
    </Drawer>
  );
}
