import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { api } from '../api/client';
import { MAIL_PREFS_KEY } from './MailPrefsGroup';
import { EmailIcon } from '../../components/icons/generated';
import { RowIcon } from './RowIcon';
import { RowGroup, RowSwitch } from './YouRows';

/**
 * MUT-2525 (ADR-767): You › Notifications, the approval notices' switch (push only, so not under Email). Shown only where
 * the server answers `teamNotices` (APPROVAL_NOTICES on).
 */
export function TeamNoticesGroup() {
  const t = useT();
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: MAIL_PREFS_KEY, queryFn: ({ signal }) => api.mailPrefs(signal), retry: false });
  const change = useMutation({
    mutationFn: (on: boolean) => api.setMailPref('teamNotices', on),
    onMutate: () => queryClient.cancelQueries({ queryKey: MAIL_PREFS_KEY }),
    onSuccess: (answer) => queryClient.setQueryData(MAIL_PREFS_KEY, (old: typeof state.data) => (old ? { ...old, teamNotices: { on: answer.on } } : old)),
  });
  const saved = state.data?.teamNotices;
  if (!saved) return null;
  const on = change.isPending ? change.variables : saved.on;
  return (
    <RowGroup label={t('hosted.mailPrefs.teamGroup')}>
      <RowSwitch lead={<RowIcon icon={EmailIcon} />} label={t('hosted.mailPrefs.kind.teamNotices')} on={on} busy={change.isPending} onToggle={() => change.mutate(!saved.on)} />
      {change.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
