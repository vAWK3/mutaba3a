import { offeredCurrencies } from '../../data/currencyChoice';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, HostedProfile } from '../../api/client';
import { typedMinor } from '../../data/goalRules';
import { usePayingBusinesses, useSaveMoneyIn } from '../../data/moneyInQueries';
import { LAST_DAY, payDateIn, payerLabelKey, repeatsByDefault, type MoneyKind } from '../../data/moneyIn';
import { moneyDateFloor, todayInZone } from '../../format/dates';
import { Drawer } from '../Drawer';
import { RowSwitch } from '../YouRows';
import { KindChips } from './KindChips';
import { PayDayField, PayslipField } from './fields';
import { useShownName } from '../../data/businessName';

export interface MoneyInDrawerProps {
  profile: HostedProfile;
  initialKind?: MoneyKind | null;
  onClose: () => void;
  onSaved?: (() => void) | undefined;
  /** The person may also record money owed to them: the toggle that leads there. */
  onOwed?: (() => void) | undefined;
}

/** MUT-2622: money in on You: the amount, the kind in one tap, and what that kind asks. */
export function MoneyInDrawer({ profile, initialKind = null, onClose, onSaved, onOwed }: MoneyInDrawerProps) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const id = useId();
  const { busy, save } = useSaveMoneyIn(profile);
  const today = todayInZone(profile.timezone);
  const [kind, setKind] = useState<MoneyKind | null>(initialKind);
  const [text, setText] = useState('');
  const [currency, setCurrency] = useState<Currency>(profile.defaultCurrency);
  const [payer, setPayer] = useState('');
  const [picked, setPicked] = useState<boolean | null>(null);
  const [payDay, setPayDay] = useState(() => Math.min(new Date(`${today}T00:00:00Z`).getUTCDate(), LAST_DAY));
  const [date, setDate] = useState(today);
  const [businessId, setBusinessId] = useState('');
  const [payslip, setPayslip] = useState<File | null>(null);
  const [wrong, setWrong] = useState<'amount' | 'date' | null>(null);
  const businesses = usePayingBusinesses(kind === 'FROM_BUSINESS');
  const business = kind === 'FROM_BUSINESS' ? (businesses.find((b) => b.id === businessId) ?? businesses[0] ?? null) : null;
  const repeats = kind !== null && (picked ?? repeatsByDefault(kind));
  // A payslip goes on money that is recorded now.
  const recordsNow = !repeats || payDateIn(payDay, today.slice(0, 7)) <= today;
  const offered = offeredCurrencies(profile, currency);
  const currencies = offered.includes(currency as never) ? offered : [...offered, currency];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const minor = typedMinor(text, currency);
    if (minor === null) return setWrong('amount');
    if (!repeats && (!date || date > today || date < moneyDateFloor(today))) return setWrong('date');
    if (await save({ kind, minor, currency, payer, repeats, payDay, date, business, payslip: recordsNow ? payslip : null })) {
      onClose();
      onSaved?.();
    }
  };

  return (
    <Drawer
      title={t(kind === 'SALARY' ? 'hosted.moneyIn.addSalary' : 'hosted.moneyIn.title')}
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
        {onOwed && (
          <div className="form-group">
            <SegmentedControl<'received' | 'owed'>
              ariaLabel={t('hosted.income.kind')}
              value="received"
              onChange={(next) => next === 'owed' && onOwed()}
              options={[
                { value: 'received', label: t('hosted.income.kindReceived') },
                { value: 'owed', label: t('hosted.income.kindOwed') },
              ]}
            />
          </div>
        )}
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-amount`}>
              {t('hosted.moneyIn.amount')}
            </label>
            <input
              id={`${id}-amount`}
              className="input"
              type="text"
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              value={text}
              aria-invalid={wrong === 'amount' || undefined}
              onChange={(e) => {
                setText(e.target.value);
                setWrong(null);
              }}
            />
            {wrong === 'amount' && (
              <p className="form-error" role="alert">
                {t('hosted.conversions.errors.amountInvalid')}
              </p>
            )}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-currency`}>
              {t('hosted.income.currency')}
            </label>
            <select id={`${id}-currency`} className="input" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              {currencies.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-group">
          <span className="form-label" aria-hidden="true">
            {t('hosted.moneyIn.kind')}
          </span>
          <KindChips
            value={kind}
            onChange={(next) => {
              setKind(next);
              setPicked(null);
            }}
          />
        </div>
        {business ? (
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-business`}>
              {t('hosted.moneyIn.from')}
            </label>
            <select id={`${id}-business`} className="input" value={business.id} onChange={(e) => setBusinessId(e.target.value)}>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {bizName(b)}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-payer`}>
              {t(payerLabelKey(kind))}
            </label>
            <input id={`${id}-payer`} className="input" type="text" dir="auto" maxLength={80} autoComplete="off" value={payer} onChange={(e) => setPayer(e.target.value)} />
          </div>
        )}
        {kind !== null && (
          <div className="hp-you-box">
            <RowSwitch label={t('hosted.moneyIn.repeats')} on={repeats} onToggle={() => setPicked(!repeats)} />
          </div>
        )}
        {repeats ? (
          <PayDayField kind={kind} value={payDay} onChange={setPayDay} />
        ) : (
          <div className="form-group">
            <label className="form-label" htmlFor={`${id}-date`}>
              {t('hosted.moneyIn.date')}
            </label>
            <DateInput
              id={`${id}-date`}
              className="input"
              min={moneyDateFloor(today)}
              max={today}
              value={date}
              aria-invalid={wrong === 'date' || undefined}
              onChange={(e) => {
                setDate(e.target.value);
                setWrong(null);
              }}
            />
            {wrong === 'date' && (
              <p className="form-error" role="alert">
                {t(date > today ? 'hosted.income.errors.dateFuture' : 'hosted.income.errors.dateRequired')}
              </p>
            )}
          </div>
        )}
        {kind === 'SALARY' && recordsNow && <PayslipField onPick={setPayslip} disabled={busy} />}
      </form>
    </Drawer>
  );
}
