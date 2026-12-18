import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { Switch } from '../../../components/ui/Switch';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { ApiError, apiErrorReason, type BounceChequeRequest, type ChequeRow, type ChequeReturnReasons } from '../../api/client';
import { useChequeChange, useChequeReturnReasons } from '../../data/chequeQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { bankNameOfCode } from './chequeForm';
import { bounceBody, bounceErrors, type BounceDraft } from './bounceForm';
import './cheques.css';

export interface BounceDrawerProps {
  profileId: string;
  row: ChequeRow;
  /** Today in the profile's timezone. */
  today: string;
  onClose: () => void;
  /** The toast's Open: the Owed the bounce reopened. */
  onOpenAfter?: () => void;
}

const FORM_ID = 'hosted-cheque-bounce';
type Reason = ChequeReturnReasons['items'][number];

/**
 * MUT-2216 (epic MUT-2005, ux-get-paid-issue F3): Bounced on a received cheque opens the return pane instead of acting
 * at once: the bank's reason (the common codes as chips, the rest under "More reasons", then "Other reason"), the day it
 * came back, an optional bank fee and whether the fee is saved as an expense. "Mark as bounced" waits for a reason.
 */
export function BounceDrawer({ profileId, row, today, onClose, onOpenAfter }: BounceDrawerProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const change = useChequeChange(profileId);
  const reasons = useChequeReturnReasons(profileId);
  const [draft, setDraft] = useState<BounceDraft>({ code: '', note: '', returnedOn: today, fee: '', saveFee: true });
  const [more, setMore] = useState(false);
  const [find, setFind] = useState('');
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const items = (reasons.data?.items ?? []).filter((r) => !r.hidden);
  const common = items.filter((r) => r.common);
  const rest = items.filter((r) => !r.common);
  const needle = find.trim().toLocaleLowerCase();
  const shownRest = needle ? rest.filter((r) => `${r.code} ${r.labels.ar} ${r.labels.en} ${r.labels.he}`.toLocaleLowerCase().includes(needle)) : rest;
  const errors = tried ? bounceErrors(draft, today) : {};
  const label = (r: Reason) => `${r.code} · ${r.labels[language === 'ar' || language === 'he' ? language : 'en']}`;
  const set = (patch: Partial<BounceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const bank = bankNameOfCode(row.bankCode, language);

  const submit = async () => {
    setTried(true);
    setServerError(null);
    if (Object.keys(bounceErrors(draft, today)).length > 0 || change.isPending) return;
    const body: BounceChequeRequest = bounceBody(draft, row.currency);
    try {
      const result = await change.mutateAsync({ chequeId: row.id, action: 'bounce', version: row.version, body });
      const fee = result.cheque.bankFee?.expenseId ? 'bouncedFee' : 'bounced';
      showToast(t(`hosted.cheques.bounce.toast.${fee}`, { amount: isolateAmount(formatDecimal(row.amount, row.currency, language)), number: isolate(row.number) }), {
        tone: 'info',
        motion: 'undo',
        action: { label: t('hosted.cheques.undo'), onAction: () => void change.mutateAsync({ chequeId: row.id, action: 'undo-bounce', version: result.cheque.version }).catch(() => showToast(t('hosted.cheques.errors.failed'), { tone: 'error' })) },
        ...(onOpenAfter ? { secondaryAction: { label: t('hosted.cheques.open'), onAction: onOpenAfter } } : {}),
      });
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        const reason = apiErrorReason(error);
        if (reason === 'VERSION_MISMATCH' || reason === 'CHEQUE_STATE') return setServerError('hosted.cheques.errors.changed');
        if (reason === 'OWED_ALREADY_PAID') return setServerError('hosted.cheques.errors.owedPaid');
        if (error.code === 'NETWORK') return setServerError('hosted.cheques.errors.network');
      }
      setServerError('hosted.cheques.errors.failed');
    }
  };

  const chip = (r: Reason) => (
    <button key={r.code} type="button" className="hp-cheque-chip" aria-pressed={draft.code === r.code} data-testid={`bounce-reason-${r.code}`} onClick={() => set({ code: r.code, note: '' })}>
      {label(r)}
    </button>
  );

  return (
    <Drawer
      title={t('hosted.cheques.bounce.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} variant="danger" aria-disabled={!draft.code || change.isPending || undefined} data-testid="bounce-save">
            {change.isPending ? t('common.saving') : t('hosted.cheques.bounce.mark')}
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
        <p className="hp-cheque-detail">
          {t('hosted.cheques.cheque')} <bdi dir="ltr">{row.number}</bdi> · {isolateAmount(formatDecimal(row.amount, row.currency, language))}
        </p>
        <fieldset className="form-group">
          <legend className="form-label">{t('hosted.cheques.bounce.reason')}</legend>
          <div className="hp-cheque-actions">
            {common.map(chip)}
            {rest.length > 0 && !more && (
              <button type="button" className="hp-cheque-chip" data-testid="bounce-more" onClick={() => setMore(true)}>
                {t('hosted.cheques.bounce.more')}
              </button>
            )}
            <button type="button" className="hp-cheque-chip" aria-pressed={draft.code === 'OTHER'} data-testid="bounce-reason-OTHER" onClick={() => set({ code: 'OTHER' })}>
              {t('hosted.cheques.bounce.other')}
            </button>
          </div>
          {more && (
            <>
              <input type="search" className="input" autoComplete="off" aria-label={t('hosted.cheques.bounce.searchReasons')} placeholder={t('hosted.cheques.bounce.searchReasons')} value={find} onChange={(event) => setFind(event.target.value)} data-testid="bounce-search" />
              <div className="hp-cheque-actions">{shownRest.map(chip)}</div>
              {shownRest.length === 0 && <p className="hp-cheque-detail">{t('hosted.cheques.bounce.noReason')}</p>}
            </>
          )}
          {draft.code === 'OTHER' && <input type="text" className="input" maxLength={120} autoComplete="off" placeholder={t('hosted.cheques.bounce.otherPlaceholder')} aria-label={t('hosted.cheques.bounce.other')} value={draft.note} onChange={(event) => set({ note: event.target.value })} data-testid="bounce-note" />}
          {errors.code && <p className="form-error">{t(errors.code)}</p>}
          {errors.note && <p className="form-error">{t(errors.note)}</p>}
        </fieldset>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-bounce-date">
            {t('hosted.cheques.bounce.date')}
          </label>
          <DateInput id="hosted-bounce-date" className="input" max={today} value={draft.returnedOn} onChange={(event) => set({ returnedOn: event.target.value })} />
          {errors.date && <p className="form-error">{t(errors.date)}</p>}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-bounce-fee">
            {t('hosted.cheques.bounce.fee')} <span className="hp-cheque-detail">{t('hosted.cheques.bounce.optional')}</span>
          </label>
          <input id="hosted-bounce-fee" type="text" inputMode="decimal" dir="ltr" className="input" autoComplete="off" aria-invalid={errors.fee ? true : undefined} value={draft.fee} onChange={(event) => set({ fee: event.target.value })} data-testid="bounce-fee" />
          {errors.fee && <p className="form-error">{t(errors.fee)}</p>}
        </div>
        {draft.fee.trim() !== '' && (
          <div className="form-group hp-cheque-actions">
            <Switch checked={draft.saveFee} onChange={(saveFee) => set({ saveFee })} ariaLabel={t('hosted.cheques.bounce.saveFee')} id="hosted-bounce-save-fee" />
            <label htmlFor="hosted-bounce-save-fee">
              {t('hosted.cheques.bounce.saveFee')}
              <span className="hp-cheque-detail"> {t('hosted.cheques.bounce.saveFeeSub', { bank: bank ?? row.bankCode })}</span>
            </label>
          </div>
        )}
        {serverError && (
          <p className="form-error" role="alert">
            {t(serverError)}
          </p>
        )}
      </form>
    </Drawer>
  );
}
