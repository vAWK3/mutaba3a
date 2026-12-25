import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { RowButton, RowGroup } from '../components/YouRows';
import { useConversationDoor } from './useConversationDoor';

/**
 * MUT-1712 (alternative A, the second door): «المحادثة» at the top of a profile's Accountant section, where the profile
 * has a conversation, or (MUT-1732) an active accountant to start one with.
 */
export function ProfileConversationRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const open = useConversationDoor(profile.id, 'profile');
  if (!open) return null;
  return (
    <RowGroup>
      <RowButton label={t('hosted.conv.open')} onClick={open} />
    </RowGroup>
  );
}
