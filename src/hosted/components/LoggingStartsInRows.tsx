import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { trackDefaultProfileChosen } from '../analytics/portalAnalytics';
import { api, type Me } from '../api/client';
import { visibleProfiles } from '../data/visibleProfiles';
import { ME_KEY, useMe } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { RadioCards } from './RadioCards';
import { RowGroup } from './YouRows';

/**
 * MUT-2124 (epic MUT-2120, ADR-638): Settings › Ways to log › Logging starts in. One radio list of the profiles the person
 * sees (a hidden Personal is not one), saved to the server at once: the choice is theirs, on every device, and `/`
 * opens it. Absent signed out (no account to keep it on) and with a single profile (nothing to choose). A failed save is
 * said in place and the list keeps what the server has; the event goes out only once the server stored the pick.
 */
const NAME = 'logging-starts-in';
const LABEL_ID = 'logging-starts-in-label';

export function LoggingStartsInRows() {
  const t = useT();
  const me = useMe();
  const local = useIsLocalMode();
  const queryClient = useQueryClient();
  const choose = useMutation({
    mutationFn: (profileId: string) => api.updateProfilePreferences({ defaultProfileId: profileId }),
    onSuccess: (answer, profileId) => {
      queryClient.setQueryData<Me>(ME_KEY, (current) => (current ? { ...current, user: { ...current.user, defaultProfileId: answer.defaultProfileId } } : current));
      const chosen = me.profiles.find((p) => p.id === profileId);
      trackDefaultProfileChosen(chosen?.isPersonalDefault ? 'personal' : 'business', 'settings');
    },
  });
  const shown = visibleProfiles(me, me.profiles);
  if (local || shown.length < 2) return null;
  const current = choose.isPending && choose.variables ? choose.variables : (me.user.defaultProfileId ?? '');
  return (
    <>
      <RowGroup>
        <h2 id={LABEL_ID} className="hp-you-group-label">
          {t('hosted.settings.landing.title')}
        </h2>
        <RadioCards
          name={NAME}
          labelledBy={LABEL_ID}
          options={shown.map((p) => ({ value: p.id, label: p.name }))}
          value={shown.some((p) => p.id === current) ? current : ''}
          onChange={(id) => choose.mutate(id)}
        />
      </RowGroup>
      {choose.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.receiptAi.saveFailed')}
        </p>
      )}
    </>
  );
}
