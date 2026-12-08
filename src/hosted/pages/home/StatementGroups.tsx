import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Expense, NeedsReceiptPage as NeedsPage, StatementListItem } from '../../api/client';
import { formatDay } from '../../format/dates';
import { HomeGroup } from './HomeGroup';
import { useNeedsCountLabels } from '../../data/needsReceiptCounts';

/** How many entries the Needs receipt group names; See all opens the list. */
export const NEEDS_RECEIPT_SHOWN = 3;

/** Statement to review (MUT-794): a read is waiting for its Confirm. Rows to review as a count; See all opens it (one) or the list. */
export function StatementToReviewGroup({ profileId, reads }: { profileId: string; reads: StatementListItem[] }) {
  const { t } = useLanguage();
  const tp = useTp();
  const rows = reads.reduce((n, r) => n + (r.rows ?? 0), 0);
  const only = reads.length === 1 ? reads[0] : null;
  const to = only ? `/p/${profileId}/expenses/statements/${only.id}` : `/p/${profileId}/expenses/statements`;
  return (
    <HomeGroup
      title={tp('hosted.statements.homeToReview', rows)}
      count={reads.length}
      countLabel={tp('hosted.statements.homeToReview', rows)}
      seeAll={{ to, label: t('hosted.home.seeAll'), name: t('hosted.statements.title') }}
    >
      <span className="sr-only">{t('hosted.statements.title')}</span>
    </HomeGroup>
  );
}

/** Needs receipt (MUT-794): entries a statement made with no receipt yet: their count and the newest few, never an amount. */
export function NeedsReceiptGroup({ profileId, page, items }: { profileId: string; page: NeedsPage | undefined; items: Expense[] }) {
  const { t, language } = useLanguage();
  const { text, label } = useNeedsCountLabels(page);
  return (
    <HomeGroup
      title={t('hosted.statements.needs.title')}
      count={text}
      countLabel={label}
      seeAll={{ to: `/p/${profileId}/expenses/needs-receipt`, label: t('hosted.home.seeAll'), name: t('hosted.statements.needs.title') }}
    >
      <ul className="hp-home-people">
        {items.slice(0, NEEDS_RECEIPT_SHOWN).map((e) => (
          <li key={e.id}>
            <span dir="auto">{e.title ?? e.vendor ?? '—'}</span>
            <span className="hp-home-late-neutral">{formatDay(e.occurredOn, language)}</span>
          </li>
        ))}
      </ul>
    </HomeGroup>
  );
}
