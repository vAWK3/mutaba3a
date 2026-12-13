import { useRef } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import type { IssuedFx } from '../../api/client';
import { shownRate } from '../../data/issuingRules';
import { formatDay } from '../../format/dates';
import { formatDecimal } from '../../format/DecimalAmount';
import { RateOverridePopover, type RateReference } from './RateOverridePopover';

/**
 * MUT-1868 (ux B): the one "Shekel equivalent" group under a foreign-currency document's totals: net, VAT and total in
 * shekels, then the rate row "{source} {rate} · {date}" with Change. Every figure is the server preview's (`fx`); the
 * client computes nothing. A credit note keeps its original's rate: the row names that invoice and has no Change.
 */
export interface ShekelEquivalentProps {
  fx: IssuedFx | null;
  /** The preview's VAT rate in basis points (0 on an export). */
  vatRateBasisPoints: number | null;
  /** A credit note: the number of the tax invoice whose rate it keeps. */
  originalNumber?: string;
  /** The person's own rate in force (shown while typing too), or null. */
  rateInForce: string | null;
  reference: RateReference | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDraft: (value: string | null) => void;
  onDone: (value: string | null) => void;
  onUseOfficial: () => void;
  onCancel: () => void;
  readOnly?: boolean;
}

export function ShekelEquivalent({ fx, vatRateBasisPoints, originalNumber, rateInForce, reference, open, onOpenChange, onDraft, onDone, onUseOfficial, onCancel, readOnly }: ShekelEquivalentProps) {
  const { t, language } = useLanguage();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const base = (fx?.baseCurrency ?? 'ILS') as 'ILS';
  const money = (value: string | undefined) => (value ? formatDecimal(value, base, language) : '—');
  const locked = originalNumber !== undefined;
  const date = fx ? formatDay(fx.rateDate, language) : '';
  const rateText = !fx
    ? ''
    : locked
      ? t('hosted.issue.fx.rateOfOriginal', { number: originalNumber, rate: shownRate(fx.rate), date })
      : fx.source === 'ISSUER'
        ? t('hosted.issue.fx.rateRowOwn', { source: t('hosted.issue.fx.srcMine'), rate: shownRate(fx.rate) })
        : t('hosted.issue.fx.rateRow', { source: t('hosted.issue.fx.srcOfficial'), rate: shownRate(fx.rate), date });
  const closeOpen = () => onOpenChange(false);

  return (
    <section className="hp-issue-shekel" aria-labelledby="issue-fx-title" data-testid="issue-shekel">
      <h3 id="issue-fx-title">{t('hosted.issue.fx.shekelEquivalent')}</h3>
      <dl className="hp-issue-totals">
        <div>
          <dt>{t('hosted.issue.net')}</dt>
          <dd data-testid="shekel-net">{money(fx?.netBase)}</dd>
        </div>
        <div>
          <dt>{t('hosted.issue.vat', { rate: vatRateBasisPoints === null ? '' : String(vatRateBasisPoints / 100) })}</dt>
          <dd data-testid="shekel-vat">{money(fx?.vatBase)}</dd>
        </div>
        <div className="hp-issue-gross">
          <dt>{t('hosted.issue.gross')}</dt>
          <dd data-testid="shekel-gross">{money(fx?.grossBase)}</dd>
        </div>
      </dl>
      <div className="hp-rate-row">
        <span className="hp-rate-text" data-testid="rate-row" dir="auto">
          {rateText ? <bdi>{rateText}</bdi> : '—'}
        </span>
        {!locked && !readOnly && fx && (
          <button ref={anchorRef} type="button" className="hp-link-button press" aria-haspopup="dialog" aria-expanded={open} onClick={() => onOpenChange(!open)} data-testid="rate-change">
            {t('hosted.issue.fx.change')}
          </button>
        )}
        {!locked && !readOnly && !fx && (
          <button ref={anchorRef} type="button" className="hp-link-button press" aria-haspopup="dialog" aria-expanded={open} onClick={() => onOpenChange(!open)} data-testid="rate-set">
            {t('hosted.issue.fx.setRate')}
          </button>
        )}
        {open && !locked && (
          <RateOverridePopover
            initial={rateInForce ?? ''}
            reference={reference}
            anchorRef={anchorRef}
            onDraft={onDraft}
            onDone={(value) => {
              onDone(value);
              closeOpen();
            }}
            onUseOfficial={() => {
              onUseOfficial();
              closeOpen();
            }}
            onCancel={() => {
              onCancel();
              closeOpen();
            }}
          />
        )}
      </div>
    </section>
  );
}
