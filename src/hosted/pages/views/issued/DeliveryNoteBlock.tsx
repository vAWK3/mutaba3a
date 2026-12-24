import { useState } from 'react';
import { Badge } from '../../../../components/ui/Badge';
import { Button } from '../../../../components/ui/Button';
import { Input } from '../../../../components/ui/Input';
import { useLanguage } from '../../../../lib/i18n/core';
import type { IssuedDocument } from '../../../api/client';
import { StateChip } from '../../../components/StateChip';
import { useToast } from '../../../components/Toast';
import { useAttemptKey } from '../../../data/attemptKey';
import { quantitySummary } from '../../../data/deliveryNote';
import { useNoteMark } from '../../../data/noteMark';
import { useCancelPaymentRequest } from '../../../data/issuedQueries';
import { formatDay, formatInstant } from '../../../format/dates';

/**
 * MUT-2171 (epic MUT-2133, pick C): the parts of a delivery note's document page that differ: the status line (date, exit
 * time and the cancelled badge, no money), the Quantities fact and the cancel panel. A note is cancelled like a quote
 * (the same route; its number stays used).
 */
export function DeliveryNoteStatusLine({ doc }: { doc: IssuedDocument }) {
  const { t, language } = useLanguage();
  const cancelled = doc.deliveryNote?.status === 'CANCELLED';
  return (
    <p className="hp-issued-line" role="status" data-testid="issued-status-line">
      <span>
        {formatDay(doc.documentDate, language)}
        {doc.exitTime && (
          <>
            {' · '}
            <bdi dir="ltr">{doc.exitTime}</bdi>
          </>
        )}
      </span>
      {cancelled && (
        <StateChip tone="neutral" testId="issued-status">
          {t('hosted.issue.state.CANCELLED')}
        </StateChip>
      )}
    </p>
  );
}

/** The Quantities fact: per unit as typed, never money unless prices were added (then the total, without VAT). */
export function DeliveryNoteQuantities({ doc }: { doc: IssuedDocument }) {
  const { t } = useLanguage();
  const address = typeof doc.customer.address === 'string' ? doc.customer.address : '';
  return (
    <>
      {address && (
        <div data-testid="issued-address">
          <dt>{t('hosted.deliveryNote.address')}</dt>
          <dd dir="auto">{address}</dd>
        </div>
      )}
    <div data-testid="issued-quantities">
      <dt>{t('hosted.deliveryNote.quantities')}</dt>
      <dd>
        <bdi dir="auto">{quantitySummary(doc.lines, 6)}</bdi>
      </dd>
    </div>
    </>
  );
}

export function DeliveryNoteCancelPanel({ profileId, doc, title, onClose }: { profileId: string; doc: IssuedDocument; title: string; onClose: () => void }) {
  const { t } = useLanguage();
  const toast = useToast();
  const cancel = useCancelPaymentRequest(profileId);
  const attempt = useAttemptKey();
  const [reason, setReason] = useState('');
  return (
    <section className="hp-issued-cancel" aria-labelledby="hp-note-cancel-title" data-testid="delivery-note-cancel-panel">
      <h2 id="hp-note-cancel-title">{`${t('hosted.deliveryNote.cancel')} · ${title}`}</h2>
      <Input label={t('hosted.issue.paymentRequest.reason')} id="hp-note-cancel-reason" value={reason} dir="auto" maxLength={300} onChange={(e) => setReason(e.target.value)} />
      <div className="hp-issued-actions">
        <Button
          variant="danger"
          isLoading={cancel.isPending}
          data-testid="delivery-note-cancel-confirm"
          onClick={() =>
            cancel.mutate(
              { documentId: doc.id, reason: reason.trim() || null, key: attempt.keyFor({ cancel: doc.id }) },
              {
                onSuccess: () => {
                  attempt.succeeded();
                  onClose();
                },
                onError: () => toast(t('hosted.issue.failed')),
              },
            )
          }
        >
          {t('hosted.deliveryNote.cancel')}
        </Button>
        <Button variant="secondary" onClick={onClose} autoFocus>
          {t('common.close')}
        </Button>
      </div>
    </section>
  );
}

/** A cancelled note's record (CX number, date, reason), as a cancelled quote shows its own. */
export function DeliveryNoteCancelledLine({ doc }: { doc: IssuedDocument }) {
  const { t, language } = useLanguage();
  const c = doc.deliveryNote?.cancellation;
  if (!c) return null;
  return (
    <p data-testid="delivery-note-cancelled">
      {t('hosted.issue.paymentRequest.cancelledLine', { number: c.displayNumber, date: formatInstant(c.cancelledAt, language) })}
      {c.reason ? ` · ${c.reason}` : ''}
    </p>
  );
}

/** MUT-2568: a note marked not for invoice says so, and can be brought back or invoiced from here. */
export function DeliveryNoteMarkLine({ profileId, doc, canIssue, onMakeInvoice }: { profileId: string; doc: IssuedDocument; canIssue: boolean; onMakeInvoice?: (() => void) | undefined }) {
  const { t } = useLanguage();
  const mark = useNoteMark(profileId);
  if (!doc.deliveryNote?.notForInvoice || doc.deliveryNote.status === 'CANCELLED') return null;
  return (
    <div className="hp-issued-actions" data-testid="delivery-note-mark">
      <Badge variant="neutral">{t('hosted.documentsDue.notForInvoice')}</Badge>
      {canIssue && (
        <>
          <button type="button" className="hp-link-button press" disabled={mark.busy} onClick={() => mark.set(doc.id, false, 'note_page')} data-testid="delivery-note-back-to-invoice">
            {t('hosted.documentsDue.back')}
          </button>
          {onMakeInvoice && (
            <Button size="sm" variant="secondary" onClick={onMakeInvoice} data-testid="delivery-note-make-invoice">
              {t('hosted.moneyPages.makeInvoice')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
