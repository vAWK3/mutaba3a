import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EntityTypeahead, type TypeaheadOption } from '../../components/ui/EntityTypeahead';
import { useT } from '../../lib/i18n/core';
import { useCustomerDirectory } from '../data/queries';
import { NAME_MAX_LENGTH } from './addPickerErrors';
import { AddClientDrawer } from './AddClientDrawer';
import type { Customer } from '../api/client';

/**
 * The hosted drawers' client field (MUT-44, MUT-133). Reuses EntityTypeahead's
 * presentational core, fed by the customer directory the portal already loads
 * for name resolution elsewhere — not the local app's ClientTypeahead, which
 * is Dexie-backed.
 *
 * MUT-286: where the person may add clients (`canCreate`, from
 * `canAddClient(profile)`: a profile they own), a typed name no client has gets an "Add client: «name»" row. MUT-1969: picking it opens the full Add client form
 * (AddClientDrawer, over the host, whose draft stays under it) instead of creating the client by name only; saving
 * selects the new client here. Elsewhere (a Malafat-fed profile, a firm) the row never appears:
 * Malafat or the firm owns the client list.
 */
export interface ClientPickerProps {
  profileId: string;
  value: string;
  onChange: (customerId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** The input's id, so the drawer's `<label htmlFor>` names it. */
  id?: string;
  /** Offer "Add client: «name»" for a name no client has (MUT-286). */
  canCreate?: boolean;
  /** Flash the field when another one filled it, e.g. from a picked matter (MUT-318 A3). */
  flashSignal?: number;
  /** Told when an Add «name» starts and ends, so the drawer holds Save meanwhile (MUT-318, usePendingPicks). */
  onCreatingChange?: (creating: boolean) => void;
  /**
   * MUT-509: "Add client «name»" creates nothing here; the name is handed back, and the caller creates the client with
   * its own save (the invoice approval). Implies `canCreate`.
   */
  onCreateDeferred?: (name: string) => void;
  /** MUT-509: the text the box starts with while no client is picked (the name read from an invoice). */
  initialText?: string;
  /** MUT-1956: told when the person types, so a caller can say whether the search had input (analytics only, never the text). */
  onTyped?: (hasText: boolean) => void;
  /** MUT-2594: see EntityTypeahead. */
  openOnFocus?: boolean;
}

const NEW_OPTION_ID = 'new';

function stopBubble(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

export function ClientPicker({ profileId, value, onChange, placeholder, disabled, id, canCreate: canCreateProp = false, flashSignal, onCreatingChange, onCreateDeferred, initialText = '', onTyped, openOnFocus }: ClientPickerProps) {
  const canCreate = canCreateProp || onCreateDeferred !== undefined;
  const t = useT();
  const { data: customers } = useCustomerDirectory(profileId);
  const [adding, setAdding] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState(initialText);
  const prevValue = useRef(value);

  // Sync the displayed text with the value prop (selection, prefill, reset) —
  // same pattern as the local app's ClientTypeahead/ProjectTypeahead.
  useEffect(() => {
    if (value) {
      const customer = customers?.get(value);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Sync displayed input with the value prop, same pattern as the local app's ClientTypeahead
      if (customer) setInputValue(customer.name);
    } else if (prevValue.current) {
      setInputValue('');
    }
    prevValue.current = value;
  }, [value, customers]);

  const options: TypeaheadOption<Customer>[] = useMemo(() => {
    if (!customers) return [];
    const trimmed = inputValue.trim();
    const lower = trimmed.toLowerCase();
    const list = Array.from(customers.values());
    const matched = lower ? list.filter((c) => c.name.toLowerCase().includes(lower)) : list;
    const results: TypeaheadOption<Customer>[] = matched.map((c) => ({ id: c.id, label: c.name, isNew: false, item: c, ...(c.kind === 'BUSINESS' && c.contactName ? { secondary: c.contactName } : {}) }));
    if (canCreate && trimmed && !list.some((c) => c.name.toLowerCase() === lower)) {
      results.push({ id: NEW_OPTION_ID, label: trimmed, isNew: true });
    }
    return results;
  }, [customers, inputValue, canCreate]);

  async function select(option: TypeaheadOption<Customer>): Promise<boolean> {
    if (!option.isNew) {
      setInputValue(option.label);
      onChange(option.id);
      return true;
    }
    if (onCreateDeferred) {
      setInputValue(option.label);
      onChange('');
      onCreateDeferred(option.label);
      return true;
    }
    // The typed text stays in the box, unpicked, until the form saves a client.
    setInputValue(option.label);
    prevValue.current = '';
    onChange('');
    onCreatingChange?.(true);
    setAdding(option.label);
    return true;
  }

  function closeAdd() {
    setAdding(null);
    onCreatingChange?.(false);
  }

  function added(created: Customer) {
    setInputValue(created.name);
    // The directory hasn't refetched yet; the sync effect mustn't clear the name it can't find.
    prevValue.current = created.id;
    onChange(created.id);
  }

  return (
    <>
    <EntityTypeahead<Customer>
      options={options}
      inputValue={inputValue}
      onInputChange={(next) => {
        setInputValue(next);
        onTyped?.(next.trim() !== '');
        // MUT-848: text that no longer reads as the pick drops the pick, so Save never files the earlier one under new
        // text. The sync effect mustn't then clear the box (prevValue).
        if (value && next !== customers?.get(value)?.name) {
          prevValue.current = '';
          onChange('');
        }
      }}
      onSelect={select}
      placeholder={placeholder}
      disabled={disabled}
      createLabel={t('hosted.clients.add')}
      id={id}
      flashSignal={flashSignal}
      maxLength={NAME_MAX_LENGTH}
      openOnFocus={openOnFocus}
    />
    {adding !== null && (
      // The drawer renders on the body: inside the host's <form> it would be a nested form, and its save navigated the page
      // (MUT-1969). In the React tree it still sits under the host's form and drag frame, so its submit and pointer events stop here.
      <div style={{ display: 'contents' }} onSubmit={stopBubble} onPointerDown={stopBubble} onPointerMove={stopBubble} onPointerUp={stopBubble} onPointerCancel={stopBubble}>
        {createPortal(<AddClientDrawer profileId={profileId} onClose={closeAdd} fromPicker={{ typed: adding, onSaved: added }} />, document.body)}
      </div>
    )}
    </>
  );
}
