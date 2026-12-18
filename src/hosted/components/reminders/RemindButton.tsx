import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, HostedProfile } from '../../api/client';
import type { ReminderPlace } from '../../data/reminderRules';
import { RemindDrawer } from './RemindDrawer';

/**
 * MUT-2212: the Remind text button and the one drawer it opens. The caller decides whether the button shows (flag, late,
 * owner); a row's own click is not triggered.
 */
export function RemindButton({ profile, customerId, customerName, currency, place, variant = 'ghost' }: { profile: HostedProfile; customerId: string; customerName: string; currency?: Currency; place: ReminderPlace; variant?: 'ghost' | 'secondary' }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size="sm"
        className="hp-row-action"
        data-testid={`remind-${customerId}${currency ? `-${currency}` : ''}`}
        aria-label={t('hosted.remind.title', { name: customerName })}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {t('hosted.remind.action')}
      </Button>
      {open && (
        // The drawer renders inside the row's cell, and a click in it bubbles (React tree) to the row: it would open the row's own drawer over this one (release QA found two stacked overlays).
        <div onClick={(event) => event.stopPropagation()}>
          <RemindDrawer profile={profile} customerId={customerId} customerName={customerName} currency={currency} place={place} onClose={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
