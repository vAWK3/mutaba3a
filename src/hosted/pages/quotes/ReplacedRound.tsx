import { useLanguage } from '../../../lib/i18n/core';

/** MUT-2545: an earlier round says it was replaced, and opens the one that stands now. */
export function ReplacedRound({ latestId, onOpen }: { latestId: string; onOpen: (documentId: string) => void }) {
  const { t } = useLanguage();
  return (
    <p className="hp-issued-line" role="status" data-testid="quote-replaced">
      {t('hosted.quotesPage.replaced')}{' '}
      <button type="button" className="hp-link-button" onClick={() => onOpen(latestId)}>
        {t('hosted.quotesPage.openLatest')}
      </button>
    </p>
  );
}
