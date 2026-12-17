import { ErrorIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { fixable, fixedInMtb3a, requiredMissing, type MissingItem } from '../data/malafatFirm';
import { MalafatFixLink } from './MalafatFix';
import type { FixPlace } from '../data/malafatReturn';

/**
 * MUT-727 (ux F4): what a Malafat firm still lacks to issue, in the issue drawer's banner slot. Each item links to its
 * Malafat field (a Partner); a Bookkeeper gets the items and who completes them, no links. Butter, never rose.
 * MUT-1883: an item fixed in MTB3A links to its page here for every role, and the heading names Malafat only while
 * something is still Malafat's.
 */
export function MalafatMissing({ items, profileId, place = 'drawer' }: { items: readonly MissingItem[] | undefined; profileId: string; place?: FixPlace }) {
  const t = useT();
  const required = requiredMissing(items);
  if (required.length === 0) return null;
  const inMalafat = required.filter((i) => !fixedInMtb3a(i));
  const unlinked = inMalafat.some((i) => !fixable(i));
  return (
    <div className="hp-banner hp-banner-warning hp-mf-banner" role="status" data-testid="malafat-missing">
      <ErrorIcon className="hp-banner-icon" />
      <div className="hp-mf-banner-body">
        <p>
          <b>{t(inMalafat.length > 0 ? 'hosted.malafat.missingInMalafat' : 'hosted.malafat.missing')}</b>
        </p>
        <ul className="hp-mf-list">
          {required.map((item) => (
            <li key={item.item} data-testid={`malafat-missing-${item.item}`}>
              <span>{t(`hosted.malafat.item.${item.item}`)}</span>
              <MalafatFixLink item={item} items={items} place={place} profileId={profileId} />
            </li>
          ))}
        </ul>
        {unlinked && <p className="hp-muted">{t('hosted.malafat.askPartner')}</p>}
      </div>
    </div>
  );
}
