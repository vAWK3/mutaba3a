import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate } from '../../../lib/utils';
import { ApiError, apiErrorReason, type ChequeIntake, type ConfirmChequeIntakeRequest, type HostedProfile } from '../../api/client';
import { canAddClient } from '../../data/incomeAffordances';
import { useIntakePhoto, useResolveIntake } from '../../data/chequeQueries';
import { useCreateCustomer } from '../../data/customerQueries';
import { formatDay, todayInZone } from '../../format/dates';
import { ClientPicker } from '../ClientPicker';
import { INCOME_CURRENCIES } from '../incomeForm';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { trackChequesSaved } from './chequeAnalytics';
import { chequeReasonKey, draftErrors, draftFromRead, hasErrors, toChequeInput, type ChequeDraft } from './chequeForm';
import { ChequeLine } from './ChequeLine';
import './cheques.css';

export interface ConfirmChequeDrawerProps {
  profile: HostedProfile;
  intake: ChequeIntake;
  writable: boolean;
  onClose: () => void;
}

const FORM_ID = 'hosted-cheque-confirm';

/**
 * MUT-1415 (AC5, ux.md §13.3): Confirm on an emailed cheque opens the same review as a photo, prefilled from the email's
 * reading: the client the reader matched (or "New customer: {drawer}" in one tap), the day it arrived as the day it was
 * handed over (editable), and the cheque's fields with only the unsure ones open. Nothing is recorded until Confirm.
 */
export function ConfirmChequeDrawer({ profile, intake, writable, onClose }: ConfirmChequeDrawerProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const { confirm } = useResolveIntake(profile.id);
  const createCustomer = useCreateCustomer(profile.id);
  const today = todayInZone(profile.timezone);
  const currency = intake.fields.currency ?? ((INCOME_CURRENCIES as readonly string[]).includes(profile.defaultCurrency) ? profile.defaultCurrency : 'ILS');
  const [draft, setDraft] = useState<ChequeDraft>(() => draftFromRead({ fields: intake.fields, confidence: intake.confidence, readId: intake.readId, imageFileId: intake.imageFileId }, 'intake', null));
  const [customerId, setCustomerId] = useState(intake.match.customerId ?? '');
  const [receivedOn, setReceivedOn] = useState(intake.receivedOn);
  // MUT-1825: the emailed cheque's own picture, beside its fields (an image; a PDF has no preview here).
  const photoUrl = useIntakePhoto(profile.id, intake.imageFileId);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const errors = tried ? draftErrors(draft, currency, receivedOn) : {};
  const clientMissing = tried && !customerId;
  const dateError = tried && (!receivedOn || receivedOn > today);
  const drawerName = intake.fields.drawerName;

  const submit = async () => {
    setTried(true);
    setServerError(null);
    if (!customerId || !receivedOn || receivedOn > today || hasErrors(draftErrors(draft, currency, receivedOn)) || confirm.isPending) return;
    const cheque = toChequeInput(draft);
    const body: ConfirmChequeIntakeRequest = {
      ...(intake.classifiedAs === 'UNSORTED' ? { direction: 'RECEIVED' as const } : {}),
      customerId,
      receivedOn,
      amount: draft.amount.trim(),
      currency,
      number: cheque.number,
      bankCode: cheque.bankCode,
      ...(cheque.bankName ? { bankName: cheque.bankName } : {}),
      branch: cheque.branch,
      account: cheque.account,
      maturityOn: cheque.maturityOn,
      ...(cheque.drawerName ? { drawerName: cheque.drawerName } : {}),
    };
    try {
      await confirm.mutateAsync({ intakeId: intake.id, version: intake.version, body });
      trackChequesSaved([draft], 'cheques', receivedOn);
      showToast(t('hosted.cheques.toConfirm.confirmed', { number: isolate(cheque.number) }), { tone: 'info' });
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        const reason = apiErrorReason(error);
        if (reason === 'CHEQUE_INTAKE_RESOLVED' || reason === 'VERSION_MISMATCH') return setServerError('hosted.cheques.toConfirm.resolved');
        const key = chequeReasonKey(reason);
        if (key) return setServerError(key);
        if (reason === 'CUSTOMER_REQUIRED') return setCustomerId('');
      }
      setServerError('hosted.cheques.errors.failed');
    }
  };

  return (
    <Drawer
      size="wide"
      title={t('hosted.cheques.toConfirm.drawerTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} aria-disabled={confirm.isPending || undefined} data-testid="cheque-confirm-save">
            {confirm.isPending ? t('common.saving') : t('hosted.cheques.toConfirm.confirm')}
          </Button>
        </div>
      }
    >
      <form
        id={FORM_ID}
        className="hp-cheque-block"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="hp-cheque-detail">{t('hosted.cheques.toConfirm.byEmail', { date: formatDay(intake.receivedOn, language) })}</p>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-cheque-client">
            {t('hosted.cheques.toConfirm.client')}
          </label>
          <ClientPicker id="hosted-cheque-client" profileId={profile.id} value={customerId} onChange={setCustomerId} canCreate={canAddClient(profile, writable)} />
          {clientMissing && <p className="form-error">{t('hosted.income.errors.clientRequired')}</p>}
          {!customerId && drawerName && canAddClient(profile, writable) && (
            <div className="hp-cheque-actions">
              <button
                type="button"
                className="hp-cheque-chip"
                disabled={createCustomer.isPending}
                data-testid="cheque-new-customer"
                onClick={() => void createCustomer.mutateAsync(drawerName).then((created) => setCustomerId(created.id))}
              >
                {t('hosted.cheques.newCustomer', { name: isolate(drawerName) })}
              </button>
            </div>
          )}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-cheque-handed">
            {t('hosted.cheques.toConfirm.handedOn')}
          </label>
          <DateInput id="hosted-cheque-handed" className="input" max={today} value={receivedOn} onChange={(event) => setReceivedOn(event.target.value)} />
          {dateError && <p className="form-error">{t(receivedOn ? 'hosted.income.errors.dateFuture' : 'hosted.income.errors.dateRequired')}</p>}
        </div>
        <ul className="hp-cheque-lines">
          <ChequeLine draft={photoUrl ? { ...draft, photoUrl } : draft} index={0} profileId={profile.id} currency={currency} errors={errors} onChange={setDraft} />
        </ul>
        {serverError && (
          <p className="form-error" role="alert">
            {t(serverError)}
          </p>
        )}
      </form>
    </Drawer>
  );
}
