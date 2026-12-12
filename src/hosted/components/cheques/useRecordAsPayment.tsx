import { useState, type ReactNode } from 'react';
import type { Currency, HostedProfile } from '../../api/client';
import { billsWritable } from '../../data/billRules';
import { useIsLocalMode } from '../../session/mode';
import type { ChequeDraft } from './chequeForm';
import { WhatPaysSheet } from './WhatPaysSheet';

/**
 * MUT-1827 (ux.md F3): the own-cheque card's "Record as a payment". `props` go to the received-cheque `ChequeBlock`
 * (empty where the profile cannot write bills, so the card then offers only "It's received"); `sheet` is the
 * "What does it pay?" sheet the host renders beside its drawer.
 */
export function useRecordAsPayment(profile: HostedProfile, currency: Currency, writable: boolean): { props: { onRecordAsPayment?: (draft: ChequeDraft) => void }; sheet: ReactNode } {
  const local = useIsLocalMode();
  const [draft, setDraft] = useState<ChequeDraft | null>(null);
  const offered = !local && billsWritable(profile, writable);
  return {
    props: offered ? { onRecordAsPayment: setDraft } : {},
    sheet: draft ? <WhatPaysSheet profileId={profile.id} draft={draft} currency={currency} onClose={() => setDraft(null)} /> : null,
  };
}
