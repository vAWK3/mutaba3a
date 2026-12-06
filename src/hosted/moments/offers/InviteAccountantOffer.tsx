import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { Scene } from '../../components/Scene';
import { usePeriodStatus } from '../../data/periodStatusQueries';
import { todayInZone, todayLocalISO } from '../../format/dates';
import { periodCardOf } from '../../pages/home/periodCardRules';
import { useOptionalProfile } from '../../session/me';
import { answerMoment } from '../momentLedger';
import type { NextMoment } from '../momentStore';
import { TipFrame, type TipVariant } from '../TipFrame';

/**
 * MUT-609 (epic MUT-1222, ADR-443; ux.md; Basel picked "Inside the pause", 2026-12-04): the invite-your-accountant offer, drawn in
 * the same two places as a tip (the card after a save, the notice on idle Home) with Claude Design D2 `tip-invite-accountant`.
 * A title and three answers, nothing else (no benefit line, and no "Fewer like this": its own I don't have an accountant is
 * the way to end it). The server decides when (`inviteAccountantEligible`) and keeps the three-offer cap in ADR-383's state:
 *
 *   Invite                     `accept`, then the invite drawer on the profile's Sharing page
 *   Not now                    `later`: hidden until the next period
 *   I don't have an accountant `stop`: ends for good; Sharing keeps one quiet "Have an accountant now?" row
 *   ✕ or Esc                   `ignored`: spends one of the three offers
 */
export function InviteAccountantOffer({ variant, moment, leaving }: { variant: TipVariant; moment: NextMoment; leaving: boolean }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const profile = useOptionalProfile();
  const profileId = moment.payload.profileId ?? profile?.id ?? null;
  const status = usePeriodStatus(profileId ?? '', profileId !== null);
  // The period the offer is about, in the person's words; without the period status the title keeps to the plain line.
  const period = periodCardOf(status.data ?? null, profile ? todayInZone(profile.timezone) : todayLocalISO(), new Date(), language)?.words ?? null;
  const title = period ? t('hosted.tips.inviteAccountant.title', { period }) : t('hosted.tips.inviteAccountant.titlePlain');

  const answer = (value: 'accept' | 'later' | 'stop' | 'ignored') => answerMoment(moment.id, value);
  // The drawer opens once the answer is recorded: leaving Home first would read as the notice closed untouched (ignored).
  const invite = () => {
    void answer('accept').then(() => {
      if (profileId) void navigate({ to: `/p/${profileId}/you/sharing`, search: { invite: true } } as never);
    });
  };

  return (
    <TipFrame
      variant={variant}
      momentId={moment.id}
      leaving={leaving}
      title={title}
      art={(size) => <Scene name="tip-invite-accountant" size={size} />}
      onClose={() => void answer('ignored')}
      actions={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={invite}>
            {t('hosted.tips.inviteAccountant.invite')}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => void answer('later')}>
            {t('hosted.tips.notNow')}
          </Button>
          <button type="button" className="hp-link-button hp-tip-fewer press" onClick={() => void answer('stop')}>
            {t('hosted.tips.inviteAccountant.noAccountant')}
          </button>
        </>
      }
    />
  );
}
