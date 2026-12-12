import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { Currency, SupplierCreditLine } from '../../api/client';
import { useReverseSupplierCredit } from '../../data/supplierCreditQueries';
import { ageBucket } from '../../data/supplierCreditRules';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useToast } from '../Toast';
import { CreditNoteIcon } from '../../../components/icons/generated';

/**
 * MUT-1809 (epic MUT-1402): one applied supplier credit on a bill or an expense: the credit note's number (opening its
 * document), its date and what it took off. A writer can Remove it at once (no confirm step: the credit goes back to the
 * supplier and the amount is owed or spent again; the row is kept on the server, MUT-566).
 */
export function CreditLineRow({
  profileId,
  line,
  currency,
  target,
  canWrite,
  onRemoved,
}: {
  profileId: string;
  line: SupplierCreditLine;
  currency: Currency;
  target: 'bill' | 'expense';
  canWrite: boolean;
  onRemoved: () => void;
}) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const reverse = useReverseSupplierCredit(profileId);
  const name = line.reference ? t('hosted.credits.line', { n: line.reference }) : t('hosted.credits.linePlain');
  const remove = async () => {
    try {
      await reverse.mutateAsync({ creditId: line.creditId, applicationId: line.id });
      void trackPortal('supplier_credit_unapplied', { via: 'line', target, age_days_bucket: ageBucket(`${line.issueDate}T00:00:00Z`, new Date()) });
      showToast(t('hosted.credits.undone'), { tone: 'info' });
      onRemoved();
    } catch {
      showToast(t('hosted.bills.errors.generic'));
    }
  };
  return (
    <li className="hp-bill-payment">
      <span className="hp-bill-payment-main">
        <span className="hp-credit-line-name">
          <CreditNoteIcon size={16} />
          {line.receiptId ? (
            <Link to={`/p/${profileId}/expenses/receipts/${line.receiptId}`} className="hp-link-button press" dir="auto">
              {name}
            </Link>
          ) : (
            <bdi dir="auto">{name}</bdi>
          )}
        </span>
        <span className="hp-bill-payment-meta">{formatDay(line.issueDate, language)}</span>
      </span>
      <DecimalAmount value={line.amount} currency={currency} />
      {canWrite && (
        <button type="button" className="hp-link-button hp-danger press" onClick={() => void remove()} disabled={reverse.isPending}>
          {t('hosted.credits.remove')}
        </button>
      )}
    </li>
  );
}
