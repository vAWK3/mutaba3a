import { useLanguage } from '../../../lib/i18n/core';
import { useToast } from '../../components/Toast';
import { useSetClientManager } from '../../data/clientManagerQueries';

/**
 * MUT-1552: a partner names a client's account manager from the client drawer, or clears it (back to the partners).
 * Staff and everyone else see the name only.
 */
interface ManagerPickerProps {
  profileId: string;
  managerUserId: string | null | undefined;
  choices: ReadonlyArray<{ userId: string; name: string }>;
  canEdit: boolean;
}

export function ManagerPicker({ profileId, managerUserId, choices, canEdit }: ManagerPickerProps) {
  const { t } = useLanguage();
  const showToast = useToast();
  const set = useSetClientManager();
  const current = managerUserId ?? '';
  const name = choices.find((c) => c.userId === managerUserId)?.name ?? t('hosted.desk.manager.partners');
  return (
    <div className="hp-client-fact" data-testid="client-manager">
      <dt>{t('hosted.desk.cols.manager')}</dt>
      <dd>
        {canEdit ? (
          <select
            value={current}
            disabled={set.isPending}
            aria-label={t('hosted.desk.cols.manager')}
            onChange={(e) => set.mutate({ profileId, managerUserId: e.target.value || null }, { onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }) })}
          >
            <option value="">{t('hosted.desk.manager.partners')}</option>
            {choices.map((c) => (
              <option key={c.userId} value={c.userId}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <bdi dir="auto">{name}</bdi>
        )}
      </dd>
    </div>
  );
}
