import { useRouter } from '@tanstack/react-router';
import type { HelpFeature } from '../../content/guides/features';
import { HelpArIcon, HelpIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { useAccountDrawers } from '../shell/AccountDrawers';

/**
 * MUT-1243 (help pattern, MUT-1445): the "?" a page head or a record drawer head carries. It opens the Help drawer for
 * its feature over the page (`?help=<feature>`); closing it returns to the page as it was, focus on this button. The
 * Arabic portal shows the Arabic-mark glyph. `place` only picks the placement: in a page head it sits on the trailing
 * edge of the head; in a drawer head beside Close.
 */
export function HelpButton({ feature, place }: { feature: HelpFeature; place: 'page' | 'drawer' }) {
  // A drawer rendered with no router around it (a unit test of the drawer alone) has nowhere to open Help: no button.
  const router = useRouter({ warn: false });
  if (!router) return null;
  return <HelpButtonInRouter feature={feature} place={place} />;
}

function HelpButtonInRouter({ feature, place }: { feature: HelpFeature; place: 'page' | 'drawer' }) {
  const { t, language } = useLanguage();
  const { openHelp } = useAccountDrawers();
  const Icon = language === 'ar' ? HelpArIcon : HelpIcon;
  return (
    <button type="button" className={`hp-help-button hp-help-button-${place} press`} aria-label={t('hosted.help.open')} onClick={() => openHelp(feature)} data-testid="help-button">
      <Icon size={22} />
    </button>
  );
}
