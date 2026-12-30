import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { useT } from '../../../lib/i18n/core';
import type { HostedProfile, IssuerDetails, IssuingSetup } from '../../api/client';
import { useMalafatReturn } from '../../data/malafatReturn';
import { MalafatMark } from '../../components/MalafatMark';
import { MalafatMissing } from '../../components/MalafatMissing';
import { useIssuerLogoUrl } from '../../data/issuingQueries';
import { offers } from '../../data/jurisdiction';
import { requiredMissing, type MissingItem, type MissingItemName } from '../../data/malafatFirm';
import { profilePagePath } from '../../shell/youRoutes';

/**
 * MUT-727 (epic MUT-713, ux F1, layout A): a Malafat firm's invoicing setup, read-only. Missing items first, each with its
 * Fix in Malafat link (a Partner); then what the next document prints, grouped as Malafat groups it: firm branding and
 * invoicing. Nothing here is edited; a row that was just fixed in Malafat tints once when the page re-reads.
 * MUT-1883 (ADR-542): the branding is the profile's now, edited on its Branding page: the group's Edit opens it there.
 */
const FLASH_MS = 1500;

/** The names of the items that were missing a render ago and are not now (derived state, no effect). */
function useFixedItems(missing: readonly string[]): ReadonlySet<string> {
  const [previous, setPrevious] = useState(missing);
  const [fixed, setFixed] = useState<readonly string[]>([]);
  if (missing.join('|') !== previous.join('|')) {
    setFixed(previous.filter((name) => !missing.includes(name)));
    setPrevious(missing);
  }
  useEffect(() => {
    if (fixed.length === 0) return;
    const timer = window.setTimeout(() => setFixed([]), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [fixed]);
  return new Set(fixed);
}

interface Row {
  /** The server's item name when the item can be missing; the row's own key otherwise. */
  key: string;
  label: string;
  value: ReactNode;
  /** The row's text for a long value's title. */
  full?: string;
}

export function MalafatInvoicing({ profile, setup, issuer }: { profile: HostedProfile; setup: IssuingSetup; issuer: IssuerDetails | null }) {
  const t = useT();
  const items = setup.missingItems;
  const required = requiredMissing(items);
  const byName = new Map<string, MissingItem>((items ?? []).map((i) => [i.item, i]));
  const fixed = useFixedItems(required.map((i) => i.item));
  const logoUrl = useIssuerLogoUrl(profile.id, setup.hasLogo);
  useMalafatReturn(profile.id, true);

  const text = (value: string | null | undefined, name?: MissingItemName): ReactNode => {
    const filled = value?.trim();
    if (filled) return <bdi title={filled}>{filled}</bdi>;
    return name && byName.get(name)?.required ? <Badge variant="warning" size="sm">{t('hosted.malafat.missing')}</Badge> : <span className="hp-muted">{t('hosted.malafat.notSet')}</span>;
  };
  const added = (on: boolean): ReactNode => (on ? <span>{t('hosted.malafat.added')}</span> : <span className="hp-muted">{t('hosted.malafat.notSet')}</span>);
  const place = [issuer?.address, issuer?.city].filter(Boolean).join(', ');

  const brand: Row[] = [
    { key: 'firmName', label: t('hosted.malafat.item.firmName'), value: text(issuer?.legalName, 'firmName') },
    { key: 'address', label: t('hosted.malafat.item.address'), value: text(place, 'address') },
    { key: 'phone', label: t('hosted.malafat.item.phone'), value: text(issuer?.phone) },
    { key: 'email', label: t('hosted.malafat.item.email'), value: text(issuer?.email) },
    { key: 'website', label: t('hosted.malafat.item.website'), value: text(issuer?.website) },
    { key: 'logo', label: t('hosted.malafat.item.logo'), value: logoUrl ? <span className="hp-mf-logo"><img src={logoUrl} alt="" /></span> : added(setup.hasLogo) },
    { key: 'signature', label: t('hosted.malafat.item.signature'), value: added(setup.hasSignature) },
    { key: 'stamp', label: t('hosted.malafat.item.stamp'), value: added(setup.hasStamp) },
    { key: 'footer', label: t('hosted.malafat.item.footer'), value: text(issuer?.footerNote, 'footer') },
  ];
  const invoicing: Row[] = [
    { key: 'vatId', label: t('hosted.malafat.item.vatId'), value: text(issuer?.vatId, 'vatId') },
    { key: 'dealerType', label: t('hosted.malafat.item.dealerType'), value: issuer?.dealerType ? <span>{t(`hosted.invoicing.details.dealer.${issuer.dealerType}`)}</span> : text(null, 'dealerType') },
    { key: 'bank', label: t('hosted.malafat.item.bank'), value: text(issuer?.bankDetails) },
    { key: 'language', label: t('hosted.malafat.item.language'), value: issuer ? <span>{t(`hosted.invoicing.defaults.languages.${issuer.defaultLanguage}`)}</span> : text(null) },
    { key: 'numbering', label: t('hosted.malafat.item.numbering'), value: setup.steps.numbering === 'done' ? <span>{t('hosted.malafat.added')}</span> : text(null, 'numbering') },
    ...(offers(profile, 'CLEARANCE') ? [{ key: 'taxAuthority', label: t('hosted.malafat.item.taxAuthority'), value: <span className={setup.steps.taxAuthority === 'done' ? undefined : 'hp-muted'}>{t(setup.steps.taxAuthority === 'done' ? 'hosted.malafat.connected' : 'hosted.malafat.notConnected')}</span> }] : []),
  ];

  const group = (title: string, rows: Row[], id: string, action?: ReactNode) => (
    <section className="hp-mf-group" aria-labelledby={id}>
      <h3 id={id}>
        {title}
        {action}
      </h3>
      <dl className="hp-mf-rows">
        {rows.map((row) => (
          <div key={row.key} className="hp-mf-row" data-testid={`malafat-row-${row.key}`} data-flash={fixed.has(row.key) || undefined}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );

  return (
    <div className="hp-mf" data-testid="malafat-invoicing">
      <p className="hp-mf-head">
        <MalafatMark size={16} />
        <span className="hp-mf-managed">{t('hosted.malafat.managed')}</span>
        {required.length === 0 ? (
          <Badge variant="success" size="sm" data-testid="malafat-ready">
            {t('hosted.malafat.ready')}
          </Badge>
        ) : (
          <Badge variant="warning" size="sm" data-testid="malafat-missing-count">
            {t('hosted.malafat.missingCount', { n: String(required.length) })}
          </Badge>
        )}
      </p>
      <MalafatMissing items={items} profileId={profile.id} place="setup" />
      {group(
        t('hosted.malafat.groupBrand'),
        brand,
        'mf-brand',
        <Link className="hp-link hp-mf-edit" to={profilePagePath(profile.id, profile.id, 'brand')} search={{ tab: 'identity' } as never} data-testid="malafat-brand-edit">
          {t('hosted.branding.edit')}
        </Link>,
      )}
      {group(t('hosted.malafat.groupInvoicing'), invoicing, 'mf-invoicing')}
    </div>
  );
}
