import { MALAFAT_OPTIONAL_SCOPES, MALAFAT_REQUIRED_SCOPES, MTHOOL_OPTIONAL_SCOPES, MTHOOL_REQUIRED_SCOPES, SONDOK_OPTIONAL_SCOPES, SONDOK_REQUIRED_SCOPES, type KeyScope, type PartnerScope } from '../auth/scopes.js';
import type { IntegrationProvider, PartnerEventType } from '../repositories/ports.js';

/**
 * MUT-1750 (ADR-518): the one table of connected apps. Adding an app is an entry here, a value of `IntegrationProvider`
 * (Prisma and ports.ts) and its scopes. Pure: no route or store imports.
 *
 * `HR` in ADR-514 and ADR-518 is Mthool, the provider value `MTHOOL` since ADR-547 d1.
 */
export const INTEGRATION_PROVIDERS = ['MALAFAT', 'MTHOOL', 'SONDOK', 'DOCS'] as const satisfies readonly IntegrationProvider[];

/**
 * What an app may do beyond binding, reading and ending its own connection:
 *   member_sync  its member list is the firm's (PUT /v1/integration/members); the firm is then managed by the app
 *   step_up      it registers the key its two-step assertions are signed with (PUT /v1/integration/step-up-key)
 *   brand_pack   the retired brand-pack push (410 since MUT-1883); any other app never had it
 *   devices      its devices may be paired to a profile (MUT-1176)
 */
export type PartnerCapability = 'member_sync' | 'step_up' | 'brand_pack' | 'devices';

/** How an app proves itself: an org API key, its backend's service token, a person's delegated OAuth token, a paired device. */
export const CREDENTIAL_KINDS = ['apiKey', 'service', 'delegated', 'device'] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export interface PartnerApp {
  /** The product's name, for a message to its developers. */
  label: string;
  capabilities: ReadonlySet<PartnerCapability>;
  /** The namespace of the add-on keys that are the app's own (MUT-1751). */
  catalogNamespace: 'legal' | 'hr' | 'pos' | 'docs';
  /** What GET /v1/integration reports as needed and as used when present. */
  scopes: { required: readonly KeyScope[]; optional: readonly KeyScope[] };
  /**
   * MUT-1752: the most each kind of credential may hold. A kind with none can't be issued a partner scope. A delegated
   * token also acts as its person (`read`, `write`, ADR-254); these are what it may be asked for on top.
   */
  grants: Readonly<Record<CredentialKind, readonly PartnerScope[]>>;
  /** Dark: nothing connects to the app while PARTNER_APPS is off. Malafat and Mthool were live before the switch. */
  behindFlag: boolean;
}

const MALAFAT_KEY: readonly PartnerScope[] = [...MALAFAT_REQUIRED_SCOPES, ...MALAFAT_OPTIONAL_SCOPES, 'entitlements:read', 'entitlements:grant', 'ledger:read', 'ledger:post'];
const MTHOOL_KEY: readonly PartnerScope[] = [...MTHOOL_REQUIRED_SCOPES, ...MTHOOL_OPTIONAL_SCOPES, 'entitlements:read', 'entitlements:grant', 'ledger:read', 'ledger:post'];
const SONDOK_KEY: readonly PartnerScope[] = [...SONDOK_REQUIRED_SCOPES, ...SONDOK_OPTIONAL_SCOPES, 'entitlements:read', 'entitlements:grant', 'ledger:read', 'ledger:post'];
/** The owner's own business details (ADR-557) and what the profile has switched on; the books are never a person's (G3). */
const PERSON: readonly PartnerScope[] = ['business:read', 'business:write', 'entitlements:read'];

export const PARTNER_APPS: Readonly<Record<IntegrationProvider, PartnerApp>> = {
  MALAFAT: {
    label: 'Malafat',
    capabilities: new Set<PartnerCapability>(['member_sync', 'step_up', 'brand_pack']),
    catalogNamespace: 'legal',
    scopes: { required: MALAFAT_REQUIRED_SCOPES, optional: MALAFAT_OPTIONAL_SCOPES },
    // MUT-2506: the service token alone also reads a connected business's Money setup, the bank account's last 4 only.
    grants: { apiKey: MALAFAT_KEY, service: [...MALAFAT_KEY, 'money:read'], delegated: PERSON, device: [] },
    behindFlag: false,
  },
  MTHOOL: {
    label: 'Mthool',
    // No `devices`: Mthool pairs its own check-in kiosks on its own server (MTHOOL-10).
    capabilities: new Set<PartnerCapability>(),
    catalogNamespace: 'hr',
    scopes: { required: MTHOOL_REQUIRED_SCOPES, optional: MTHOOL_OPTIONAL_SCOPES },
    // MUT-2431: only its service token files months of hours.
    grants: { apiKey: MTHOOL_KEY, service: [...MTHOOL_KEY, 'payroll:file', 'money:read'], delegated: PERSON, device: [] },
    behindFlag: false,
  },
  SONDOK: {
    label: 'Sondok',
    capabilities: new Set<PartnerCapability>(['devices']),
    catalogNamespace: 'pos',
    scopes: { required: SONDOK_REQUIRED_SCOPES, optional: SONDOK_OPTIONAL_SCOPES },
    grants: { apiKey: SONDOK_KEY, service: SONDOK_KEY, delegated: PERSON, device: ['issuing:device', 'entitlements:read', 'ledger:post'] },
    behindFlag: true,
  },
  // MUT-1843 (ADR-755): Makhzan only asks what a business has, by its service token. It binds nothing (the operator connects
  // a business), holds no key, device or person's token, and hears no events. More than that is MUT-2399.
  DOCS: {
    label: 'Makhzan',
    capabilities: new Set<PartnerCapability>(),
    catalogNamespace: 'docs',
    scopes: { required: [], optional: [] },
    grants: { apiKey: [], service: ['entitlements:read'], delegated: [], device: [] },
    behindFlag: true,
  },
};

/**
 * MUT-1843 (ADR-755): an app that may only read what a business has: its entitlements read is its one door. Every other
 * partner route refuses it, the operator connects and disconnects it, no person's or device's token is made for it, and
 * no event is kept for it (it reads none, so they would only pile up).
 */
export function readsEntitlementsOnly(provider: IntegrationProvider): boolean {
  const { service, apiKey, delegated, device } = PARTNER_APPS[provider].grants;
  return apiKey.length === 0 && delegated.length === 0 && device.length === 0 && service.length === 1 && service[0] === 'entitlements:read';
}

/** The apps told about changes (the partner outbox). */
export const EVENT_PROVIDERS: readonly IntegrationProvider[] = INTEGRATION_PROVIDERS.filter((p) => !readsEntitlementsOnly(p));

/** Whether the app may read the people directory: `people:read` in the set it needs. Its door and its notices both ask. */
export function readsPeopleDirectory(provider: IntegrationProvider): boolean {
  return PARTNER_APPS[provider].scopes.required.includes('people:read');
}

/** MUT-1822: who is told of an event. A directory change goes to the apps that may read the directory, a filed month's (MUT-2431) to those that may file one, and to nobody else. */
export function eventAudience(type: PartnerEventType): readonly IntegrationProvider[] {
  if (type.startsWith('payroll.')) return EVENT_PROVIDERS.filter((p) => partnerMayHold(p, 'service', 'payroll:file'));
  if (type === 'money_setup.changed') return EVENT_PROVIDERS.filter((p) => partnerMayHold(p, 'service', 'money:read'));
  return type.startsWith('employee.') ? EVENT_PROVIDERS.filter(readsPeopleDirectory) : EVENT_PROVIDERS;
}

export function hasCapability(provider: IntegrationProvider, capability: PartnerCapability): boolean {
  return PARTNER_APPS[provider].capabilities.has(capability);
}

/** Whether anything may connect to the app on this server (`partnerApps` = PARTNER_APPS). */
export function partnerAppOpen(provider: IntegrationProvider, partnerApps: boolean): boolean {
  return partnerApps || !PARTNER_APPS[provider].behindFlag;
}

/** The scopes each partner app's integration requires and uses when present (GET /v1/integration reports them). */
export function partnerScopeSet(provider: IntegrationProvider): PartnerApp['scopes'] {
  return PARTNER_APPS[provider].scopes;
}

/** Whether this kind of the app's credentials may ever hold `scope`. */
export function partnerMayHold(provider: IntegrationProvider, kind: CredentialKind, scope: PartnerScope): boolean {
  return PARTNER_APPS[provider].grants[kind].includes(scope);
}

export type AllowedScopes = { ok: true; scopes: PartnerScope[] } | { ok: false; notAllowed: string[] };

/**
 * MUT-1752 (ADR-518 d5): the one rule for every credential an app is issued: what it asked for, inside the app's set for
 * that kind, inside what the owner approved (`approved` left out = the operator or the owner approved the request as it
 * stands). A scope outside the app's set refuses the whole request; it is never dropped in silence.
 */
export function allowedScopes(input: { provider: IntegrationProvider; kind: CredentialKind; requested: readonly string[]; approved?: readonly string[] }): AllowedScopes {
  const set: readonly string[] = PARTNER_APPS[input.provider].grants[input.kind];
  const requested = [...new Set(input.requested)];
  const notAllowed = requested.filter((s) => !set.includes(s));
  if (notAllowed.length > 0) return { ok: false, notAllowed };
  return { ok: true, scopes: requested.filter((s) => input.approved === undefined || input.approved.includes(s)) as PartnerScope[] };
}

/** The table as the contract publishes it (`x-partner-scopes`): app → kind of credential → scopes. */
export function partnerScopeTable(): Record<string, Record<CredentialKind, PartnerScope[]>> {
  return Object.fromEntries(INTEGRATION_PROVIDERS.map((p) => [p, Object.fromEntries(CREDENTIAL_KINDS.map((k) => [k, [...PARTNER_APPS[p].grants[k]]])) as Record<CredentialKind, PartnerScope[]>]));
}
