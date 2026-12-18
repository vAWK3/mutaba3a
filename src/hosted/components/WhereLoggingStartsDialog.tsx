import { useId, useState } from 'react';
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BlockingDialog } from '../../components/ui/BlockingDialog';
import { useT } from '../../lib/i18n/core';
import { trackDefaultProfileChosen } from '../analytics/portalAnalytics';
import { api, type HostedProfile, type Me } from '../api/client';
import { visibleProfiles } from '../data/visibleProfiles';
import { ME_KEY, useMe } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { RadioCards } from './RadioCards';

/**
 * MUT-2134 (epic MUT-2120, ADR-638, wireframe A): the first expense or income, with two or more shown profiles and no
 * default, asks once which profile logging starts in. One BlockingDialog over the dimmed page (the entry's drawer stays
 * mounted behind it): the shown profiles, business first, then Not now. A pick is saved to the server at once, so it
 * holds on every device and the question never comes back; the entry then opens on that profile. Not now leaves the
 * entry as it is (the landing order decides) and the question comes back on the next entry. Absent signed out and with
 * a single shown profile.
 */
const NAME = 'logging-starts-in-first-entry';

/** An entry drawer is open when the address asks for a new expense or a new income (every Add button and tile does). */
function opensEntry(search: Record<string, unknown>): boolean {
  return Boolean(search.newExpense) || Boolean(search.newIncome);
}

export function WhereLoggingStartsDialog({ profile }: { profile: Pick<HostedProfile, 'id'> }) {
  const t = useT();
  const titleId = useId();
  const me = useMe();
  const local = useIsLocalMode();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const { pathname, href } = useLocation();
  // The address a person said Not now at: the same entry is not asked again, the next one is.
  const [dismissedAt, setDismissedAt] = useState<string | null>(null);
  const choose = useMutation({
    mutationFn: (profileId: string) => api.updateProfilePreferences({ defaultProfileId: profileId }),
    onSuccess: (answer, profileId) => {
      queryClient.setQueryData<Me>(ME_KEY, (current) => (current ? { ...current, user: { ...current.user, defaultProfileId: answer.defaultProfileId } } : current));
      const chosen = me.profiles.find((p) => p.id === profileId);
      trackDefaultProfileChosen(chosen?.isPersonalDefault ? 'personal' : 'business', 'first_entry');
      if (profileId !== profile.id) void navigate({ to: pathname.replace(`/p/${profile.id}`, `/p/${profileId}`), search: search as never, replace: true } as never);
    },
  });
  const shown = visibleProfiles(me, me.profiles);
  if (local || shown.length < 2 || me.user.defaultProfileId || !opensEntry(search) || dismissedAt === href) return null;
  // Business profiles first, Personal last: the order the landing falls back on.
  const options = [...shown.filter((p) => !p.isPersonalDefault), ...shown.filter((p) => p.isPersonalDefault)].map((p) => ({ value: p.id, label: p.name }));
  return (
    <BlockingDialog labelledBy={titleId} className="hp-card hp-signin-card hp-terms-dialog">
      <h2 id={titleId}>{t('hosted.settings.landing.title')}</h2>
      <RadioCards name={NAME} labelledBy={titleId} options={options} value="" onChange={(id) => !choose.isPending && choose.mutate(id)} />
      {choose.isError && <p role="status">{t('hosted.receiptAi.saveFailed')}</p>}
      <button type="button" className="hp-link-button" onClick={() => setDismissedAt(href)}>
        {t('hosted.settings.landing.notNow')}
      </button>
    </BlockingDialog>
  );
}
