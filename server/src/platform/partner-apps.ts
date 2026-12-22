import { MALAFAT_OPTIONAL_SCOPES, MALAFAT_REQUIRED_SCOPES, MTHOOL_OPTIONAL_SCOPES, MTHOOL_REQUIRED_SCOPES, SONDOK_OPTIONAL_SCOPES, SONDOK_REQUIRED_SCOPES, type KeyScope } from '../auth/scopes.js';
import type { IntegrationProvider } from '../repositories/ports.js';

/**
 * MUT-1750 (ADR-518): the one table of connected apps. Adding an app is an entry here, a value of `IntegrationProvider`
 * (Prisma and ports.ts) and its scopes. Pure: no route or store imports.
 *
 * `HR` in ADR-514 and ADR-518 is Mthool, the provider value `MTHOOL` since ADR-547 d1.
 */
export const INTEGRATION_PROVIDERS = ['MALAFAT', 'MTHOOL', 'SONDOK'] as const satisfies readonly IntegrationProvider[];

/**
 * What an app may do beyond binding, reading and ending its own connection:
 *   member_sync  its member list is the firm's (PUT /v1/integration/members); the firm is then managed by the app
 *   step_up      it registers the key its two-step assertions are signed with (PUT /v1/integration/step-up-key)
 *   brand_pack   the retired brand-pack push (410 since MUT-1883); any other app never had it
 *   devices      its devices may be paired to a profile (MUT-1176)
 */
export type PartnerCapability = 'member_sync' | 'step_up' | 'brand_pack' | 'devices';

export interface PartnerApp {
  /** The product's name, for a message to its developers. */
  label: string;
  capabilities: ReadonlySet<PartnerCapability>;
  /** The namespace of the add-on keys that are the app's own (MUT-1751). */
  catalogNamespace: 'legal' | 'hr' | 'pos';
  /** The scopes of its API key and service token: what GET /v1/integration reports. */
  scopes: { required: readonly KeyScope[]; optional: readonly KeyScope[] };
  /** Dark: nothing connects to the app while PARTNER_APPS is off. Malafat and Mthool were live before the switch. */
  behindFlag: boolean;
}

export const PARTNER_APPS: Readonly<Record<IntegrationProvider, PartnerApp>> = {
  MALAFAT: {
    label: 'Malafat',
    capabilities: new Set<PartnerCapability>(['member_sync', 'step_up', 'brand_pack']),
    catalogNamespace: 'legal',
    scopes: { required: MALAFAT_REQUIRED_SCOPES, optional: MALAFAT_OPTIONAL_SCOPES },
    behindFlag: false,
  },
  MTHOOL: {
    label: 'Mthool',
    capabilities: new Set<PartnerCapability>(['devices']),
    catalogNamespace: 'hr',
    scopes: { required: MTHOOL_REQUIRED_SCOPES, optional: MTHOOL_OPTIONAL_SCOPES },
    behindFlag: false,
  },
  SONDOK: {
    label: 'Sondok',
    capabilities: new Set<PartnerCapability>(['devices']),
    catalogNamespace: 'pos',
    scopes: { required: SONDOK_REQUIRED_SCOPES, optional: SONDOK_OPTIONAL_SCOPES },
    behindFlag: true,
  },
};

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

/** MUT-1970 (ADR-557): whether a partner app's scope set (required or optional) holds `scope`: what its service token and delegated tokens may do. */
export function partnerHoldsScope(provider: IntegrationProvider, scope: KeyScope): boolean {
  const set = partnerScopeSet(provider);
  return set.required.includes(scope) || set.optional.includes(scope);
}
