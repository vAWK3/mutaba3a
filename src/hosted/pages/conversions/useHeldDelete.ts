import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api } from '../../api/client';
import { useToast } from '../../components/Toast';
import { profileKey } from '../../session/me';

/**
 * MUT-2550: delete with Undo, as a held write (MUT-2206): the row leaves at once, and the delete is sent when the Undo
 * leaves the screen. Undo sends nothing.
 */
export function useHeldDelete(profileId: string) {
  const { t } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  const show = (id: string) => setHidden((old) => new Set([...old].filter((x) => x !== id)));

  const remove = (id: string) => {
    setHidden((old) => new Set([...old, id]));
    showToast(t('hosted.conversionsPlace.deleted'), {
      tone: 'info',
      motion: 'undo',
      action: {
        label: t('hosted.conversionsPlace.undo'),
        onAction: () => {
          void trackPortal('conversion_delete_undone', {});
          show(id);
        },
      },
      onClose: () => {
        api.deleteConversion(profileId, id).then(
          () => void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'conversions') }),
          () => {
            show(id);
            showToast(t('hosted.conversionsPlace.deleteFailed'));
          },
        );
      },
    });
  };

  return { hidden, remove };
}
