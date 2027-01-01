import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { IssuedDocument } from '../api/client';
import { usePaymentsOnInvoice, useTakePaymentOff } from '../data/recordedMoneyQueries';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { useToast } from './Toast';
import { moneyMoveErrorText } from './issueErrorText';

/** MUT-2829: the payments "Same payment" put on this tax invoice, each with its Undo; nothing when there are none. */
export function PaymentsOnInvoice({ profileId, doc, canIssue }: { profileId: string; doc: Pick<IssuedDocument, 'id' | 'docType' | 'settled'>; canIssue: boolean }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const on = usePaymentsOnInvoice(profileId, canIssue && doc.docType === 'TAX_INVOICE' && /[1-9]/.test(doc.settled ?? '') ? doc.id : null);
  const off = useTakePaymentOff(profileId);
  if (!on.data || on.data.length === 0) return null;
  return (
    <ul className="hp-settle-list" aria-label={t('hosted.linkedDocs.payment')} data-testid="payments-on-invoice">
      {on.data.map((p) => (
        <li key={p.paymentId} className="hp-settle-row">
          <div className="hp-settle-row-main" id={`hosted-on-invoice-${p.paymentId}`}>
            <span className="hp-settle-row-title">{t('hosted.linkedDocs.payment')}</span>
            <span className="hp-settle-row-amount">
              <bdi dir="ltr">{formatDecimal(p.amount, p.currency, language)}</bdi>
            </span>
          </div>
          <p className="hp-settle-row-meta">{formatDay(p.receivedOn, language)}</p>
          <Button type="button" variant="secondary" size="sm" disabled={off.isPending} aria-describedby={`hosted-on-invoice-${p.paymentId}`} onClick={() => off.mutate({ documentId: doc.id, paymentId: p.paymentId }, { onError: (error) => toast(moneyMoveErrorText(error, t, language)) })}>
            {t('hosted.linkedDocs.undo')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
