/**
 * API key scope vocabulary (plan §10.1 "least-privilege scopes", §13.2).
 *
 * Closed and published: the list is emitted into openapi.yaml, so adding a
 * scope is a contract change. Scopes are non-hierarchical on purpose —
 * `payments:write` does not imply `payments:read` — so a key's permissions
 * read literally on the Malafat connection screen.
 *
 * Only `integration:*` is enforced by a route in Milestone 1; the rest exist
 * so a key issued today does not need re-issuing when M2–M6 land.
 */
export const SCOPES = [
  'integration:read',
  'integration:write',
  'customers:read',
  'customers:write',
  'projects:read',
  'projects:write',
  'agreements:read',
  'agreements:write',
  'payments:read',
  'payments:write',
  'attachments:read',
  'attachments:write',
  'summaries:read',
  'audit:read',
  // MUT-717 (ADR-367): Malafat reads a connected firm's expenses and receipts, never writes them.
  'expenses:read',
  // MUT-1883 (ADR-542): `firm:write` (MUT-1740's brand-pack push) is retired: the push answers 410 and keys lost it.
  // MUT-1881/1882 (ADR-543): the people directory, who works where. Held by Mthool's key (and any app granted the directory).
  'people:read',
  'people:write',
  // MUT-1970 (ADR-557): one business identity across the suite. A partner app reads a connected profile's Business
  // details and writes them only through MTB3A (the write also needs the owner's delegated token).
  'business:read',
  'business:write',
  // MUT-1752 (ADR-518): the suite's own scopes. Which app may hold which, and in which credential, is one table:
  // `grants` in platform/partner-apps.ts. A scope may stand here before a route enforces it.
  // What a profile has switched on (MUT-1751), and switching on what the app itself sells (MUT-1782).
  'entitlements:read',
  'entitlements:grant',
  // The books: read (MUT-2406; a session holds it by its role, never by default) and post business events (MUT-1290).
  'ledger:read',
  'ledger:post',
] as const;

/** A scope an API key may hold: the published vocabulary above. */
export type KeyScope = (typeof SCOPES)[number];

/**
 * Scopes only a user session holds (MUT-42 D4): the expenses and capture
 * (MUT-61) rows of the writability matrix, which Malafat's key has no column
 * in. Never issuable to a key, never in SCOPES, so the vocabulary Malafat sees
 * is unchanged.
 */
export const SESSION_ONLY_SCOPES = ['expenses:write', 'capture:write', 'conversions:read', 'conversions:write', 'issuing:read', 'issuing:write', 'bills:read', 'bills:write', 'ledger:write', 'budgets:read', 'budgets:write'] as const;
export type SessionOnlyScope = (typeof SESSION_ONLY_SCOPES)[number];

/**
 * MUT-1752: scopes only a paired device holds (MUT-1176). Not in SCOPES, so no key is ever issued one.
 */
export const DEVICE_ONLY_SCOPES = ['issuing:device'] as const;
export type DeviceOnlyScope = (typeof DEVICE_ONLY_SCOPES)[number];
/**
 * MUT-2431 (ADR-780): scopes only an app's own service token holds. Not in SCOPES, so no key is ever issued one: an owner
 * could be handed a key, file a guess at an employee's month, and learn from the answer whether it was right.
 */
export const SERVICE_ONLY_SCOPES = ['payroll:file'] as const;
export type ServiceOnlyScope = (typeof SERVICE_ONLY_SCOPES)[number];
/**
 * MUT-2505 / MUT-2506: the business setup's own permissions (platform/setup). Not in SCOPES, so no key is ever issued
 * one. A connected app holds only what `grants` gives its service token.
 */
export const SETUP_ONLY_SCOPES = ['money:read', 'money:write', 'money:bank_details', 'papers:read', 'people:id_number', 'business:owner_id'] as const;
export type SetupOnlyScope = (typeof SETUP_ONLY_SCOPES)[number];
/** Anything a partner app's credential may hold. */
export type PartnerScope = KeyScope | DeviceOnlyScope | ServiceOnlyScope | SetupOnlyScope;

/** Anything requireScope can demand. */
export type Scope = KeyScope | SessionOnlyScope;

/** The scopes Malafat's integration requires; reported by GET /v1/integration. */
export const MALAFAT_REQUIRED_SCOPES: readonly KeyScope[] = [
  'integration:read',
  'integration:write',
  'customers:read',
  'customers:write',
  'projects:read',
  'projects:write',
  'agreements:read',
  'agreements:write',
  'payments:read',
  'payments:write',
  'attachments:read',
  'attachments:write',
  'summaries:read',
  'audit:read',
];

/** MUT-717: scopes Malafat's integration uses when present, reported by GET /v1/integration but never required (a key issued before it keeps working). */
export const MALAFAT_OPTIONAL_SCOPES: readonly KeyScope[] = ['expenses:read', 'business:read', 'business:write'];

/** MUT-1881 (ADR-514 d2): Mthool's scope set; it reads and writes the people directory, and binds and disconnects its own tenant. */
export const MTHOOL_REQUIRED_SCOPES: readonly KeyScope[] = ['integration:read', 'integration:write', 'people:read', 'people:write'];
/** MUT-1970 (ADR-557): optional, so a key issued before it keeps reporting complete; the service token holds the whole set. */
export const MTHOOL_OPTIONAL_SCOPES: readonly KeyScope[] = ['business:read', 'business:write'];

/** MUT-1750 (ADR-518): Sondok (points of sale) binds its own tenant and reads and writes the business identity like every app (ADR-557 d1). */
export const SONDOK_REQUIRED_SCOPES: readonly KeyScope[] = ['integration:read', 'integration:write'];
export const SONDOK_OPTIONAL_SCOPES: readonly KeyScope[] = ['business:read', 'business:write'];

export function isKeyScope(value: string): value is KeyScope {
  return (SCOPES as readonly string[]).includes(value);
}

export function isScope(value: string): value is Scope {
  return isKeyScope(value) || (SESSION_ONLY_SCOPES as readonly string[]).includes(value);
}

export type ParseScopesResult = { ok: true; scopes: KeyScope[] } | { ok: false; invalid: string[] };

/** Key issuance. Unknown scopes (session-only ones included) fail the whole list; a silently narrowed grant is worse than a refused one. */
export function parseScopes(values: readonly string[]): ParseScopesResult {
  const invalid = values.filter((v) => !isKeyScope(v));
  if (invalid.length > 0) return { ok: false, invalid };
  const scopes: KeyScope[] = [];
  for (const v of values) {
    if (isKeyScope(v) && !scopes.includes(v)) scopes.push(v);
  }
  return { ok: true, scopes };
}

export function hasScope(granted: readonly string[], required: Scope): boolean {
  return granted.includes(required);
}

export function missingScopes<S extends Scope>(granted: readonly string[], required: readonly S[]): S[] {
  return required.filter((s) => !granted.includes(s));
}
