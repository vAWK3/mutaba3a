import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { BillDetail, HostedProfile } from '../../api/client';
import { useUpdateBill } from '../../data/billQueries';
import { Drawer } from '../Drawer';
import { ErrorIcon, LockIcon } from '../../../components/icons/generated';
import { useToast } from '../Toast';
import { BillFields } from '../billForm/BillFields';
import { billValuesOf, updateBillBody, useBillForm, type BillFormValues } from '../billForm/billForm';
import { billRefusal } from './billApiErrors';
import { closedMonthOf } from '../../data/closeRules';
import { ClosedMonthNotice } from '../ClosedMonthNotice';

/**
 * Edit a bill (MUT-309, S5), the bill drawer's pane `?billPane=edit`. Once anything is paid, vendor, money and the bill
 * date are locked (B308-11) and say why; title, the vendor's invoice no., category, due date and notes stay open.
 * Only what changed is sent, under If-Match.
 */
const FORM_ID = 'hosted-bill-edit-form';

export function BillEditPane({ profile, bill, onBack, onClose, onReread }: { profile: HostedProfile; bill: BillDetail; onBack: () => void; onClose: () => void; onReread: () => void }) {
  const { t } = useLanguage();
  const showToast = useToast();
  const update = useUpdateBill(profile.id);
  const [initial] = useState(() => billValuesOf(bill));
  const form = useBillForm(initial);
  const [banner, setBanner] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  const locked = !/^0+(\.0+)?$/.test(bill.paid);

  const onSubmit = async (values: BillFormValues) => {
    setBanner(null);
    setClosedMonth(null);
    const body = updateBillBody(bill, values);
    if (Object.keys(body).length === 0) {
      onBack();
      return;
    }
    try {
      await update.mutateAsync({ billId: bill.id, body, version: String(bill.version) });
      showToast(t('hosted.bills.saved'), { tone: 'info' });
      onBack();
    } catch (error) {
      const closed = closedMonthOf(error);
      if (closed) {
        setClosedMonth(closed);
        return;
      }
      const refusal = billRefusal(error, 'bill');
      if (refusal.at === 'field' && refusal.field !== 'payAmount' && refusal.field !== 'paidOn') form.setError(refusal.field, { type: 'server', message: refusal.key });
      else {
        setBanner(refusal.key);
        if (refusal.at === 'banner' && refusal.reread) onReread();
      }
    }
  };

  return (
    <Drawer
      title={t('hosted.bills.drawer.editTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onBack}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} isLoading={update.isPending} keepLabelWhileLoading>
            {t('common.save')}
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
      {locked && (
        <p className="hp-readonly" role="note">
          <LockIcon className="hp-banner-icon" />
          <span>{t('hosted.bills.edit.locked')}</span>
        </p>
      )}
      <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <BillFields form={form} profileId={profile.id} idPrefix="hosted-bill-edit" locked={locked} />
      </form>
    </Drawer>
  );
}
