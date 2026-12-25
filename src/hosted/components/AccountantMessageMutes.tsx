import { useT } from '../../lib/i18n/core';
import { trackAccountantMessage } from '../analytics/accountantMessageAnalytics';
import { useMessageMutes, useSetMessageMute } from '../data/accountantMessageQueries';
import { AccountantIcon } from '../../components/icons/generated';
import { RowIcon } from './RowIcon';
import { RowGroup, RowSwitch } from './YouRows';

/**
 * MUT-984 (epic MUT-977), You › Notifications: one switch per accountant, «البريد وواتساب». Off means the app only (the
 * message still arrives in the app); the page says nothing more. Hidden while the server's switch is off, or with no
 * accountant who has messaged the person; a removed accountant's row is gone with the server's list.
 */
export function AccountantMessageMutes() {
  const t = useT();
  const mutes = useMessageMutes();
  const set = useSetMessageMute();
  const items = mutes.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <RowGroup label={t('hosted.msg.client.mutes')}>
      {items.map((item) => {
        const pending = set.isPending && set.variables?.accountantUserId === item.accountantUserId;
        const on = pending ? !set.variables.muted : !item.muted;
        return (
          <RowSwitch
            key={item.accountantUserId}
            lead={<RowIcon icon={AccountantIcon} />}
            label={`${item.accountantName} · ${t('hosted.msg.client.mute')}`}
            on={on}
            busy={pending}
            onToggle={() =>
              set.mutate(
                { accountantUserId: item.accountantUserId, muted: on },
                { onSuccess: (answer) => answer.muted && trackAccountantMessage('client_acct_msg_muted', { source: 'settings' }) },
              )
            }
          />
        );
      })}
    </RowGroup>
  );
}
