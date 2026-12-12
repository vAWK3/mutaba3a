import { ErrorIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { fixUrlOf, requiredMissing, type MissingItem } from '../data/malafatFirm';
import { MalafatFixLink } from './MalafatFix';
import type { FixPlace } from '../data/malafatReturn';

/**
 * MUT-727 (ux F4): what a Malafat firm still lacks to issue, in the issue drawer's banner slot. Each item links to its
 * Malafat field (a Partner); a Bookkeeper gets the items and who completes them, no links. Butter, never rose.
 */
export function MalafatMissing({ items, place = 'drawer' }: { items: readonly MissingItem[] | undefined; place?: FixPlace }) {
  const t = useT();
  const required = requiredMissing(items);
  if (required.length === 0) return null;
  const linked = required.some((i) => fixUrlOf(i) !== null);
  return (
    <div className="hp-banner hp-banner-warning hp-mf-banner" role="status" data-testid="malafat-missing">
      <ErrorIcon className="hp-banner-icon" />
      <div className="hp-mf-banner-body">
        <p>
          <b>{t('hosted.malafat.missingInMalafat')}</b>
        </p>
        <ul className="hp-mf-list">
          {required.map((item) => (
            <li key={item.item} data-testid={`malafat-missing-${item.item}`}>
              <span>{t(`hosted.malafat.item.${item.item}`)}</span>
              <MalafatFixLink item={item} items={items} place={place} />
            </li>
          ))}
        </ul>
        {!linked && <p className="hp-muted">{t('hosted.malafat.askPartner')}</p>}
      </div>
    </div>
  );
}
