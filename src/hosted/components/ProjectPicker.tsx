import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { EntityTypeahead, type TypeaheadOption } from '../../components/ui/EntityTypeahead';
import { useT } from '../../lib/i18n/core';
import { useCustomerDirectory, useProjectDirectory } from '../data/queries';
import { useCreateProject } from '../data/projectQueries';
import { pickerRows } from '../data/projects';
import { isSubmitter } from '../data/roleAccess';
import { trackPortal } from '../analytics/portalAnalytics';
import { useProjectsV2 } from '../session/features';
import { useOptionalProfile } from '../session/me';
import { useToast } from './Toast';
import { addFailureKey, NAME_MAX_LENGTH } from './addPickerErrors';
import type { Currency, Project } from '../api/client';

/**
 * The hosted drawers' matter (project) field (MUT-44). See ClientPicker's doc comment — same reasoning, same reuse of
 * EntityTypeahead.
 *
 * MUT-318: where the person may add matters (`canCreate`, from `canAddClient(profile)`: `projects` is profile-dependent
 * exactly like `customers`), a typed name the chosen client has no matter for gets an "Add matter: «name»" row, created
 * under that client in the drawer's `currency`. A matter needs a client, so with none chosen there is no Add row and a
 * hint says why (read with the input, announced when it appears). With no client chosen each matter names its client.
 * The drawer's useClientProjectCascade fills the client from a picked matter and clears a matter of another client.
 */
export interface ProjectPickerProps {
  profileId: string;
  customerId?: string;
  value: string;
  onChange: (projectId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** The input's id, so the drawer's `<label htmlFor>` names it. */
  id?: string;
  /** Offer "Add matter: «name»" for a name the chosen client has no matter for (MUT-318). */
  canCreate?: boolean;
  /** The currency a new matter is opened in: the drawer's (MUT-318). */
  currency?: Currency;
  /** Told when an Add «name» starts and ends, so the drawer holds Save meanwhile (MUT-318, usePendingPicks). */
  onCreatingChange?: (creating: boolean) => void;
  /**
   * MUT-1457 (projects_v2): told with the customer of a picked project when the drawer has none yet (the Customer field
   * fills), and from the hint's "Use {customer}" when the project is another customer's.
   */
  onUseCustomer?: (customerId: string) => void;
}

const NEW_OPTION_ID = 'new';
const NEW_MATTER_ID = 'new-matter';

export function ProjectPicker({ profileId, customerId, value, onChange, placeholder, disabled, id, canCreate = false, currency, onCreatingChange, onUseCustomer }: ProjectPickerProps) {
  const t = useT();
  const v2 = useProjectsV2();
  const openProfile = useOptionalProfile();
  const submitter = openProfile !== null && isSubmitter(openProfile);
  const toast = useToast();
  const hintId = useId();
  // projects_v2: every project (those with no customer too), narrowed here by pickerRows; before it, the customer's matters
  const { data: projects } = useProjectDirectory(profileId, v2 ? undefined : customerId, v2 ? 'all' : undefined);
  const { data: customers } = useCustomerDirectory(profileId);
  const createProject = useCreateProject(profileId);
  const [inputValue, setInputValue] = useState('');
  const prevValue = useRef(value);
  // MUT-2612 (ADR-793): where the profile has Malafat's matters, the list is two headed groups and the pick says which
  const matters = v2 ? (openProfile?.matters ?? null) : null;
  const shown = useCallback((project: Project) => (matters ? t(project.isMatter ? 'hosted.mattersPage.picked' : 'hosted.mattersPage.pickedProject', { name: project.name }) : project.name), [matters, t]);

  useEffect(() => {
    if (value) {
      const project = projects?.get(value);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Sync displayed input with the value prop, same pattern as the local app's ProjectTypeahead
      if (project) setInputValue(shown(project));
    } else if (prevValue.current) {
      setInputValue('');
    }
    prevValue.current = value;
  }, [value, projects, shown]);

  const selected = value ? projects?.get(value) : undefined;
  const trimmed = (selected && inputValue === shown(selected) ? selected.name : inputValue).trim();
  const list = useMemo(() => (projects ? Array.from(projects.values()) : []), [projects]);
  const isUnknownName = trimmed !== '' && !list.some((p) => p.name.toLowerCase() === trimmed.toLowerCase());
  // MUT-851: the server refuses a matter under an archived client, so no Add row is offered under one.
  const clientArchived = Boolean(customerId) && customers?.get(customerId!)?.status === 'ARCHIVED';
  // projects_v2: a project needs no customer or currency; a firm submitter adds none
  const offersAdd = v2 ? canCreate && !submitter && isUnknownName && !clientArchived : canCreate && Boolean(customerId) && Boolean(currency) && isUnknownName && !clientArchived;
  const needsClient = !v2 && canCreate && !customerId && isUnknownName;
  const archivedHint = canCreate && clientArchived && isUnknownName;
  const picked = value ? projects?.get(value) : undefined;
  const otherCustomer = v2 && picked?.customerId && customerId && picked.customerId !== customerId ? customers?.get(picked.customerId) : undefined;
  const hint = otherCustomer ? t('hosted.projects.forCustomer', { customer: otherCustomer.name }) : needsClient ? t('hosted.matters.needsClient') : archivedHint ? t('hosted.matters.archivedClient') : '';

  const options: TypeaheadOption<Project>[] = useMemo(() => {
    if (!projects) return [];
    if (v2) {
      const rowsOf = (of: readonly Project[], group?: TypeaheadOption['group']) =>
        pickerRows(of, { customerId, query: trimmed }).map<TypeaheadOption<Project>>(({ project }) => ({
          id: project.id,
          label: project.name,
          isNew: false,
          item: project,
          secondary: project.customerId ? customers?.get(project.customerId)?.name : t('hosted.projects.noCustomer'),
          ...(group ? { group } : {}),
        }));
      const matterGroup = { key: 'matters', label: t('hosted.mattersPage.title') };
      // After a disconnect a matter stays on the entry that has it, and no new entry is offered one
      const offered = list.filter((p) => p.isMatter && (matters?.state === 'CONNECTED' || p.id === value));
      const rows = [...(matters ? rowsOf(offered, matterGroup) : []), ...rowsOf(list.filter((p) => !p.isMatter), matters ? { key: 'projects', label: t('hosted.nav.places.projects') } : undefined)];
      if (matters?.canCreate && offersAdd && customerId) rows.push({ id: NEW_MATTER_ID, label: trimmed, isNew: true, createLabel: t('hosted.mattersPage.new') });
      if (offersAdd) rows.push({ id: NEW_OPTION_ID, label: trimmed, isNew: true });
      return rows;
    }
    const lower = trimmed.toLowerCase();
    const matched = lower ? list.filter((p) => p.name.toLowerCase().includes(lower)) : list;
    const results: TypeaheadOption<Project>[] = matched.map((p) => ({
      id: p.id,
      label: p.name,
      isNew: false,
      item: p,
      // With no client chosen the list mixes every client's matters: name whose each one is (design review 1A)
      secondary: customerId || !p.customerId ? undefined : customers?.get(p.customerId)?.name,
    }));
    if (offersAdd) results.push({ id: NEW_OPTION_ID, label: trimmed, isNew: true });
    return results;
  }, [projects, list, trimmed, offersAdd, customerId, customers, v2, t, matters, value]);

  async function select(option: TypeaheadOption<Project>): Promise<boolean> {
    if (!option.isNew) {
      setInputValue(option.item ? shown(option.item) : option.label);
      onChange(option.id);
      // projects_v2: a customer's project fills an empty Customer field; another customer's shows the hint below
      if (v2 && option.item?.customerId && !customerId) onUseCustomer?.(option.item.customerId);
      return true;
    }
    onCreatingChange?.(true);
    try {
      const body = v2 ? { name: option.label, ...(customerId ? { customerId } : {}), ...(option.id === NEW_MATTER_ID ? { isMatter: true } : {}) } : { customerId: customerId!, name: option.label, currency: currency! };
      const created = await createProject.mutateAsync(body);
      if (option.id === NEW_MATTER_ID) void trackPortal('matter_created', {});
      onCreatingChange?.(false);
      setInputValue(shown(created));
      // The directory hasn't refetched yet; the sync effect mustn't clear the name it can't find.
      prevValue.current = created.id;
      onChange(created.id);
      return true;
    } catch (error) {
      // No `finally` (the React Compiler skips a component that has one): each path reports the end itself
      onCreatingChange?.(false);
      // As ClientPicker: the name stays in the box, unpicked, and any matter picked before it is dropped.
      setInputValue(option.label);
      prevValue.current = '';
      onChange('');
      toast(t(v2 ? 'hosted.projects.err.generic' : addFailureKey(error, 'matters')));
      return false;
    }
  }

  return (
    <>
      <EntityTypeahead<Project>
        options={options}
        inputValue={inputValue}
        onInputChange={(next) => {
          setInputValue(next);
          // MUT-848: text that no longer reads as the pick drops the pick, so Save never files the earlier one under new
          // text. The sync effect mustn't then clear the box (prevValue).
          if (value && (!selected || next !== shown(selected))) {
            prevValue.current = '';
            onChange('');
          }
        }}
        onSelect={select}
        placeholder={placeholder}
        disabled={disabled}
        createLabel={t(v2 ? 'hosted.projects.newInline' : 'hosted.matters.add')}
        id={id}
        describedBy={canCreate || v2 ? hintId : undefined}
        maxLength={NAME_MAX_LENGTH}
      />
      {(canCreate || v2) && (
        // Always mounted, empty when it doesn't apply: a live region must exist before its text changes to be announced
        <p id={hintId} className="form-hint" aria-live="polite" style={hint ? undefined : { margin: 0 }}>
          {hint}
          {otherCustomer && onUseCustomer && (
            <>
              {' '}
              <button type="button" className="hp-link-button" onClick={() => onUseCustomer(otherCustomer.id)}>
                {t('hosted.projects.useCustomer', { customer: otherCustomer.name })}
              </button>
            </>
          )}
        </p>
      )}
    </>
  );
}
