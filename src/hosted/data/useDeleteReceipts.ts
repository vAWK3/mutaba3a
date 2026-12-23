import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { useToast } from '../components/Toast';
import { holdReceiptDelete, type DeletePlace } from './heldReceiptDelete';

/**
 * MUT-430: delete To-review files with an Undo, no confirm (phone parity, ADR-461). The files leave at once; the toast
 * holds the DELETEs for its 6 s and sends them when it goes; a second delete replaces the toast, which sends the first
 * at once. `onUndo` runs after the files are back (the review page returns to its file).
 */
export function useDeleteReceipts(profileId: string) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const queryClient = useQueryClient();
  return (ids: string[], place: DeletePlace, onUndo?: () => void) => {
    if (ids.length === 0) return;
    const held = holdReceiptDelete({
      profileId,
      ids,
      place,
      queryClient,
      onRefused: ({ failed, filed }) => {
        if (failed.length > 0) showToast(place === 'review' ? t('hosted.receipts.review.deleteFailed') : tp('hosted.receipts.library.deleteFailedSome', failed.length));
        else if (filed.length > 0) showToast(t('hosted.receipts.review.deleteFiled'));
      },
    });
    showToast(place === 'review' ? t('hosted.receipts.review.deleted') : tp('hosted.receipts.library.deleted', ids.length), {
      tone: 'info',
      motion: 'undo',
      drain: true,
      action: {
        label: t('hosted.booksCheck.undo'),
        onAction: () => {
          held.cancel();
          onUndo?.();
        },
      },
      onClose: held.send,
    });
  };
}
