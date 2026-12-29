import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import type { TaxIdentity, UpdateTaxIdentityRequest } from '../api/client';
import { DEFAULT_ADDRESS_COUNTRY, businessAddressOpen, saveProblemOf, type SaveProblem } from '../data/taxIdentityRules';
import { gapsOf, type AddressDraft } from '../data/identityGroups';
import { taxIdentityKey, useMarkTaxIdentitySeen, useRevealIdNumber, useTaxIdentity, useUpdateTaxIdentity } from '../data/taxIdentityQueries';
import { useUpdateProfile } from '../data/profileQueries';
import { useOnline } from '../data/useOnline';
import { offers } from '../data/jurisdiction';
import { BillingAddressDrawer } from './BillingAddressDrawer';
import { BillingAddressRow } from './BillingAddressRow';
import { Drawer } from './Drawer';
import { RowGroup } from './YouRows';
import { QueryView } from './QueryView';
import { TaxIdentityForm } from './TaxIdentityForm';
import { TransferGroup } from './TransferGroup';
import { businessDetailsOn } from '../data/transferRules';
import { ME_KEY, useMe } from '../session/me';
import { setupKey, useInvoicingWorthAsking, useIssuingSetup } from '../data/issuingQueries';
import { TwoFactorIssuingPrompt } from '../twoFactor/TwoFactorIssuingPrompt';
import { isTwoFactorRefusal } from '../twoFactor/twoFactor';

/**
 * MUT-1409 (epic MUT-1400, ADR-474): Business details, the profile's registration fields in a URL drawer
 * (`?businessDetails=<profileId>`) on the profile chip's sheet. The same form as the accountant's Full details. Opening it
 * tells the server the owner has seen what the accountant changed; the labels stay on screen until the drawer closes.
 *
 * MUT-1948 (option B): the drawer reads first; the footer (Cancel, Save) shows only while a group is open. MUT-1964
 * (ONE_BUSINESS_IDENTITY): the form gains the profile's address, saved with `PATCH /v1/profiles/{id}` before the
 * identity's own save; a refusal for the second sign-in step shows its prompt over the form.
 */
const FORM_ID = 'hosted-business-details-form';

interface Editing {
  editing: boolean;
  setEditing: (editing: boolean) => void;
  dirty: boolean;
  /** Something was typed or picked, not only the legal name offered from the profile (MUT-2669). */
  typed: boolean;
  setDirty: (dirty: boolean, source?: 'prefill') => void;
  /** Cancel discards what is typed: the form is drawn again from what is saved. */
  resets: number;
  reset: () => void;
}

function useEditing(): Editing {
  const [editing, setEditing] = useState(false);
  const [dirty, setIsDirty] = useState(false);
  const [typed, setTyped] = useState(false);
  const [resets, setResets] = useState(0);
  const setDirty = useCallback((next: boolean, source?: 'prefill') => {
    setIsDirty(next);
    setTyped(next && source !== 'prefill');
  }, []);
  const reset = useCallback(() => {
    setDirty(false);
    setResets((n) => n + 1);
  }, [setDirty]);
  return { editing, setEditing, dirty, typed, setDirty, resets, reset };
}

export function BusinessDetailsDrawer(props: { profileId: string; onClose: () => void }) {
  const profile = useMe().profiles.find((p) => p.id === props.profileId);
  // MUT-2420: a country without Israel's registration numbers has the billing address as its details.
  return offers(profile, 'REGISTRATION_NUMBERS') ? <RegistrationDrawer {...props} /> : <BillingAddressDrawer {...props} />;
}

function RegistrationDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  const identity = useTaxIdentity(profileId);
  const state = useEditing();
  return (
    <Drawer title={t('hosted.taxIdentity.title')} onClose={onClose} closeLabel={t('common.close')} footer={state.editing ? <Footer profileId={profileId} state={state} /> : undefined}>
      <QueryView queries={[identity]} data={identity.data}>
        {(data) => <Loaded profileId={profileId} identity={data} state={state} />}
      </QueryView>
    </Drawer>
  );
}

/**
 * MUT-1657: the same form as a section of the profile's settings page, with nothing to close. The page has another
 * form, so Save and Cancel sit under it only once something here changed (MUT-2669); while the other form is being
 * saved (`otherUnsaved`), an offered legal name alone doesn't add a second Save.
 */
export function BusinessDetailsPane(props: { profileId: string; otherUnsaved?: boolean }) {
  const t = useT();
  const me = useMe();
  const profile = me.profiles.find((p) => p.id === props.profileId);
  if (!profile || offers(profile, 'REGISTRATION_NUMBERS')) return <RegistrationPane {...props} />;
  return (
    <>
      {profile.owned === true && (
        <RowGroup>
          <BillingAddressRow profile={profile} label={t('hosted.billingAddress.title')} />
        </RowGroup>
      )}
      {businessDetailsOn(me) && <TransferGroup profile={profile} />}
    </>
  );
}

function RegistrationPane({ profileId, otherUnsaved = false }: { profileId: string; otherUnsaved?: boolean }) {
  const identity = useTaxIdentity(profileId);
  const state = useEditing();
  return (
    <>
      <QueryView queries={[identity]} data={identity.data}>
        {(data) => <Loaded profileId={profileId} identity={data} state={state} />}
      </QueryView>
      {state.dirty && (state.typed || !otherUnsaved) && (
        <div className="hp-page-actions">
          <Footer profileId={profileId} state={state} />
        </div>
      )}
    </>
  );
}

function Footer({ profileId, state }: { profileId: string; state: Editing }) {
  const t = useT();
  const online = useOnline();
  const update = useUpdateTaxIdentity(profileId);
  return (
    <div className="drawer-footer-right">
      {!online && <span className="hp-muted">{t('hosted.taxIdentity.offline')}</span>}
      <Button type="button" variant="secondary" onClick={state.reset}>
        {t('common.cancel')}
      </Button>
      <Button type="submit" form={FORM_ID} disabled={!state.dirty || !online || update.isPending}>
        {update.isPending ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}

function Loaded({ profileId, identity, state }: { profileId: string; identity: TaxIdentity; state: Editing }) {
  const queryClient = useQueryClient();
  const t = useT();
  const online = useOnline();
  const update = useUpdateTaxIdentity(profileId);
  const updateProfile = useUpdateProfile(profileId);
  const me = useMe();
  const profile = me.profiles.find((p) => p.id === profileId);
  const reveal = useRevealIdNumber(profileId);
  const seen = useMarkTaxIdentitySeen(profileId);
  const [changed] = useState(() => new Set<string>(identity.changedByAccountant));
  // MUT-1856: what issuing still needs is named in one summary (owners and co-owners; the setup answers only where issuing is on).
  const setup = useIssuingSetup(profileId, useInvoicingWorthAsking(profile ?? null));
  const withAddress = businessAddressOpen(me, profile);
  const gaps = useMemo(() => {
    const fields = setup.data?.missing.includes('TAX_IDENTITY') ? (setup.data.taxIdentityFields ?? []) : [];
    return gapsOf(new Set<string>(fields), withAddress && setup.data?.identity?.addressMissing === true);
  }, [setup.data, withAddress]);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [refusal, setRefusal] = useState<unknown>(null);
  const [reloads, setReloads] = useState(0);
  const [saves, setSaves] = useState(0);
  const told = useRef(false);
  const { setDirty, setEditing } = state;

  // Opening the drawer is what clears the accountant's marks (once); the ones read now stay on screen.
  useEffect(() => {
    if (told.current || identity.changedByAccountant.length === 0) return;
    told.current = true;
    seen.mutate();
  }, [identity.changedByAccountant.length, seen]);

  const address: AddressDraft | null | undefined = withAddress ? (profile?.address ? { line1: profile.address.line1, city: profile.address.city } : null) : undefined;

  const save = async (patch: UpdateTaxIdentityRequest, newAddress?: AddressDraft) => {
    setProblem(null);
    setRefusal(null);
    try {
      // The address first: a refusal there (the second sign-in step, a stale version) stops before anything is half-saved.
      if (newAddress && profile) {
        const country = profile.address?.country ?? DEFAULT_ADDRESS_COUNTRY;
        const postalCode = profile.address?.postalCode ?? undefined;
        await updateProfile.mutateAsync({ body: { address: { ...newAddress, country, ...(postalCode ? { postalCode } : {}) } }, version: profile.version });
        void queryClient.invalidateQueries({ queryKey: setupKey(profileId) });
      }
      const saved = Object.keys(patch).length > 0 ? await update.mutateAsync({ body: patch, version: identity.version }) : null;
      setDirty(false);
      setSaves((n) => n + 1);
      if (saved && patch.businessType && saved.businessType) void trackPortal('tax_identity_answered', { business_type: saved.businessType.toLowerCase(), at: 'settings' });
      if (saved && patch.activity && saved.businessType) void trackPortal('tax_identity_answered', { business_type: saved.businessType.toLowerCase(), at: 'settings', field: 'activity' });
    } catch (error) {
      setProblem(saveProblemOf(error));
      setRefusal(error);
    }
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
              setRefusal(null);
              setReloads((n) => n + 1);
              setDirty(false);
              void queryClient.invalidateQueries({ queryKey: taxIdentityKey(profileId) });
              void queryClient.invalidateQueries({ queryKey: ME_KEY });
            }}
          >
            {t('hosted.taxIdentity.reload')}
          </Button>
        </div>
      )}
      {isTwoFactorRefusal(refusal) && <TwoFactorIssuingPrompt error={refusal} />}
      <TaxIdentityForm
        key={`${identity.version}:${reloads}:${saves}:${state.resets}`}
        formId={FORM_ID}
        identity={identity}
        changed={changed}
        changedLabelKey="hosted.taxIdentity.changedByAccountant"
        reveal={() => reveal.mutateAsync()}
        problem={problem}
        busy={update.isPending || updateProfile.isPending}
        offline={!online}
        onSubmit={(patch, newAddress) => void save(patch, newAddress)}
        onDirty={setDirty}
        onEditingChange={setEditing}
        gaps={gaps}
        address={address}
        prefillName={withAddress ? profile?.name : undefined}
      />
      {profile?.type === 'BUSINESS' && businessDetailsOn(me) && <TransferGroup profile={profile} />}
    </>
  );
}
