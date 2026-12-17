import { useEffect, useState, type RefObject } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { MoreActionsMenu, type MoreAction } from './MoreActionsMenu';
import { StateChip } from './StateChip';
import type { ChipTone } from '../pages/views/issuedStatus';

export interface BarMain {
  label: string;
  onSelect: () => void;
  busy?: boolean;
  disabled?: boolean;
}

/**
 * MUT-1590 (layout B): the bar pinned to the bottom of the issued document's page: the state chip (compact, only once
 * the status line has scrolled out of view, narrow screens), the Actions menu and the one main button. The bar is
 * solid at rest and turns translucent only while the page scrolls under it. `statusRef` is the status line it watches.
 */
export function IssuedActionBar({ main, actions, statusRef, chip, owed }: { main: BarMain; actions: readonly MoreAction[]; statusRef: RefObject<HTMLElement | null>; chip: { label: string; tone: ChipTone }; owed: string | null }) {
  const { t } = useLanguage();
  const [statusVisible, setStatusVisible] = useState(true);

  useEffect(() => {
    const el = statusRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setStatusVisible(entries.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, [statusRef]);

  return (
    <div className={`hp-issued-bar${statusVisible ? '' : ' hp-issued-bar--scrolled'}`} data-testid="issued-bar">
      {!statusVisible && (chip.label || owed) && (
        <span className="hp-issued-bar-chip" data-testid="issued-bar-chip">
          {chip.label && <StateChip tone={chip.tone}>{chip.label}</StateChip>}
          {owed && <span className="hp-issued-bar-owed">{owed}</span>}
        </span>
      )}
      <div className="hp-issued-bar-end">
        {actions.length > 0 && (
          <div className="hp-issued-bar-menu">
            <MoreActionsMenu label={t('hosted.issue.action.actions')} actions={actions} buttonClassName="btn btn-secondary btn-md hp-issued-bar-actions" placement="up">
              {t('hosted.issue.action.actions')}
            </MoreActionsMenu>
          </div>
        )}
        <Button type="button" className="hp-issued-bar-main" onClick={main.onSelect} isLoading={main.busy} disabled={main.disabled} data-testid="issued-main-action">
          {main.label}
        </Button>
      </div>
    </div>
  );
}
