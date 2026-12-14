import type { ReactNode } from 'react';
import type { BusinessType, TaxIdentity } from '../api/client';
import { asksTrack, maskedId, takesCompanyNumber, takesIdNumber } from './taxIdentityRules';
import type { IdentityGroup } from './identityGroups';

/** MUT-1948: the fact rows of Business details' groups, for `IdentityFacts` (the portal's one read-only identity list). */
export interface FactRow {
  field: string;
  label: string;
  value: string | null;
  /** Numbers and codes read left to right inside any direction. */
  ltr?: boolean;
  /** After the value: Show for a masked ID. */
  extra?: ReactNode;
  /** The label that says the other side changed this field, when it did. */
  changedLabel?: string | null;
}

type Translate = (key: string, vars?: Record<string, string>) => string;

export interface FactContext {
  t: Translate;
  identity: Pick<TaxIdentity, 'legalName' | 'tradeName' | 'businessType' | 'incomeTaxTrack' | 'activity' | 'companyNumber' | 'idNumber' | 'withholdingFileNumber' | 'vatFileNumber'>;
  /** Present only where the address belongs to the group (the flag on, an owner). */
  address?: { line1: string; city: string } | null;
  /** The full ID after Show, else masked. */
  idShown?: string | null;
  idExtra?: ReactNode;
  changed: ReadonlySet<string>;
  changedLabel: string;
}

/** The rows of one group, in form order, only the ones the business type takes. */
export function factRowsOf(group: IdentityGroup, ctx: FactContext): FactRow[] {
  const { t, identity, changed, changedLabel } = ctx;
  const mark = (field: string) => (changed.has(field) ? changedLabel : null);
  const type: BusinessType | null = identity.businessType ?? null;
  if (group === 'name') {
    return [
      { field: 'legalName', label: t('hosted.taxIdentity.legalName'), value: identity.legalName, changedLabel: mark('legalName') },
      { field: 'tradeName', label: t('hosted.taxIdentity.tradeName'), value: identity.tradeName, changedLabel: mark('tradeName') },
    ];
  }
  if (group === 'type') {
    const rows: FactRow[] = [{ field: 'businessType', label: t('hosted.taxIdentity.type'), value: type ? t(`hosted.taxIdentity.types.${type}`) : null, changedLabel: mark('businessType') }];
    if (asksTrack(type) || identity.incomeTaxTrack) {
      rows.push({ field: 'incomeTaxTrack', label: t('hosted.taxIdentity.track.title'), value: identity.incomeTaxTrack ? t(`hosted.taxIdentity.track.${identity.incomeTaxTrack}`) : null, changedLabel: mark('incomeTaxTrack') });
    }
    rows.push({ field: 'activity', label: t('hosted.taxIdentity.activity.label'), value: identity.activity ? t(`hosted.taxIdentity.activity.${identity.activity}`) : null, changedLabel: mark('activity') });
    return rows;
  }
  if (group === 'numbers') {
    const rows: FactRow[] = [];
    const shown = identity.idNumber ? (ctx.idShown ?? maskedId(identity.idNumber.last4)) : null;
    if (takesCompanyNumber(type ?? '')) rows.push({ field: 'companyNumber', label: t('hosted.taxIdentity.companyNumber'), value: identity.companyNumber, ltr: true, changedLabel: mark('companyNumber') });
    if (takesIdNumber(type ?? '')) rows.push({ field: 'idNumber', label: t('hosted.taxIdentity.idNumber'), value: shown, ltr: true, extra: ctx.idShown == null ? ctx.idExtra : null, changedLabel: mark('idNumber') });
    rows.push({ field: 'withholdingFileNumber', label: t('hosted.taxIdentity.withholdingFile'), value: identity.withholdingFileNumber, ltr: true, changedLabel: mark('withholdingFileNumber') });
    if (identity.vatFileNumber || changed.has('vatFileNumber')) rows.push({ field: 'vatFileNumber', label: t('hosted.taxIdentity.vatFile'), value: identity.vatFileNumber, ltr: true, changedLabel: mark('vatFileNumber') });
    return rows;
  }
  return [
    { field: 'addressLine1', label: t('hosted.taxIdentity.street'), value: ctx.address?.line1 ?? null },
    { field: 'addressCity', label: t('hosted.taxIdentity.city'), value: ctx.address?.city ?? null },
  ];
}
