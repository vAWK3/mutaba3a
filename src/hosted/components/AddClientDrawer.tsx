import { useId, useState } from 'react';
import { useT } from '../../lib/i18n/core';
import { AddClientView } from './AddClientView';
import { emptyCustomerForm } from './customerFormValues';
import { Drawer } from './Drawer';

/**
 * MUT-788, MUT-1582: "Add a client". Person or Business; a name is enough, the rest is saved with it. MUT-1967: the form
 * and its save are `AddClientView`, shared with the issue drawer's second view.
 */
export function AddClientDrawer({ profileId, onClose, onCreated }: { profileId: string; onClose: () => void; /** MUT-1777: the new customer's id, for the saved-row flash in a client's book. */ onCreated?: (customerId: string) => void }) {
  const t = useT();
  const formId = `${useId()}-form`;
  const [pending, setPending] = useState(false);

  return (
    <Drawer help="customer-drawer" title={t('hosted.getStarted.addClientTitle')} onClose={onClose} closeLabel={t('hosted.getStarted.close')}
      footer={
        <button type="submit" form={formId} className="btn btn-primary btn-md" disabled={pending}>
          {t('hosted.getStarted.add')}
        </button>
      }
    >
      <AddClientView
        profileId={profileId}
        formId={formId}
        initial={emptyCustomerForm()}
        tracking={{ where: 'add_client' }}
        onPendingChange={setPending}
        onSaved={(created) => {
          onCreated?.(created.id);
          onClose();
        }}
      />
    </Drawer>
  );
}
