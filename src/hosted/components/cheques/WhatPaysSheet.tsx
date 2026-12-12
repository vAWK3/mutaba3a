import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate } from '../../../lib/utils';
import { api, type Bill, type Currency } from '../../api/client';
import { billsKey } from '../../data/billQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { Drawer } from '../Drawer';
import { trackPortal } from '../../analytics/portalAnalytics';
import { clearHandOver, handOverCheque, issuedDraftOf } from './chequeHandOver';
import { billsForCheque, type ChequeDraft } from './chequeForm';
import './cheques.css';

export interface WhatPaysSheetProps {
  profileId: string;
  draft: ChequeDraft;
  currency: Currency;
  onClose: () => void;
}

/**
 * MUT-1827 (ux.md F3): "What does it pay?", opened by the own-cheque card's Record as a payment. The payee's open bills,
 * oldest first, then An expense. A bill opens its Record payment pane with the cheque already read; An expense opens
 * Log expense with the amount, the payee and Cheque filled. Nothing is saved here.
 */
export function WhatPaysSheet({ profileId, draft, currency, onClose }: WhatPaysSheetProps) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const open = useQuery({ queryKey: billsKey(profileId, 'what-pays'), queryFn: () => api.bills(profileId, { status: 'OPEN', limit: 100 }), select: (data) => data.items });
  const bills = useMemo(() => billsForCheque(open.data ?? [], draft.payee, currency), [open.data, draft.payee, currency]);

  const toBill = (bill: Bill) => {
    handOverCheque({ kind: 'bill', billId: bill.id, draft: issuedDraftOf(draft) });
    void trackPortal('cheque_own_recorded', { target: 'bill' });
    void navigate({ to: `/p/${profileId}/expenses`, search: { view: 'bills', bill: bill.id, billPane: 'pay' } } as never);
  };
  const toExpense = () => {
    handOverCheque({ kind: 'expense', draft: issuedDraftOf(draft), currency });
    void trackPortal('cheque_own_recorded', { target: 'expense' });
    void navigate({ to: `/p/${profileId}/expenses`, search: { newExpense: '1' } } as never);
  };

  return (
    <Drawer
      title={t('hosted.cheques.whatPays')}
      onClose={() => {
        clearHandOver();
        onClose();
      }}
      closeLabel={t('common.close')}
    >
      <ul className="hp-what-pays" data-testid="what-pays">
        {bills.map((bill) => (
          <li key={bill.id}>
            <button type="button" className="hp-what-pays-row press" data-testid={`what-pays-bill-${bill.id}`} onClick={() => toBill(bill)}>
              <span dir="auto">{bill.vendor}</span>
              <span className="hp-cheque-detail">{t('hosted.cheques.whatPaysBill', { date: formatDay(bill.issueDate, language), amount: isolate(formatDecimal(bill.outstanding, bill.currency, language)) })}</span>
            </button>
          </li>
        ))}
        <li>
          <Button type="button" variant="secondary" onClick={toExpense} data-testid="what-pays-expense">
            {t('hosted.cheques.whatPaysExpense')}
          </Button>
        </li>
      </ul>
    </Drawer>
  );
}
