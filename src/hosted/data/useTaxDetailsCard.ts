import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { trackPortal } from '../analytics/portalAnalytics';
import type { HostedProfile, IssuingSetup, TaxIdentityIssuingField } from '../api/client';
import { setupKey } from './issuingQueries';
import { cardFieldsOf, emptyDraftOf, patchOfCard, problemsOf, type TaxDetailsDraft } from './taxDetailsGap';
import { saveProblemOf, type SaveProblem } from './taxIdentityRules';
import { useTaxIdentity, useUpdateTaxIdentity } from './taxIdentityQueries';

/**
 * MUT-1856 (epic MUT-1401, ADR-541): the issue drawer's tax details card, its data and its write. The drawer owns it so
 * Issue can save the details before it issues. Owners and co-owners only; a bookkeeper's card reads the setup.
 */

export interface TaxDetailsCardState {
  fields: TaxIdentityIssuingField[];
  draft: TaxDetailsDraft;
  setDraft: (draft: TaxDetailsDraft) => void;
  /** Issue was pressed with something still missing: every empty field is flagged. */
  flagged: boolean;
  problem: SaveProblem | null;
  loading: boolean;
  /** True when every field can be sent. */
  ready: boolean;
  /** Presses Issue without being ready: flags the fields. */
  flag: () => void;
  /** Writes the details; false when it did not (the card shows why). */
  save: () => Promise<boolean>;
  saving: boolean;
}

export function useTaxDetailsCard(profile: HostedProfile, setup: IssuingSetup, active: boolean): TaxDetailsCardState {
  const queryClient = useQueryClient();
  const identity = useTaxIdentity(profile.id, active);
  const update = useUpdateTaxIdentity(profile.id);
  const [edited, setEdited] = useState<TaxDetailsDraft | null>(null);
  const [flagged, setFlagged] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const read = identity.data ?? null;
  const draft = edited ?? emptyDraftOf(read);
  const missing = setup.taxIdentityFields ?? [];
  const fields = cardFieldsOf(missing, draft, read);
  const ready = read !== null && problemsOf(fields, draft).length === 0;

  const save = async (): Promise<boolean> => {
    if (!read || !ready) return false;
    setProblem(null);
    try {
      const saved = await update.mutateAsync({ body: patchOfCard(fields, draft), version: read.version });
      await queryClient.invalidateQueries({ queryKey: setupKey(profile.id) });
      if (saved.businessType && fields.includes('businessType')) void trackPortal('tax_identity_answered', { business_type: saved.businessType.toLowerCase(), at: 'issue' });
      return true;
    } catch (error) {
      setProblem(saveProblemOf(error));
      if (saveProblemOf(error).kind === 'conflict') void identity.refetch();
      return false;
    }
  };

  return { fields, draft, setDraft: setEdited, flagged, problem, loading: active && identity.data === undefined, ready, flag: () => setFlagged(true), save, saving: update.isPending };
}
