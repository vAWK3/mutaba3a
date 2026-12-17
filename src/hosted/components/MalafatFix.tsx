import type { MouseEvent } from 'react';
import { useRouter } from '@tanstack/react-router';
import { ExternalLinkIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { appFixOf, fixUrlOf, hrefOfAppFix, type MissingItem } from '../data/malafatFirm';
import { noteFixOpened, type FixPlace } from '../data/malafatReturn';

/**
 * MUT-727 (epic MUT-713, ux F1b): Fix in Malafat. The Partner's link opens Malafat on the field in a new tab; MTB3A stays
 * where it was, and re-reads the setup when the person comes back to the tab (no polling, no toast). The label names the
 * item for a screen reader; the server leaves `fixUrl` out for a Bookkeeper, so there is no link for them to render.
 *
 * MUT-1883 (ADR-542): an item fixed in MTB3A (branding, Business details) reads Complete and opens its page of this
 * portal in this tab, with the router, for every role that sees it.
 */
export function MalafatFixLink({ item, items, place, profileId, label, variant = 'link' }: { item: MissingItem; items: readonly MissingItem[] | undefined; place: FixPlace; profileId: string; label?: string; variant?: 'link' | 'primary' }) {
  const t = useT();
  const router = useRouter({ warn: false });
  const className = variant === 'primary' ? 'hp-link-button hp-mf-fix hp-mf-fix--primary' : 'hp-link hp-mf-fix';
  const name = t(`hosted.malafat.item.${item.item}`);
  const app = appFixOf(item, profileId);
  if (app) {
    const open = (event: MouseEvent<HTMLAnchorElement>) => {
      noteFixOpened(item, items, place);
      if (!router || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      void router.navigate({ to: app.to, search: app.search as never });
    };
    return (
      <a className={className} href={hrefOfAppFix(app)} aria-label={`${label ?? t('hosted.malafat.fixHere')} · ${name}`} data-testid={`malafat-fix-${item.item}`} data-fix-in="mtb3a" onClick={open}>
        {label ?? t('hosted.malafat.fixHere')}
      </a>
    );
  }
  const href = fixUrlOf(item);
  if (!href) return null;
  return (
    <a
      className={className}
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
