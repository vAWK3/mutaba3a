import type { ReactNode } from 'react';
import { useT } from '../../lib/i18n/core';
import { DrawerFrame } from '../../components/ui/drawer/DrawerFrame';
import { LockIcon } from '../../components/icons/generated';
import type { HelpFeature } from '../../content/guides/features';
import { HelpButton } from '../help/HelpButton';

/**
 * The portal's slide-over (MUT-44 design brief §6a point 5). The portal may
 * not import src/components/drawers/** ("the portal has its own shell and no
 * drawers", hosted-portal.md §2), so both builds render the shared
 * `DrawerFrame` from `components/ui` (MUT-80): the same classes, springs,
 * drag and focus handling as the local app's drawer (brief HP1).
 */
export interface DrawerProps {
  title: string;
  /** An icon before the title. */
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel: string;
  /**
   * MUT-361 (review R3): a write drawer on a profile the lapse gate holds read-only. It still opens (the details are a
   * read), with a note saying why, and no footer: Save and Delete are gone. The drawer itself wraps its form fields in
   * `ReadOnlyFields`, so reads inside it (a receipt's Download) keep working.
   */
  readOnly?: boolean;
  /** MUT-509 (DESIGN.md): `wide` for a review beside an original (the invoice inbox); the original stacks on a phone. */
  size?: 'wide' | 'document';
  /** MUT-1243: a record drawer's "?": Help for this feature, beside Close. */
  help?: HelpFeature;
}

export function Drawer({ readOnly = false, footer, children, size, help, ...frame }: DrawerProps) {
  return (
    <DrawerFrame {...frame} headerExtra={help ? <HelpButton feature={help} place="drawer" /> : undefined} footer={readOnly ? undefined : footer} className={size === 'wide' ? 'hp-drawer-wide' : size === 'document' ? 'hp-drawer-document' : undefined}>
      {readOnly && <ReadOnlyDrawerNote />}
      {children}
    </DrawerFrame>
  );
}

function ReadOnlyDrawerNote() {
  const t = useT();
  return (
    <p className="hp-readonly" role="note">
      <LockIcon className="hp-banner-icon" />
      <span>{t('hosted.billing.gate.drawerNote')}</span>
    </p>
  );
}

/** MUT-361: a drawer's form fields, disabled together while the profile is read-only. Layout-neutral otherwise. */
export function ReadOnlyFields({ readOnly, children }: { readOnly: boolean; children: ReactNode }) {
  if (!readOnly) return <>{children}</>;
  return (
    <fieldset className="hp-readonly-fields" disabled>
      {children}
    </fieldset>
  );
}
