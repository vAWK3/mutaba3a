import { useLanguage } from '../../lib/i18n/core';
import type { OwedInvoice, RecordedPayment } from '../data/recordedMoney';
import { formatDay } from '../format/dates';
import { MoneyQuestion } from './MoneyQuestion';

/** What is asked now: which owed invoice the money is for, then whether it is a payment recorded already (for that invoice, when one was picked). */
export type MoneyAsked = { step: 'invoices'; invoices: OwedInvoice[]; payments: RecordedPayment[] } | { step: 'payments'; payments: RecordedPayment[]; invoiceId: string | null };

/** MUT-2829 (ADR-828): asked once, after Issue is pressed, and only with something to ask; the drawer's own button goes on without it. */
export function RecordedMoneyQuestion({ asked, busy, only, onInvoice, onSame }: { asked: MoneyAsked; busy: boolean; only?: string | undefined; onInvoice: (invoice: OwedInvoice) => void; onSame: (payment: RecordedPayment) => void }) {
  const { t, language } = useLanguage();
  if (asked.step === 'invoices') {
    const { invoices } = asked;
    return (
      <MoneyQuestion
        key="invoices"
        testId="owed-invoice"
        title={t(invoices.length === 1 ? 'hosted.recordedMoney.one' : 'hosted.recordedMoney.several')}
        action={t('hosted.recordedMoney.thisInvoice')}
        busy={busy}
        only={only}
        onPick={(id) => onInvoice(invoices.find((i) => i.documentId === id)!)}
        rows={invoices.map((i) => ({ id: i.documentId, title: `${t('hosted.issue.types.TAX_INVOICE')} ${i.number}`, amount: i.outstanding, currency: i.currency, meta: formatDay(i.documentDate, language) }))}
      />
    );
  }
  return (
    <MoneyQuestion
      key="payments"
      testId="recorded-payment"
      title={t('hosted.lookalike.title')}
      action={t('hosted.booksCheck.lib.samePayment')}
      busy={busy}
      only={only}
      onPick={(id) => onSame(asked.payments.find((p) => p.id === id)!)}
      rows={asked.payments.map((p) => ({ id: p.id, title: formatDay(p.receivedOn, language), amount: p.samePayment === 'PUT_ON_INVOICE' ? p.unapplied : p.amount, currency: p.currency, meta: [p.receipt ? `${t('hosted.issue.types.RECEIPT')} ${p.receipt.number}` : null, t(`hosted.payments.method.${p.method}`)].filter(Boolean).join(' · ') }))}
    />
  );
}
