import { ExternalLinkIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { fixUrlOf, type MissingItem } from '../data/malafatFirm';
import { noteFixOpened, type FixPlace } from '../data/malafatReturn';

/**
 * MUT-727 (epic MUT-713, ux F1b): Fix in Malafat. The Partner's link opens Malafat on the field in a new tab; MTB3A stays
 * where it was, and re-reads the setup when the person comes back to the tab (no polling, no toast). The label names the
 * item for a screen reader; the server leaves `fixUrl` out for a Bookkeeper, so there is no link for them to render.
 */
export function MalafatFixLink({ item, items, place, label, variant = 'link' }: { item: MissingItem; items: readonly MissingItem[] | undefined; place: FixPlace; label?: string; variant?: 'link' | 'primary' }) {
  const t = useT();
  const href = fixUrlOf(item);
  if (!href) return null;
  const name = t(`hosted.malafat.item.${item.item}`);
  return (
    <a
      className={variant === 'primary' ? 'hp-link-button hp-mf-fix hp-mf-fix--primary' : 'hp-link hp-mf-fix'}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('hosted.malafat.fixAria', { item: name })}
      data-testid={`malafat-fix-${item.item}`}
      onClick={() => noteFixOpened(item, items, place)}
    >
      {label ?? t('hosted.malafat.fix')}
      <ExternalLinkIcon size={14} className="hp-mf-fix-icon" />
    </a>
  );
}
