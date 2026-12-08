import { useLanguage } from '../../../lib/i18n/core';
import { HomeGroup } from './HomeGroup';

/**
 * MUT-1062 (ux §1): Needs you gains «{n} to fix», a count and never an amount (home shows no totals); it opens Spent ›
 * Books check. The caller hides it at zero; Starter and trial see it too (the count is honest, the page is the teaser).
 */
export function BooksCheckGroup({ profileId, count }: { profileId: string; count: number }) {
  const { t } = useLanguage();
  return (
    <HomeGroup
      title={t('hosted.booksCheck.title')}
      count={count}
      countLabel={t('hosted.booksCheck.toFix', { n: count })}
      seeAll={{ to: `/p/${profileId}/check`, label: t('hosted.home.seeAll'), name: t('hosted.booksCheck.title') }}
    >
      {null}
    </HomeGroup>
  );
}
