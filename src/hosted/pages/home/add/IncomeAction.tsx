import { useId } from 'react';
import { Button } from '../../../../components/ui/Button';
import { IncomeIcon } from '../../../../components/icons/generated';
import { useLanguage } from '../../../../lib/i18n/core';
import { trackPortal } from '../../../analytics/portalAnalytics';

/**
 * MUT-2090 (`ux.md` 4.1): the Add income card, for everyone who records income here and does not issue (a business that
 * issues here has Record without document in its lead card instead). Title, what it is for, Add.
 */
export function IncomeAction({ onAddIncome }: { onAddIncome: () => void }) {
  const { t } = useLanguage();
  const titleId = useId();
  return (
    <div className="hp-home-action" role="group" aria-labelledby={titleId} data-testid="home-add-income">
      <header className="hp-home-action-head">
        <IncomeIcon size={20} className="hp-home-action-icon" />
        <h3 id={titleId} className="hp-home-action-title">
          {t('hosted.home.add.income')}
        </h3>
      </header>
      <p className="hp-home-action-why">{t('hosted.home.add.incomeWhy')}</p>
      <Button
        variant="secondary"
        size="sm"
        aria-label={t('hosted.home.add.income')}
        onClick={() => {
          void trackPortal('home_add_action', { action: 'income', due: false });
          onAddIncome();
        }}
      >
        {t('hosted.home.statements.add')}
      </Button>
    </div>
  );
}
