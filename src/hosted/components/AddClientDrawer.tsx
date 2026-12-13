import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import { useCreateCustomer } from '../data/customerQueries';
import { trackCustomerSaved } from '../analytics/customerSaved';
import { profileKey } from '../session/me';
import { CustomerForm } from './CustomerForm';
import { customerBodyOf, emptyCustomerForm, type CustomerFormValues } from './customerFormValues';
import { Drawer } from './Drawer';

/** MUT-788, MUT-1582: "Add a client". Person or Business; a name is enough, the rest is saved with it. */
export function AddClientDrawer({ profileId, onClose, onCreated }: { profileId: string; onClose: () => void; /** MUT-1777: the new customer's id, for the saved-row flash in a client's book. */ onCreated?: (customerId: string) => void }) {
  const t = useT();
  const ids = useId();
  const queryClient = useQueryClient();
  const createCustomer = useCreateCustomer(profileId);
  const [failed, setFailed] = useState<unknown>(null);
  const formId = `${ids}-form`;

  async function onSubmit(values: CustomerFormValues, number: string | null) {
    setFailed(null);
    const { name, taxId, address, email, phone, contactName, kind, country } = customerBodyOf(values, number);
    try {
      const created = await createCustomer.mutateAsync({ name, kind, ...(taxId ? { taxId } : {}), ...(address ? { address } : {}), ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(contactName ? { contactName } : {}), ...(country ? { country } : {}) });
      trackCustomerSaved({ kind, created: true, hasContact: contactName !== null, hasEmail: email !== null });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'getStarted') });
      onCreated?.(created.id);
      onClose();
    } catch (error) {
      setFailed(error);
    }
  }

  return (
    <Drawer help="customer-drawer" title={t('hosted.getStarted.addClientTitle')} onClose={onClose} closeLabel={t('hosted.getStarted.close')}
      footer={
        <button type="submit" form={formId} className="btn btn-primary btn-md" disabled={createCustomer.isPending}>
          {t('hosted.getStarted.add')}
        </button>
      }
    >
      <CustomerForm profileId={profileId} formId={formId} initial={emptyCustomerForm()} onSubmit={onSubmit} error={failed} pending={createCustomer.isPending} />
    </Drawer>
  );
}
