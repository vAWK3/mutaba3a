import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type HostedProfile } from '../../api/client';
import { createAttemptKey } from '../../data/attemptKey';
import { typedMinor } from '../../data/goalRules';
import { moneyInErrorKey, useRefreshMoneyIn } from '../../data/moneyInQueries';
import { LAST_DAY, moneyKindKey, payerLabelKey, type RegularItem } from '../../data/moneyIn';
import { minorToDecimal } from '../../format/currencies';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { RowSwitch } from '../YouRows';
import { PayDayField } from './fields';

/** A regular amount: what, from whom, which day. Turning Repeats off removes it; what was recorded stays. */
export function RegularItemDrawer({ profile, item, onClose }: { profile: HostedProfile; item: RegularItem; onClose: () => void }) {
  const { t } = useLanguage();
  const id = useId();
  const toast = useToast();
  const refresh = useRefreshMoneyIn(profile.id);
  const [attempt] = useState(createAttemptKey);
  const start = item.amount === null ? null : typedMinor(item.amount, item.currency);
  const [text, setText] = useState(start === null ? '' : minorToDecimal(start, item.currency).replace(/\.0+$/, ''));
  const [name, setName] = useState(item.name ?? '');
  const [payDay, setPayDay] = useState(item.payDay ?? LAST_DAY);
  const [repeats, setRepeats] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const kind = item.moneyKind ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const minor = typedMinor(text, item.currency);
    if (repeats && minor === null) return setError(true);
    setBusy(true);
    try {
      if (!repeats) await api.removeRegularItem(profile.id, item.id, item.version, attempt.keyFor('remove'));
      else {
        const body = { amount: minorToDecimal(minor!, item.currency), payDay, ...(item.businessId ? {} : { name: name.trim() || null }) };
        await api.updateRegularItem(profile.id, item.id, item.version, body, attempt.keyFor(body));
      }
      attempt.succeeded();
      await refresh();
      toast(t('hosted.moneyIn.saved'), { tone: 'info' });
      onClose();
    } catch (failure) {
      toast(t(moneyInErrorKey(failure)));
      void refresh();
      setBusy(false);
    }
  };

  return (
    <Drawer
      title={t(moneyKindKey(kind))}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={id} disabled={busy}>
            {busy ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      }
    >
      <form id={id} noValidate onSubmit={(e) => void submit(e)}>
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-amount`}>
            {t('hosted.moneyIn.amount')} <bdi>{item.currency}</bdi>
          </label>
          <input
            id={`${id}-amount`}
            className="input"
            type="text"
            inputMode="decimal"
            dir="ltr"
            autoComplete="off"
            value={text}
            aria-invalid={error || undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(false);
            }}
          />
          {error && (
            <p className="form-error" role="alert">
              {t('hosted.conversions.errors.amountInvalid')}
            </p>
          )}
        </div>
        {!item.businessId && (
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-name`}>
              {t(payerLabelKey(kind))}
            </label>
            <input id={`${id}-name`} className="input" type="text" dir="auto" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        <div className="hp-you-box">
          <RowSwitch label={t('hosted.moneyIn.repeats')} on={repeats} onToggle={() => setRepeats((v) => !v)} />
        </div>
        {repeats && <PayDayField kind={kind} value={payDay} onChange={setPayDay} />}
      </form>
    </Drawer>
  );
}
