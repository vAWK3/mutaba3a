import { useLanguage } from '../../../lib/i18n/core';
import { Drawer } from '../../components/Drawer';
import type { EntryRow } from '../../components/EntriesTable';
import { DecimalAmount } from '../../format/DecimalAmount';
import { RecordQuestionSection } from '../../inquiries/RecordQuestionSection';
import { moneyDay } from './clientBooksRules';

/** MUT-1564: a client's Received for a read-only accountant: what the row says, and the question about it. */
export function IncomeQuestionPane({ profileId, entry, onClose }: { profileId: string; entry: EntryRow; onClose: () => void }) {
  const { t, language } = useLanguage();
  return (
    <Drawer title={t('hosted.inquiry.kind.income')} onClose={onClose} closeLabel={t('common.close')}>
      <p className="hp-receipt-pane-line">
        <bdi dir="auto">{entry.what ?? t('hosted.clientBooks.table.receivedFrom')}</bdi> · <DecimalAmount value={entry.amount} currency={entry.currency} /> · {moneyDay(entry.date, language)}
      </p>
      <RecordQuestionSection side="accountant" profileId={profileId} subject={{ type: 'income_entry', id: entry.incomeId! }} facts={{ expense: false, hasFile: false }} place="record" />
    </Drawer>
  );
}
