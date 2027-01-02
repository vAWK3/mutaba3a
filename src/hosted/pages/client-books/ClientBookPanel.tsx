import type { AccountantClientWithStats } from '../../api/client';
import { useAccountantCustomers } from '../../data/accountantCustomersQueries';
import { useManagerChoices } from '../../data/clientManagerQueries';
import { clientIdentityOn } from '../../data/taxIdentityRules';
import { useMe } from '../../session/me';
import { ClientContactDrawer } from './ClientContactDrawer';
import { ClientDrawer } from './ClientDrawer';
import type { BookPanelKey } from './clientBooksRules';
import { buildDeskRows } from './deskRules';
import { hasManagers, officeOf } from './managerRules';
import { VatPeriodDrawer } from './VatPeriodDrawer';
import type { ClientVat } from './vatPeriodRules';
import { useShownName } from '../../data/businessName';

export interface ClientBookPanelProps {
  panel: BookPanelKey;
  client: AccountantClientWithStats;
  clients: readonly AccountantClientWithStats[];
  vat: ClientVat | undefined;
  onClose: () => void;
}

/** MUT-2543: the desk's own drawers (details, contact, the VAT period) over the client's book, so nothing sends the accountant back to the list. */
export function ClientBookPanel({ panel, client, clients, vat, onClose }: ClientBookPanelProps) {
  const bizName = useShownName();
  const me = useMe();
  const customers = useAccountantCustomers().data?.items ?? [];
  const office = officeOf(me);
  const managed = office !== null && hasManagers(clients.map((item) => ({ client: item })));
  const { choices } = useManagerChoices(managed ? office.profileId : null);
  const [row] = buildDeskRows([client], customers.filter((customer) => customer.profile?.id === client.profileId), new Set());
  if (panel === 'period' || panel === 'ask') return vat ? <VatPeriodDrawer key={panel} profileId={client.profileId} name={bizName(client)} item={vat} startAsking={panel === 'ask'} onClose={onClose} /> : null;
  if (panel === 'contact') return <ClientContactDrawer row={row!} onClose={onClose} />;
  return clientIdentityOn(me) ? <ClientDrawer row={row!} onClose={onClose} manager={managed ? { choices, canEdit: office.role === 'OWNER' } : null} /> : null;
}
