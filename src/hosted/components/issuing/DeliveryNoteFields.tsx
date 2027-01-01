import { useId } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { EXIT_TIME, UNIT_MAX, lineAmount, maskClock, positiveNoteQuantity, validNotePrice, type NoteLine } from '../../data/deliveryNote';
import { formatDecimal } from '../../format/DecimalAmount';
import { SuggestedGlyph } from '../DirectionalIcons';

/**
 * MUT-2171 (epic MUT-2133, pick C): the issue drawer's body for a delivery note: Address, Date and Exit time, then the lines
 * (Description, Quantity, Unit) with Add prices / Remove prices. Payment, VAT, due date and allocation are not here. The
 * parent owns the state; this renders it. Quantities and times are Western digits, left to right, in `bdi`/`dir=ltr` fields.
 */
const MAX_DESCRIPTION = 300;
export interface DeliveryNoteFieldsProps {
  idBase: string;
  address: string;
  onAddress: (value: string) => void;
  date: string;
  maxDate: string;
  onDate: (value: string) => void;
  exitTime: string;
  onExitTime: (value: string) => void;
  lines: readonly NoteLine[];
  onLines: (next: NoteLine[]) => void;
  pricesShown: boolean;
  onPricesShown: (on: boolean) => void;
  /** The lines came from the customer's last note and are untouched: the Lines heading says so. */
  fromLast: boolean;
  units: readonly string[];
  currency: Currency;
  total: string | null;
  tried: boolean;
  onClearEmpty: () => NoteLine;
}

export function DeliveryNoteFields(p: DeliveryNoteFieldsProps) {
  const { t, language } = useLanguage();
  const listId = useId();
  const set = (index: number, patch: Partial<NoteLine>) => p.onLines(p.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const timeInvalid = p.exitTime !== '' && !EXIT_TIME.test(p.exitTime);
  return (
    <div className="hp-note-fields" data-testid="delivery-note-fields">
      <Input label={t('hosted.deliveryNote.address')} id={`${p.idBase}-address`} value={p.address} dir="auto" maxLength={200} onChange={(e) => p.onAddress(e.target.value)} />
      <div className="hp-issue-dates">
        <Input label={t('hosted.deliveryNote.date')} id={`${p.idBase}-date`} type="date" value={p.date} max={p.maxDate} onChange={(e) => p.onDate(e.target.value)} />
        <Input
          label={t('hosted.deliveryNote.exitTime')}
          id={`${p.idBase}-exit`}
          value={p.exitTime}
          dir="ltr"
          inputMode="numeric"
          placeholder="HH:mm"
          maxLength={5}
          onChange={(e) => p.onExitTime(maskClock(e.target.value))}
          error={timeInvalid ? t('hosted.deliveryNote.timeInvalid') : undefined}
        />
      </div>
      <section className="hp-issue-lines" aria-labelledby={`${p.idBase}-note-lines`}>
        <div className="hp-issue-lines-head">
          <h3 id={`${p.idBase}-note-lines`} {...(p.fromLast ? { 'aria-label': t('hosted.deliveryNote.linesFromLast') } : {})}>
            {t('hosted.issue.lines')}
            {p.fromLast && (
              <span className="hp-note-from-last" title={t('hosted.deliveryNote.fromLast')} data-testid="delivery-note-from-last" aria-hidden="true">
                <SuggestedGlyph size={16} />
              </span>
            )}
          </h3>
        </div>
        <datalist id={listId}>
          {p.units.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
        {p.lines.map((line, i) => {
          const quantityBad = p.tried && !positiveNoteQuantity(line.quantity);
          return (
            <div key={i} className="hp-issue-line hp-note-line" data-testid={`note-line-${i}`}>
              <Input
                label={t('hosted.issue.description')}
                id={`${p.idBase}-note-desc-${i}`}
                value={line.description}
                dir="auto"
                maxLength={MAX_DESCRIPTION}
                onChange={(e) => set(i, { description: e.target.value })}
                error={p.tried && !line.description.trim() ? t('hosted.issue.descriptionRequired') : undefined}
              />
              <div className={p.pricesShown ? 'hp-note-numbers hp-note-numbers--prices' : 'hp-note-numbers'}>
                <Input
                  label={t('hosted.deliveryNote.quantity')}
                  id={`${p.idBase}-note-qty-${i}`}
                  value={line.quantity}
                  dir="ltr"
                  inputMode="decimal"
                  aria-label={`${t('hosted.deliveryNote.quantity')}, ${line.description.trim()}`.replace(/, $/, '')}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => set(i, { quantity: e.target.value })}
                  error={quantityBad ? t('hosted.deliveryNote.quantityInvalid') : undefined}
                />
                <Input
                  label={t('hosted.deliveryNote.unit')}
                  id={`${p.idBase}-note-unit-${i}`}
                  value={line.unit}
                  list={listId}
                  dir="auto"
                  maxLength={UNIT_MAX}
                  onChange={(e) => set(i, { unit: e.target.value })}
                />
                {p.pricesShown && (
                  <>
                    <Input
                      label={t('hosted.issue.price')}
                      id={`${p.idBase}-note-price-${i}`}
                      value={line.unitPrice}
                      dir="ltr"
                      inputMode="decimal"
                      onChange={(e) => set(i, { unitPrice: e.target.value })}
                      error={p.tried && !validNotePrice(line.unitPrice, p.currency) ? t('hosted.issue.numberInvalid') : undefined}
                    />
                    <span className="hp-issue-line-net" aria-live="polite">
                      {positiveNoteQuantity(line.quantity) && validNotePrice(line.unitPrice, p.currency) ? formatDecimal(lineAmount(line, p.currency), p.currency, language) : ''}
                    </span>
                  </>
                )}
              </div>
              {p.lines.length > 1 && (
                <div className="hp-issue-line-actions">
                  <Button type="button" variant="ghost" size="sm" onClick={() => p.onLines(p.lines.filter((_, j) => j !== i))}>
                    {t('hosted.issue.removeLine')}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
        <div className="hp-note-line-tools">
          <Button type="button" variant="secondary" size="sm" onClick={() => p.onLines([...p.lines, p.onClearEmpty()])}>
            {t('hosted.issue.addLine')}
          </Button>
          <button type="button" className="hp-link-button" aria-pressed={p.pricesShown} onClick={() => p.onPricesShown(!p.pricesShown)} data-testid="delivery-note-prices">
            {p.pricesShown ? t('hosted.deliveryNote.removePrices') : t('hosted.deliveryNote.addPrices')}
          </button>
        </div>
        {p.pricesShown && (
          <dl className="hp-issue-totals" data-testid="delivery-note-total">
            <div className="hp-issue-gross">
              <dt>{t('hosted.deliveryNote.total')}</dt>
              <dd>{p.total ? formatDecimal(p.total, p.currency, language) : '—'}</dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
