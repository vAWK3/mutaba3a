import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { BooksMonth } from '../../data/booksMonths';
import { stateOf } from './booksRules';

/** A month's state in one word or number: Closed, Ready, or what is left. */
export function BooksStateChip({ month }: { month: BooksMonth }) {
  const { t } = useLanguage();
  const tp = useTp();
  const state = stateOf(month);
  return (
    <Badge variant={state === 'left' ? 'warning' : 'success'} size="sm" data-state={state}>
      {state === 'closed' ? t('hosted.close.closed') : state === 'ready' ? t('hosted.sharing.download.ready') : tp('hosted.books.left', month.left)}
    </Badge>
  );
}
