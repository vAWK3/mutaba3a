import { useState, type FormEvent } from 'react';
import { Input } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, type HostedProfile, type IssuedDocument, type SendIssuedDocumentRequest } from '../api/client';
import { trackDocumentSent } from '../analytics/documentSent';
import { useAttemptKey } from '../data/attemptKey';
import { useDigitalConsent, useSendIssuedDocument } from '../data/issuedQueries';
import { Drawer } from './Drawer';
import { SettleFooter } from './SettleFields';
import { useToast } from './Toast';

/**
 * MUT-1411 (server MUT-1435, consent MUT-1184): send an issued document to the customer's email. To is prefilled from the
 * customer. The consent box shows only while no consent is on record for that address; the address is saved on the
 * customer when it had none. A send is one action: the same Idempotency-Key is reused while the body is unchanged, so a
 * retry after a failure sends once.
 */

/** The wording version the consent box shows; the server stores it so the wording can change without a server change. */
export const CONSENT_WORDING_VERSION = 'v1';
const FORM_ID = 'hosted-send-document-form';
/** The same shape the server accepts (a basic address check); the server has the last word. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export interface SendDocumentDrawerProps {
  profile: HostedProfile;
  document: Pick<IssuedDocument, 'id' | 'customerId'>;
  /** The customer's email, when it has one: prefilled, and never overwritten by a send. */
  customerEmail: string | null;
  online: boolean;
  onClose: () => void;
  onSent: () => void;
}

export function SendDocumentDrawer({ profile, document: doc, customerEmail, online, onClose, onSent }: SendDocumentDrawerProps) {
  const { t } = useLanguage();
  const toast = useToast();
  const attempt = useAttemptKey();
  const send = useSendIssuedDocument(profile.id);
  const [to, setTo] = useState(customerEmail ?? '');
  const [agreed, setAgreed] = useState(false);
  const [refusedForConsent, setRefusedForConsent] = useState(false);
  const address = to.trim().toLowerCase();
  const valid = EMAIL_SHAPE.test(address) && address.length <= 254;
  const consent = useDigitalConsent(profile.id, valid ? address : null);
  const onRecord = consent.data?.contacts[0]?.current.state === 'GIVEN';
  // Asked until the read says it is on record; a failed read asks too (the server decides).
  const askConsent = valid && !consent.isPending && !onRecord;
  const consentRead = valid && consent.isPending;
  const blocked = !valid || consentRead || (askConsent && !agreed) || !online;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (blocked || send.isPending) return;
    const body: SendIssuedDocumentRequest = {
      channel: 'EMAIL',
      to: address,
      ...(askConsent && agreed ? { consent: { method: 'ELECTRONIC' as const, wordingVersion: CONSENT_WORDING_VERSION, source: 'portal' } } : {}),
      ...(!customerEmail && doc.customerId ? { saveToCustomer: true } : {}),
    };
    send.mutate(
      { documentId: doc.id, body, key: attempt.keyFor(body) },
      {
        onSuccess: () => {
          attempt.succeeded();
          trackDocumentSent('email');
          toast(t('hosted.issue.send.sent', { email: address }));
          onSent();
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'DIGITAL_CONSENT_REQUIRED') setRefusedForConsent(true);
        },
      },
    );
  };

  const error = send.error;
  const failure = !error
    ? null
    : error instanceof ApiError && error.status === 429
      ? t('hosted.issue.send.limited')
      : error instanceof ApiError && error.code === 'DIGITAL_CONSENT_REQUIRED'
        ? t('hosted.issue.send.consentNeeded')
        : t('hosted.issue.send.failed');

  return (
    <Drawer
      title={t('hosted.issue.send.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={<SettleFooter formId={FORM_ID} onCancel={onClose} disabled={blocked || send.isPending} saving={send.isPending} label={t('hosted.issue.send.go')} />}
    >
      <form id={FORM_ID} className="hp-send-form" onSubmit={submit} noValidate>
        <Input
          label={t('hosted.issue.send.to')}
          id="hp-send-to"
          type="email"
          value={to}
          dir="ltr"
          inputMode="email"
          autoComplete="off"
          maxLength={254}
          onChange={(e) => {
            setTo(e.target.value);
            setAgreed(false);
            setRefusedForConsent(false);
          }}
          error={to.trim() !== '' && !valid ? t('hosted.issue.send.invalid') : undefined}
        />
        {(askConsent || refusedForConsent) && (
          <label className="hp-send-consent">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} data-testid="send-consent" />
            <span>{t('hosted.issue.send.consent')}</span>
          </label>
        )}
        {failure && (
          <p className="input-error-message" role="alert" data-testid="send-failed">
            {failure}
          </p>
        )}
      </form>
    </Drawer>
  );
}
