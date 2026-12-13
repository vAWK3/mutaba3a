import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import type { TaxIdentity, UpdateTaxIdentityRequest } from '../api/client';
import { saveProblemOf, type SaveProblem } from '../data/taxIdentityRules';
import { taxIdentityKey, useMarkTaxIdentitySeen, useRevealIdNumber, useTaxIdentity, useUpdateTaxIdentity } from '../data/taxIdentityQueries';
import { useOnline } from '../data/useOnline';
import { Drawer } from './Drawer';
import { QueryView } from './QueryView';
import { TaxIdentityForm } from './TaxIdentityForm';
import { TransferGroup } from './TransferGroup';
import { businessDetailsOn } from '../data/transferRules';
import { useMe } from '../session/me';
import { useInvoicingWorthAsking, useIssuingSetup } from '../data/issuingQueries';

/**
 * MUT-1409 (epic MUT-1400, ADR-474): Business details, the profile's registration fields in a URL drawer
 * (`?businessDetails=<profileId>`) on the profile chip's sheet. The same form as the accountant's Full details. Opening it
 * tells the server the owner has seen what the accountant changed; the labels stay on screen until the drawer closes.
 */
const FORM_ID = 'hosted-business-details-form';

export function BusinessDetailsDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  const identity = useTaxIdentity(profileId);
  const [dirty, setDirty] = useState(false);
  return (
    <Drawer title={t('hosted.taxIdentity.title')} onClose={onClose} closeLabel={t('common.close')} footer={<Footer profileId={profileId} dirty={dirty} onClose={onClose} />}>
      <QueryView queries={[identity]} data={identity.data}>
        {(data) => <Loaded profileId={profileId} identity={data} onDirty={setDirty} />}
      </QueryView>
    </Drawer>
  );
}

/** MUT-1657: the same form as a section of the profile's settings page; Save sits under it, and there is nothing to cancel to. */
export function BusinessDetailsPane({ profileId }: { profileId: string }) {
  const identity = useTaxIdentity(profileId);
  const [dirty, setDirty] = useState(false);
  return (
    <>
      <QueryView queries={[identity]} data={identity.data}>
        {(data) => <Loaded profileId={profileId} identity={data} onDirty={setDirty} />}
      </QueryView>
      <div className="hp-page-actions">
        <Footer profileId={profileId} dirty={dirty} />
      </div>
    </>
  );
}

function Footer({ profileId, dirty, onClose }: { profileId: string; dirty: boolean; onClose?: () => void }) {
  const t = useT();
  const online = useOnline();
  const update = useUpdateTaxIdentity(profileId);
  return (
    <div className="drawer-footer-right">
      {!online && <span className="hp-muted">{t('hosted.taxIdentity.offline')}</span>}
      {onClose && (
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      )}
      <Button type="submit" form={FORM_ID} disabled={!dirty || !online || update.isPending}>
        {update.isPending ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}

function Loaded({ profileId, identity, onDirty }: { profileId: string; identity: TaxIdentity; onDirty: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const t = useT();
  const online = useOnline();
  const update = useUpdateTaxIdentity(profileId);
  const me = useMe();
  const profile = me.profiles.find((p) => p.id === profileId);
  const reveal = useRevealIdNumber(profileId);
  const seen = useMarkTaxIdentitySeen(profileId);
  const [changed] = useState(() => new Set<string>(identity.changedByAccountant));
  // MUT-1856: what issuing still needs is flagged on its field (owners and co-owners; the setup answers only where issuing is on).
  const setup = useIssuingSetup(profileId, useInvoicingWorthAsking(profile ?? null));
  const needed = useMemo(() => new Set<string>(setup.data?.missing.includes('TAX_IDENTITY') ? (setup.data.taxIdentityFields ?? []) : []), [setup.data]);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [reloads, setReloads] = useState(0);
  const told = useRef(false);

  // Opening the drawer is what clears the accountant's marks (once); the ones read now stay on screen.
  useEffect(() => {
    if (told.current || identity.changedByAccountant.length === 0) return;
    told.current = true;
    seen.mutate();
  }, [identity.changedByAccountant.length, seen]);

  const save = (patch: UpdateTaxIdentityRequest) => {
    setProblem(null);
    update.mutate(
      { body: patch, version: identity.version },
      {
        onSuccess: (saved) => {
          onDirty(false);
          if (patch.businessType && saved.businessType) void trackPortal('tax_identity_answered', { business_type: saved.businessType.toLowerCase(), at: 'settings' });
          if (patch.activity && saved.businessType) void trackPortal('tax_identity_answered', { business_type: saved.businessType.toLowerCase(), at: 'settings', field: 'activity' });
        },
        onError: (error) => setProblem(saveProblemOf(error)),
      },
    );
  };

  return (
    <>
      {problem?.kind === 'conflict' && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{t('hosted.taxIdentity.changedElsewhere')}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setProblem(null);
              setReloads((n) => n + 1);
              onDirty(false);
              void queryClient.invalidateQueries({ queryKey: taxIdentityKey(profileId) });
            }}
          >
            {t('hosted.taxIdentity.reload')}
          </Button>
        </div>
      )}
      <TaxIdentityForm
        key={`${identity.version}:${reloads}`}
        formId={FORM_ID}
        identity={identity}
        changed={changed}
        changedLabelKey="hosted.taxIdentity.changedByAccountant"
        reveal={() => reveal.mutateAsync()}
        problem={problem}
        busy={update.isPending}
        offline={!online}
        onSubmit={save}
        onDirty={onDirty}
        needed={needed}
      />
      {profile?.type === 'BUSINESS' && businessDetailsOn(me) && <TransferGroup profile={profile} />}
    </>
  );
}
