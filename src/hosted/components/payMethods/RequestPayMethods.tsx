import { Button } from '../../../components/ui/Button';
import { CheckIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { canEditPayMethods, choosableMethods, showsPayMethods } from '../../data/payMethodRules';
import { usePayMethods } from '../../data/payMethodQueries';
import { useMe } from '../../session/me';
import './payMethods.css';

/**
 * MUT-2277: the "Ways to pay" row of one send (the Remind drawer and the statement's Copy link): a chip per way the
 * business has on, ticked as the draft resolved them (this send's ticks, else the customer's, else the business's).
 * A tap unticks one for this send only; none at all is allowed. Nothing set up: one quiet "+ Ways to pay" for those who
 * can set them up, and it never blocks sending. Hidden while the ways do not exist for this profile (flag off, personal).
 * `ticked` is null until the send's resolved set is known.
 */
export interface RequestPayMethodsProps {
  profile: HostedProfile;
  ticked: ReadonlySet<string> | null;
  onToggle: (id: string) => void;
  disabled?: boolean;
  /** Opens the settings pane in place; absent, no add action is offered. */
  onAdd?: () => void;
}

export function RequestPayMethods({ profile, ticked, onToggle, disabled = false, onAdd }: RequestPayMethodsProps) {
  const { t } = useLanguage();
  const features = useMe().user.features;
  const list = usePayMethods(profile.id, showsPayMethods(profile, features));
  if (!list.isSuccess || ticked === null) return null;
  const ways = choosableMethods(list.data, [...ticked]);
  if (ways.length === 0) {
    return onAdd && canEditPayMethods(profile) ? (
      <div className="hp-ways-send">
        <Button type="button" variant="ghost" size="sm" onClick={onAdd} data-testid="add-ways-to-pay">
          {t('hosted.payMethods.addWays')}
        </Button>
      </div>
    ) : null;
  }
  return (
    <div className="hp-ways-send" data-testid="request-ways">
      <span id="hp-ways-send-label">{t('hosted.payMethods.title')}</span>
      <ul className="hp-ways-chips" aria-labelledby="hp-ways-send-label">
        {ways.map((m) => (
          <li key={m.id}>
            <button type="button" className="hp-ways-chip" aria-pressed={ticked.has(m.id)} disabled={disabled} onClick={() => onToggle(m.id)}>
              {ticked.has(m.id) && <CheckIcon size={16} />}
              {t(`hosted.payMethods.kind.${m.kind}`)}
            </button>
          </li>
        ))}
      </ul>
      {ticked.size === 0 && <span>{t('hosted.payMethods.noneForSend')}</span>}
    </div>
  );
}
