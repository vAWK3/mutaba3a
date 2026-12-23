import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useClientProjectCascade } from '../../lib/forms/useClientProjectCascade';
import { useProjectDirectory } from '../data/queries';
import type { Project } from '../api/client';
import { useProjectsV2 } from '../session/features';

const ownerOf = (matter: Project) => matter.customerId;

/**
 * The local app's client ↔ matter cascade in a hosted drawer (MUT-318, design review 2A): picking a matter with no client
 * fills the client, and a client change clears a matter of another client. Read over every client's matters. Returns a
 * counter for the client field's `flashSignal`, so a filled client shows where it came from (Apple design review A3).
 */
export function useMatterCascade(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the shared hook takes any form, as the local drawers' do
  form: UseFormReturn<any>,
  profileId: string,
  clientFieldName: string,
): number {
  const v2 = useProjectsV2();
  const { data: matters } = useProjectDirectory(profileId, undefined, v2 ? 'all' : undefined);
  // projects_v2: a project of another customer is no error (the picker says so, with "Use {customer}"), so the shared
  // cascade, which would clear it, is fed nothing; picking a customer's project only fills an empty Customer field.
  const projectsData = useMemo(() => (matters && !v2 ? Array.from(matters.values()) : []), [matters, v2]);
  const [clientFlash, setClientFlash] = useState(0);
  const onAutoFill = useCallback(() => setClientFlash((n) => n + 1), []);
  useClientProjectCascade({ form, projectsData, ownerOf, clientFieldName, onAutoFill });
  const projectId = form.watch('projectId') as string | undefined;
  const last = useRef('');
  useEffect(() => {
    if (!v2 || !projectId || projectId === last.current) return;
    last.current = projectId;
    const owner = matters?.get(projectId)?.customerId;
    if (owner && !form.getValues(clientFieldName)) {
      form.setValue(clientFieldName, owner, { shouldDirty: true });
      // the flash is a one-shot cue for the field this effect just filled in the form (an external store)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- same one-shot cue as useClientProjectCascade's onAutoFill
      onAutoFill();
    }
  }, [v2, projectId, matters, form, clientFieldName, onAutoFill]);
  return clientFlash;
}
