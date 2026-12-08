import { useMemo } from 'react';
import { renderSVG } from 'uqr';
import { AddIcon, EmailInIcon, ReceiptIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { useMediaQuery } from '../../lib/motion/mediaQuery';
import { isReceiptEmailOff, useReceiptEmail } from '../data/receiptEmailQueries';
import { CopyField } from './CopyField';

/**
 * MUT-1419: every way to log an expense, as three cards: Type it (the form), Scan with the phone (a QR code to the page
 * that sends each phone to its own store; on a wide screen only, where a phone is a second device) and Send by email
 * (the person's own receipts address with Copy, where the feature is on for them). Titles only, no explainer line.
 * The empty Expenses page and the first step of New expense share it.
 */
export const GET_APP_URL = 'https://mtb3a.com/get';
/** The width from which a phone is a second device and the QR card shows (the help pattern's desktop, MUT-1445). */
export const WAYS_WIDE_QUERY = '(min-width: 760px)';

export interface WaysToLogFacts {
  wide: boolean;
  /** The receipts address, or null where the feature is off for the person (Starter, 404, a failed read). */
  address: string | null;
}

/** What the chooser offers beyond Type it: it is worth showing as a first step only when something else applies. */
export function waysBeyondTyping(facts: WaysToLogFacts): { scan: boolean; email: boolean } {
  return { scan: facts.wide, email: facts.address !== null };
}

export function useWaysToLog(): WaysToLogFacts {
  const wide = useMediaQuery(WAYS_WIDE_QUERY);
  const state = useReceiptEmail();
  const off = state.isError && isReceiptEmailOff(state.error);
  return { wide, address: !off && state.data?.available ? state.data.address : null };
}

export function WaysToLog({ onType, facts }: { onType: () => void; facts: WaysToLogFacts }) {
  const { t } = useLanguage();
  const { scan, email } = waysBeyondTyping(facts);
  const qr = useMemo(() => (scan ? renderSVG(GET_APP_URL, { border: 1 }) : ''), [scan]);
  return (
    <ul className="hp-ways" aria-label={t('hosted.expenses.ways.label')}>
      <li className="hp-way">
        <button type="button" className="hp-way-main press" onClick={onType} data-testid="way-type">
          <AddIcon size={20} />
          <span>{t('hosted.expenses.ways.type')}</span>
        </button>
      </li>
      {scan && (
        <li className="hp-way" data-testid="way-scan">
          <span className="hp-way-title">
            <ReceiptIcon size={20} />
            <span>{t('hosted.expenses.ways.scan')}</span>
          </span>
          <span className="hp-way-qr" role="img" aria-label={t('hosted.expenses.ways.scan')} dangerouslySetInnerHTML={{ __html: qr }} />
        </li>
      )}
      {email && facts.address && (
        <li className="hp-way" data-testid="way-email">
          <span className="hp-way-title">
            <EmailInIcon size={20} />
            <span>{t('hosted.expenses.ways.email')}</span>
          </span>
          <CopyField label={t('hosted.emailIn.addressLabel')} value={facts.address} />
        </li>
      )}
    </ul>
  );
}
