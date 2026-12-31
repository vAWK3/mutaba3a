import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Skeleton } from '../../components/QueryView';
import { SectionTabs } from '../../components/SectionTabs';
import { useBusinessBrand } from '../../data/businessBrandQueries';
import { useIssuer, useIssuingSetup } from '../../data/issuingQueries';
import { profilePagePath } from '../../shell/youRoutes';
import { InvoicingSetupPage } from '../invoicing/InvoicingSetupPage';
import type { SetupStep } from '../invoicing/setupSteps';
import { DocumentsPanel, IdentityPanel, MailPanel } from './BrandPanels';
import { PageLayoutHost } from './PageLayoutDrawer';
import { BRAND_TABS, brandEditable, nextSuggestion, tabsMissing, type BrandTab } from './brandRules';
import './brand.css';

/**
 * MUT-1883 (ADR-542, layout B): the business's Branding, a section of the profile's settings page
 * (`/p/:id/profiles/:editId/brand?tab=`). Malafat's tabs: Identity (the essentials, the logo, the colour, the document
 * languages), Documents (the letterhead beside its preview, the footer, the disclaimer), Mail (reply-to, social links)
 * and Invoicing (the existing setup, embedded). The tabs are links, so a tab is an address (the fix links open one). A
 * dot marks a tab with an essential missing; the one recommended `next` sits above them. Edits happen in the tab's
 * panel; a Bookkeeper reads everything, and while Malafat's last brand pack is being imported nothing saves.
 */
export function BrandSection({ work, profile, tab, back, step, invoicingOwnSection = false }: { work: HostedProfile; profile: HostedProfile; tab: BrandTab; back?: string; step?: SetupStep; /** MUT-2553: the settings page has its own Invoicing section, so no tab repeats it. */ invoicingOwnSection?: boolean }) {
  const t = useT();
  const brand = useBusinessBrand(profile.id);
  const setup = useIssuingSetup(profile.id);
  const issuer = useIssuer(profile.id);
  const path = profilePagePath(work.id, profile.id, 'brand');
  // MUT-2791: the Identity form's key while its save is under way or partly refused, so what was typed stays.
  const [heldRound, setHeldRound] = useState<string | null>(null);
  const kept: Record<string, string> = back ? { back } : {};

  if (brand.error || issuer.error) {
    return (
      <div className="hp-setup-failed" role="alert">
        <p>{t('hosted.invoicing.loadFailed')}</p>
        <Button
          variant="secondary"
          onClick={() => {
            void brand.refetch();
            void issuer.refetch();
          }}
        >
          {t('hosted.invoicing.retry')}
        </Button>
      </div>
    );
  }
  if (!brand.data || issuer.data === undefined) return <Skeleton />;

  const record = brand.data;
  const editable = brandEditable(profile);
  const locked = !editable || record.importPending;
  const missing = tabsMissing(record, setup.data);
  const next = editable ? nextSuggestion(record.tiers) : null;
  const panel = { profile, brand: record, issuer: issuer.data, setup: setup.data, locked };
  // A save (a new record or issuer version) starts the tab's form again from what is saved.
  const saveRound = `${record.version}-${issuer.data?.version ?? 0}`;

  return (
    <div className="hp-brand" data-testid="brand-section">
      {!editable && (
        <p className="hp-readonly" role="note" data-testid="brand-read-only">
          {t('hosted.branding.readOnly')}
        </p>
      )}
      {editable && record.importPending && (
        <p className="hp-banner hp-banner-warning" role="status" data-testid="brand-import-pending">
          {t('hosted.branding.importPending')}
        </p>
      )}
      {next && (
        <p className="hp-brand-next" data-testid="brand-next">
          <Link className="hp-link-button" to={path} search={{ ...kept, tab: next.tab } as never}>
            {t('hosted.branding.next', { item: t(next.label) })}
          </Link>
        </p>
      )}
      <div className="hp-brand-tabs">
        <SectionTabs
          label={t('hosted.branding.title')}
          tabs={BRAND_TABS.filter((id) => !(invoicingOwnSection && id === 'invoicing')).map((id) => ({
            to: path,
            search: { ...kept, tab: id },
            label: t(`hosted.branding.tab.${id}`),
            current: id === tab,
            ...(missing.has(id) ? { dot: { phase: 'in' as const, label: t('hosted.branding.tabMissing') } } : {}),
          }))}
        />
      </div>
      <div className="hp-brand-panel" data-testid={`brand-panel-${tab}`}>
        {tab === 'identity' ? (
          <IdentityPanel key={heldRound ?? saveRound} {...panel} onHoldForm={(hold) => setHeldRound((current) => (hold ? (current ?? saveRound) : null))} businessPath={profilePagePath(work.id, profile.id, 'details')} />
        ) : tab === 'documents' ? (
          <DocumentsPanel key={saveRound} {...panel} />
        ) : tab === 'mail' ? (
          <MailPanel key={saveRound} {...panel} />
        ) : (
          <InvoicingSetupPage profile={profile} initialStep={step} embedded />
        )}
      </div>
      {tab === 'documents' && <PageLayoutHost profile={profile} editable={!locked} imagesKey={`${record.images.logo}-${record.images.signature}-${record.images.stamp}-${issuer.data?.version ?? 0}-0`} issuer={issuer.data} />}
    </div>
  );
}
