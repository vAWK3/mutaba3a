import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCreateBill } from '../../data/billQueries';
import { todayInZone } from '../../format/dates';
import { Drawer } from '../Drawer';
import { ErrorIcon } from '../../../components/icons/generated';
import { useToast } from '../Toast';
import { termDaysOf } from '../../data/billRules';
import { BillFields } from '../billForm/BillFields';
import { createBillBody, emptyBillValues, useBillForm, type BillFormValues } from '../billForm/billForm';
import { billRefusal, endsAttempt } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';

/**
 * New bill by hand (MUT-309, S2), `?newBill=1`. Due date defaults to the bill date + 30 days (D5). Save opens the new
 * bill's drawer (`onCreated`), where Record payment is one tap away.
 */
const FORM_ID = 'hosted-new-bill-form';

export function NewBillDrawer({ profile, onClose, onCreated }: { profile: HostedProfile; onClose: () => void; onCreated: (billId: string) => void }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const attempt = useAttemptKey();
  const create = useCreateBill(profile.id);
  const [initial] = useState(() => emptyBillValues(todayInZone(profile.timezone), profile.defaultCurrency, termDaysOf(profile)));
  const form = useBillForm(initial);
  const [banner, setBanner] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);

  const onSubmit = async (values: BillFormValues) => {
    setBanner(null);
    setClosedMonth(null);
    const body = createBillBody(values);
    try {
      const bill = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      showToast(t('hosted.bills.saved'), { tone: 'info' });
      onCreated(bill.id);
    } catch (error) {
      if (endsAttempt(error)) attempt.succeeded();
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      const refusal = billRefusal(error, 'bill');
      if (refusal.at === 'field' && refusal.field !== 'payAmount' && refusal.field !== 'paidOn') form.setError(refusal.field, { type: 'server', message: refusal.key });
      else setBanner(refusal.key);
    }
  };

  return (
    <Drawer
      title={t('hosted.bills.drawer.newTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} isLoading={create.isPending} keepLabelWhileLoading>
            {t('hosted.bills.save')}
          </Button>
        </div>
      }
    >
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(banner)}</span>
        </div>
      )}
      <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <BillFields form={form} profileId={profile.id} showTerms />
      </form>
    </Drawer>
  );
}
