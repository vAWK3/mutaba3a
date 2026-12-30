import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import type { BillingDetails } from '../api/client';
import { billingDetailsBody, billingDraftOf, billingSaveProblemOf, missingBillingFields, type BillingAddressDraft, type BillingAddressField, type BillingSaveProblem } from '../data/billingAddressForm';
import { clearOverlay } from '../data/filters';
import { billingDetailsKey, useBillingDetails, useSaveBillingDetails } from '../data/billingDetailsQueries';
import { rulesOfCountry } from '../data/jurisdiction';
import { useOnline } from '../data/useOnline';
import { useMe, usePersonWritable } from '../session/me';
import { BillingAccountRow, BillingAddressFields } from './BillingAddressFields';
import { Drawer } from './Drawer';
import { QueryView } from './QueryView';
import { useToast } from './Toast';

/**
 * MUT-2420 (ADR-785, wireframes 4 and 5): a business's billing address (`?billingAddress=<profileId>`), confirmed the
 * first time and edited after. It opens on a read-only business too: confirming is what opens that business again.
 */
const FORM_ID = 'hosted-billing-address-form';

export function BillingAddressDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  const online = useOnline();
  const details = useBillingDetails(profileId);
  const save = useSaveBillingDetails(profileId);
  const confirmed = Boolean(details.data?.confirmedAt);
  return (
    <Drawer
      title={t(confirmed ? 'hosted.billingAddress.title' : 'hosted.billingAddress.confirmTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} disabled={!details.data || !online || save.isPending}>
            {save.isPending ? t('common.saving') : t(confirmed ? 'common.save' : 'hosted.billingAddress.confirm')}
          </Button>
        </div>
      }
    >
      <QueryView queries={[details]} data={details.data}>
        {(data) => <Form key={data.version} details={data} save={save} profileId={profileId} onSaved={onClose} />}
      </QueryView>
    </Drawer>
  );
}

const PROBLEM_KEYS: Readonly<Record<Exclude<BillingSaveProblem, 'countryInvalid' | 'conflict'>, string>> = {
  countryLocked: 'hosted.billingAddress.locked',
  failed: 'hosted.profiles.errors.generic',
};

function Form({ profileId, details, save, onSaved }: { profileId: string; details: BillingDetails; save: ReturnType<typeof useSaveBillingDetails>; onSaved: () => void }) {
  const t = useT();
  const me = useMe();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const mayAdd = usePersonWritable();
  const navigate = useNavigate();
  const addBusiness = () => void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...clearOverlay(prev), newProfile: true }) } as never);
  const [draft, setDraft] = useState<BillingAddressDraft>(() => billingDraftOf(details));
  const [missing, setMissing] = useState<ReadonlySet<BillingAddressField>>(new Set());
  const problem = save.error ? billingSaveProblemOf(save.error) : null;

  const change = (patch: Partial<BillingAddressDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setMissing((current) => new Set([...current].filter((field) => !(field in patch))));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const gaps = missingBillingFields(draft);
    setMissing(new Set(gaps));
    if (gaps.length > 0 || save.isPending) return;
    save.mutate(
      { body: billingDetailsBody(draft), version: details.version },
      {
        onSuccess: () => {
          if (!details.confirmedAt) void trackPortal('billing_details_confirmed', { at: 'prompt', own_rules: rulesOfCountry(me, draft.country)?.offers('STATUTORY_VAT') === true });
          showToast(t('hosted.billingAddress.saved'), { tone: 'info' });
          onSaved();
        },
      },
    );
  };

  return (
    <form id={FORM_ID} onSubmit={submit} noValidate>
      {problem === 'conflict' && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{t('hosted.taxIdentity.changedElsewhere')}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              save.reset();
              void queryClient.invalidateQueries({ queryKey: billingDetailsKey(profileId) });
            }}
          >
            {t('hosted.taxIdentity.reload')}
          </Button>
        </div>
      )}
      {problem && problem !== 'conflict' && problem !== 'countryInvalid' && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{t(PROBLEM_KEYS[problem])}</span>
          {/* MUT-2743: this business stays with its documents; the other country is a business of its own. */}
          {problem === 'countryLocked' && mayAdd && (
            <Button type="button" variant="secondary" size="sm" onClick={addBusiness}>
              {t('hosted.billingAddress.addBusiness')}
            </Button>
          )}
        </div>
      )}
      <BillingAddressFields id={FORM_ID} me={me} draft={draft} onChange={change} missing={missing} disabled={save.isPending} countryLocked={details.countryLocked} countryInvalid={problem === 'countryInvalid'} />
      <BillingAccountRow me={me} />
    </form>
  );
}
