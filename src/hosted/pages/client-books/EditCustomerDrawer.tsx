import { useId, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Drawer } from '../../components/Drawer';
import { CustomerForm } from '../../components/CustomerForm';
import { OfficeWriterLine } from '../../components/OfficeWriterLine';
import { customerBodyOf, customerFormOf, type CustomerFormValues } from '../../components/customerFormValues';
import { useUpdateCustomer } from '../../data/customerQueries';
import type { Customer } from '../../api/client';

/**
 * MUT-1777: the office edits one of a client's customers in the client's book: the normal customer form on the client's
 * profile, saved at the version read (If-Match), with the office line when the office wrote or amended it.
 */
export function EditCustomerDrawer({ profileId, customer, onClose, onSaved }: { profileId: string; customer: Customer; onClose: () => void; onSaved: (customerId: string) => void }) {
  const { t } = useLanguage();
  const formId = `${useId()}-form`;
  const update = useUpdateCustomer(profileId, customer.id);
  const [failed, setFailed] = useState<unknown>(null);

  async function onSubmit(values: CustomerFormValues, number: string | null) {
    setFailed(null);
    try {
      await update.mutateAsync({ version: customer.version, body: customerBodyOf(values, number) });
      onSaved(customer.id);
      onClose();
    } catch (error) {
      setFailed(error);
    }
  }

  return (
    <Drawer
      help="customer-drawer"
      title={customer.name}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <button type="submit" form={formId} className="btn btn-primary btn-md" disabled={update.isPending}>
          {t('common.save')}
        </button>
      }
    >
      <OfficeWriterLine createdBy={customer.createdBy} officeView at={customer.updatedAt} />
      <CustomerForm profileId={profileId} formId={formId} initial={customerFormOf(customer)} onSubmit={onSubmit} error={failed} pending={update.isPending} existingName={customer.name} />
    </Drawer>
  );
}
