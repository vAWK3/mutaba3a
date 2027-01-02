import type { AccountantClient, HostedProfile } from '../../api/client';

/**
 * MUT-1777 (ADR-512 d5): a client's book has no `HostedProfile` (the client's profile is not in the accountant's own
 * profile list), but the income and customer drawers read one: its id, which writes the gate offers, the income rules.
 * This builds that profile from the desk row, so the drawers work from an explicit `profileId` plus the client's own
 * data, as `ExpenseDrawer` does. Where the grant does not carry `canWrite` every access is `read`, so every gate closes.
 * The office writes with a bookkeeper's money role (never an owner's): no invoicing, no Sharing, no settings (design §16).
 */
export function clientBookProfile(client: Pick<AccountantClient, 'profileId' | 'name' | 'names' | 'profileType' | 'canWrite'>): HostedProfile {
  const writes = client.canWrite === true;
  const access = writes ? 'read-write' : 'read';
  const type = client.profileType === 'business' ? 'BUSINESS' : client.profileType === 'personal' ? 'PERSONAL' : null;
  return {
    id: client.profileId,
    name: client.name,
    names: client.names,
    source: 'hosted',
    defaultCurrency: 'ILS',
    currencies: [],
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem',
    writerOfRecord: null,
    access: { expenses: access, capture: access, payments: access, customers: access, attachments: access },
    income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false },
    isPersonalDefault: false,
    // The office writes this client's records through the client's own routes; the gates read this as "the person's own".
    owned: true,
    owners: null,
    ownerInvites: null,
    ownerLimit: 1,
    type,
    version: 1,
    firm: false,
    team: false,
    business: type === 'BUSINESS',
    managedInMalafat: false,
    moneyInMtb3a: false,
    matters: null,
    role: 'BOOKKEEPER',
    requireApproval: false,
    closedThroughMonth: null,
    firmRequestedAt: null,
    firmRequestedBy: null,
    createdAt: new Date(0).toISOString(),
    address: null,
    hasLogo: false,
    issuesInvoicesElsewhere: true,
    billTermDays: 30,
  };
}
