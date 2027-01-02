import { hasTopBarConversation } from '../conversations/conversationRules';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { usePortalNav } from '../session/features';
import { navKindOf } from './places';
import { useProfileDrawers } from './ProfileDrawers';
import { ringColorOf } from './YouIsland';
import { useUnreadByProfile } from '../conversations/useConversations';
import { useDotPhase } from '../support/useSupport';
import { useShownName } from '../data/businessName';

/** The chip's id: the sheet returns focus to it, and `aria-controls` points the other way at the sheet's. */
export const PROFILE_CHIP_ID = 'hp-profile-chip';
export const PROFILE_SHEET_ID = 'hp-profile-sheet';

/**
 * The profile chip (MUT-1389, Model 2 "two handles"): `● Rana Studio ▾` beside the section pill. The dot is the profile's
 * colour (`ringColorOf`, the hash that used to ring the You island), the name its own, cut with an ellipsis; on the
 * Glance, which spans profiles, it reads All profiles. One tap opens the sheet (`?profiles=1`); a second, or Escape,
 * or a tap outside, closes it and focus returns here. A button, never a link: it opens a dialog.
 */
export function ProfileChip({ profile, glance, name: shownName }: { profile: HostedProfile | null; glance: boolean; /** MUT-2540: the accountant's desk names itself. */ name?: string }) {
  const bizName = useShownName();
  const t = useT();
  const nav = usePortalNav();
  const drawers = useProfileDrawers();
  const open = drawers.state.profiles === true;
  const unread = useUnreadByProfile();
  // MUT-2617: with the sidebar on, an owner's unread conversation is said once, on the top bar's Conversation button
  const dot = useDotPhase(!glance && profile !== null && !(nav && hasTopBarConversation(profile)) && (unread.get(profile.id) ?? 0) > 0);
  const name = shownName ?? (glance || !profile ? t('hosted.shell.chip.allProfiles') : nav && navKindOf(profile) === 'you' ? t('hosted.nav.you') : bizName(profile));
  return (
    <button
      type="button"
      id={PROFILE_CHIP_ID}
      className="hp-profile-chip hp-glass press"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? PROFILE_SHEET_ID : undefined}
      aria-label={t('hosted.shell.chip.label', { name })}
      onClick={() => (open ? drawers.close() : drawers.openProfiles())}
    >
      <span className="hp-profile-chip-dot" style={glance || !profile ? undefined : { background: ringColorOf(profile.id) }} aria-hidden="true" />
      <span className="hp-profile-chip-name" dir="auto">
        {name}
      </span>
      {dot && <span className={`hp-support-unread-dot hp-dot-${dot}`} role="img" aria-label={t('hosted.msg.client.unread')} data-testid="chip-unread-dot" />}
      <span className="hp-profile-chip-caret" aria-hidden="true">
        ▾
      </span>
    </button>
  );
}
