import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Customer } from '../api/client';
import { trackCustomerSaved } from '../analytics/customerSaved';
import { useCreateCustomer, useUpdateCustomer } from '../data/customerQueries';
import { profileKey } from '../session/me';
import { CustomerForm } from './CustomerForm';
import { customerBodyOf, customerFormOf, type CustomerFormValues } from './customerFormValues';

/**
 * MUT-1967 (MUT-1951, option C): the Add client form without its drawer, so the Clients page's Add client drawer and the
 * issue drawer's second view are one component. It creates a client, or updates `customer` (the issue flow's fix and
 * Add number), and hands the saved client back. The host renders the footer button (`form={formId}`) from `pending`.
 */
export interface ClientSaveTracking {
  where: 'add_client' | 'issue_panel' | 'picker';
  openedFrom?: 'new' | 'fix' | 'allocation_line';
}

function useClientSave(profileId: string, customer: Customer | null, tracking: ClientSaveTracking) {
  const queryClient = useQueryClient();
  const create = useCreateCustomer(profileId);
  const update = useUpdateCustomer(profileId, customer?.id ?? '');
  const [error, setError] = useState<unknown>(null);

  async function save(values: CustomerFormValues, number: string | null): Promise<Customer | null> {
    setError(null);
    const body = customerBodyOf(values, number);
    try {
      let saved: Customer;
      if (customer) {
        saved = await update.mutateAsync({ version: customer.version, body });
      } else {
        const { name, taxId, address, email, phone, contactName, kind, country } = body;
        saved = await create.mutateAsync({ name, kind, ...(taxId ? { taxId } : {}), ...(address ? { address } : {}), ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(contactName ? { contactName } : {}), ...(country ? { country } : {}) });
        void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'getStarted') });
      }
      trackCustomerSaved({
        kind: body.kind,
        created: !customer,
        hasContact: body.contactName !== null,
        hasEmail: body.email !== null,
        ...(tracking.where === 'issue_panel' ? { where: 'issue_panel' as const, numberAdded: body.taxId !== null && !customer?.taxId, ...(tracking.openedFrom ? { openedFrom: tracking.openedFrom } : {}) } : {}),
        // MUT-1969 (contract 2.160.0): saved from a drawer's client picker.
        ...(tracking.where === 'picker' ? { where: 'picker' as const, numberAdded: body.taxId !== null } : {}),
      });
      return saved;
    } catch (failure) {
      setError(failure);
      return null;
    }
  }

  return { save, error, pending: create.isPending || update.isPending };
}

export function AddClientView({
  profileId,
  formId,
  customer = null,
  initial,
  requireTaxId = false,
  focusTaxId = false,
  tracking,
  onSaved,
  onPendingChange,
}: {
  profileId: string;
  formId: string;
  /** The client to update (the issue flow's fix and Add number); null creates one. */
  customer?: Customer | null;
  /** The values a new client starts with (the issue flow: from the typed text). */
  initial: CustomerFormValues;
  requireTaxId?: boolean;
  focusTaxId?: boolean;
  tracking: ClientSaveTracking;
  onSaved: (customer: Customer) => void;
  /** The host's footer button follows the save. */
  onPendingChange?: (pending: boolean) => void;
}) {
  const client = useClientSave(profileId, customer, tracking);
  return (
    <CustomerForm
      profileId={profileId}
      formId={formId}
      initial={customer ? customerFormOf(customer) : initial}
      onSubmit={async (values, number) => {
        onPendingChange?.(true);
        const saved = await client.save(values, number);
        onPendingChange?.(false);
        if (saved) onSaved(saved);
      }}
      error={client.error}
      pending={client.pending}
      requireTaxId={requireTaxId}
      {...(focusTaxId ? { focusField: 'taxId' as const } : {})}
      {...(customer ? { existingName: customer.name } : {})}
    />
  );
}
