import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { clearBatch, useWatchedBatch } from '../data/booksCheckBatch';
import { batchBannerOf } from '../data/booksCheckRules';
import { useBooksCheckBatch, useBooksCheckEnabled } from '../data/booksCheckQueries';
import { useProfile } from '../session/me';
import '../pages/check/booksCheck.css';

/**
 * MUT-1062 (AC5, ux §1 entry 1): after a batch of three or more receipts finishes reading, Receipts says what the books
 * check found: «{m} matched · {n} need you» and View. It replaces that batch's "to review" toast, polls while the batch
 * is still reading, and goes away when opened or when the batch has nothing to say. Counts only, on every plan.
 */
export function BooksCheckBatchBanner() {
  const profile = useProfile();
  const enabled = useBooksCheckEnabled(profile);
  const batchId = useWatchedBatch(profile.id);
  const batch = useBooksCheckBatch(profile.id, enabled ? batchId : null);
  const { t } = useLanguage();
  const navigate = useNavigate();
  const banner = batchBannerOf(batch.data);
  const settledSilently = batch.data !== undefined && batch.data.state !== 'reading' && banner === null;
  const gone = batch.isError;
  useEffect(() => {
    if (batchId && (settledSilently || gone)) clearBatch(profile.id);
  }, [batchId, settledSilently, gone, profile.id]);
  if (!enabled || !banner) return null;
  const open = () => {
    clearBatch(profile.id);
    void navigate({ to: `/p/${profile.id}/check` } as never);
  };
  return (
    <div className="hp-bc-banner" role="status" data-testid="books-check-banner">
      <span className="hp-bc-banner-text">{t('hosted.booksCheck.banner', { m: banner.matched, n: banner.needYou })}</span>
      <Button variant="secondary" size="sm" onClick={open}>
        {t('hosted.booksCheck.view')}
      </Button>
    </div>
  );
}
