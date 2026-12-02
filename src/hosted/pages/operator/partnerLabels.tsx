/* eslint-disable react-refresh/only-export-components -- shared helpers kept beside their component */
import { Badge, type BadgeVariant } from '../../../components/ui/Badge';
import { getLocale, useLanguage, useT } from '../../../lib/i18n/core';
import { currencyExponent } from '../../../lib/utils';
import type { Currency, PartnerFunnelRow, ReferralSource } from '../../api/client';

/** MUT-1020: the words and shapes both halves of Operator › Partners share. */
export const SOURCES: readonly ReferralSource[] = ['PARTNER_LINK', 'PROVISIONED', 'PILOT', 'OPERATOR'];
export const FLAGS = ['sameCard', 'memberOverlap', 'burst', 'partnerPays'] as const;
export type FlagName = (typeof FLAGS)[number];
export function useMoney() {
  const { language } = useLanguage();
  return (amount: number, currency: string) => {
    const digits = currencyExponent(currency as Currency) ?? 2;
    return new Intl.NumberFormat(getLocale(language), { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: digits }).format(amount / 10 ** digits);
  };
}

/** Revenue per currency, one line each; never summed across currencies. */
export function RevenueLines({ revenue }: { revenue: PartnerFunnelRow['revenue'] }) {
  const money = useMoney();
  if (revenue.length === 0) return <>—</>;
  return (
    <>
      {revenue.map((line) => (
        <bdi key={line.currency} dir="ltr" className="hp-partners-money">
          {money(line.amount, line.currency)}
        </bdi>
      ))}
    </>
  );
}

const STATUS_VARIANT: Record<string, BadgeVariant> = { SIGNED_UP: 'neutral', PAYING: 'success', EXPIRED: 'neutral', VOID: 'error' };
export function SourceBadge({ source }: { source: ReferralSource }) {
  const t = useT();
  return (
    <Badge variant="info" size="sm">
      {t(`hosted.operator.partners.sources.${source}`)}
    </Badge>
  );
}
export function StatusBadge({ status }: { status: string }) {
  const t = useT();
  return (
    <Badge variant={STATUS_VARIANT[status] ?? 'neutral'} size="sm">
      {t(`hosted.operator.partners.status.${status}`)}
    </Badge>
  );
}
export function FlagBadge({ flag, count }: { flag: FlagName; count?: number }) {
  const t = useT();
  return (
    <Badge variant="warning" size="sm">
      {t(`hosted.operator.partners.flags.${flag}`)}
      {count !== undefined && (
        <>
          {' '}
          <bdi dir="ltr">{count}</bdi>
        </>
      )}
    </Badge>
  );
}
