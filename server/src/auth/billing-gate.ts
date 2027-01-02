import type { Context } from 'hono';
import { routedGrantOf } from '../accountants/alert-routing.js';
import { officeClientGrant } from '../accountants/office.js';
import { entitlementsFor, standingOfPerson } from '../billing/coverage.js';
import type { Entitlement } from '../billing/entitlement.js';
import { PERSON_LEVEL_GATE, lapsedError, profileGateRefuses, readsOnly, standingOf, standingRefuses, type GateClass, type Standing } from '../billing/gate.js';
import { deskOfPerson } from '../client-records/service.js';
import { payrollGrantOf } from '../payroll/access.js';
import { withDetailsDeadline } from '../billing-details/deadline.js';
import type { ApiError } from '../errors.js';
import type { AccountantGrantRecord, LedgerStore } from '../repositories/ports.js';
import { isReviewers } from '../reviewers.js';
import type { AppEnv, SessionAuth, SessionIdentity } from './middleware.js';

/**
 * MUT-361 (ADR-181): where `authenticate()` applies the lapse gate (billing/gate.ts) to a session request, before any
 * route work: the facts are read here, the rules are gate.ts's. Only called while the gate is on (BILLING_GATE).
 */

export type GateStore = Pick<LedgerStore, 'memberships' | 'organizations' | 'integrations' | 'billing' | 'planLimits' | 'billingDetails' | 'accountantGrants' | 'clientRecords' | 'features'>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A profile-scoped request: the selected profile's own entitlement decides. MUT-559 (ADR-245): an accountant on a
 * LOCKED profile is gated as READ_ONLY, so they keep reading what they were given (they only ever read).
 */
export async function gateSelectedProfile(c: Context<AppEnv>, auth: SessionAuth, endpoint: string, store: GateStore): Promise<void> {
  const entitlement = await entitlementOf(store, auth.organization, c.get('now')());
  const standing = standingOf(entitlement.state);
  const effective = auth.access === 'accountant' && standing === 'locked' ? 'read-only' : standing;
  if (profileGateRefuses(effective, c.req.method, endpoint)) throw lapsedError(auth.organization.id, entitlement);
  if (effective !== 'open') c.set('lapseRefusal', lapsedError(auth.organization.id, entitlement));
}

/**
 * An organization-independent request, by its class in PERSON_LEVEL_GATE. A test fails on an endpoint missing there
 * (billing-gate-routes). Should one reach production anyway, its reads follow the person and its writes fail closed
 * (MUT-2869): which business it changes is unknown, so none it could change may be read-only.
 */
export async function gatePersonLevel(c: Context<AppEnv>, identity: SessionIdentity, endpoint: string, store: GateStore): Promise<void> {
  const method = readsOnly(c.req.method, endpoint) ? 'GET' : c.req.method;
  const request: GatedRequest = { c, userId: identity.user.id, endpoint, method, store, now: c.get('now')() };
  const rule = PERSON_LEVEL_GATE[endpoint] ?? (method === 'GET' ? 'person' : null);
  if (rule === null) return gateUnclassifiedWrite(request);
  for (const one of typeof rule === 'string' ? [rule] : rule) await GATES[one](request);
}

interface GatedRequest {
  c: Context<AppEnv>;
  userId: string;
  endpoint: string;
  /** GET for a read, whatever its verb. */
  method: string;
  store: GateStore;
  now: Date;
}

const GATES: Record<GateClass, (r: GatedRequest) => Promise<void>> = {
  open: async () => {},
  // The route asks, once it knows the business (gateBusinessWrite).
  route: async () => {},
  person: gatePerson,
  pathProfile: async (r) => {
    const id = pathProfileId(r);
    if (id && (await r.store.memberships.find(r.userId, id))) await gateBusiness(r, id);
  },
  client: gateClient,
  office: gateOffice,
  desk: gateDesk,
};

async function gatePerson({ c, userId, method, store, now }: GatedRequest): Promise<void> {
  const { standing, entitlements } = await personStandingOf(store, userId, now);
  c.set('personEntitlements', entitlements);
  if (standingRefuses(standing, method)) throw lapsedError(null, representativeOf(standing, entitlements));
}

/** The person's best standing; whoever is in the store reviewers' business is open, for a session and an agent alike. */
async function personStandingOf(store: GateStore, userId: string, now: Date): Promise<{ standing: Standing; entitlements: Map<string, Entitlement> }> {
  const found = await standingOfPerson(store, userId, now);
  const entitlements = new Map([...found.entitlements].map(([id, e]) => [id, neverRefused(id, e)]));
  return { standing: [...entitlements.keys()].some((id) => isReviewers(id)) ? 'open' : found.standing, entitlements };
}

/** MUT-2868: the store reviewers' business is never refused, whatever it once owed. */
const neverRefused = (organizationId: string, entitlement: Entitlement): Entitlement =>
  isReviewers(organizationId) && standingOf(entitlement.state) !== 'open' ? { ...entitlement, state: 'ACTIVE' } : entitlement;

/** Null when the path names no profile, or not by an id: the route's own validation answers. */
function pathProfileId({ c, endpoint }: GatedRequest): string | null {
  const profileId = pathParam(endpoint, c.req.path, 'profileId');
  return profileId && UUID_RE.test(profileId) ? profileId : null;
}

/** Only for somebody who reaches the business: for anyone else the route's own 404 answers. A failing read is never "not a member" (fail closed). */
async function gateBusiness({ method, store, now }: GatedRequest, organizationId: string, asAccountant = false): Promise<void> {
  const organization = await store.organizations.getById(organizationId);
  if (!organization) return;
  const entitlement = await entitlementOf(store, organization, now);
  const standing = standingOf(entitlement.state);
  // As gateSelectedProfile: an accountant keeps reading a LOCKED client.
  if (standingRefuses(asAccountant && standing === 'locked' ? 'read-only' : standing, method)) throw lapsedError(organization.id, entitlement);
}

/** The client's business in the path, for its members and for whoever a client door admits (client-records, payroll). */
async function gateClient(r: GatedRequest): Promise<void> {
  const id = pathProfileId(r);
  if (!id) return;
  if (await r.store.memberships.find(r.userId, id)) return gateBusiness(r, id);
  if (await opensClient(r, id)) await gateBusiness(r, id, true);
}

async function opensClient({ c, userId, store }: GatedRequest, organizationId: string): Promise<boolean> {
  if (await store.accountantGrants.findActive(userId, organizationId)) return true;
  if (c.get('accountantOffice') !== true) return false;
  return (await officeClientGrant(store, userId, organizationId)) !== null || (await payrollGrantOf(store, userId, organizationId, true)) !== null;
}

/**
 * `clientDoor` admits by the office's desk while offices are on. A conversation (MUT-2869) admits who holds a grant of
 * their own, then whom the client's alerts reach: a manager, an office's other owner.
 */
async function askingGrant({ store, userId, endpoint }: GatedRequest, organizationId: string, officeOn: boolean): Promise<AccountantGrantRecord | null> {
  const desk = () => (officeOn ? officeClientGrant(store, userId, organizationId) : null);
  const own = async () => (await store.accountantGrants.findActive(userId, organizationId)) ?? (await routedGrantOf(store, userId, organizationId));
  return /\/(threads|inquiries)(\/|$)/.test(endpoint) ? ((await own()) ?? (await desk())) : ((await desk()) ?? (await own()));
}

/** The office that holds the client in the path, else the one the person works in. A desk with no office is the person's own. */
async function gateOffice(r: GatedRequest): Promise<void> {
  const { accountantGrants } = r.store;
  const officeOn = r.c.get('accountantOffice') === true;
  const id = pathProfileId(r);
  // The grant the route admits by, so the office judged is the one that asks.
  const grant = id ? await askingGrant(r, id, officeOn) : null;
  if (grant) return grant.officeOrganizationId ? gateBusiness(r, grant.officeOrganizationId) : gatePerson(r);
  const seat = officeOn ? ((await accountantGrants.officeMembershipOf(r.userId))?.officeId ?? null) : null;
  const office = seat ?? (await accountantGrants.officeOf(r.userId));
  return office ? gateBusiness(r, office) : gatePerson(r);
}

/** What the accountant keeps of their own: in the office they own before one they only work in (deskOfPerson). */
async function gateDesk(r: GatedRequest): Promise<void> {
  const { officeId } = await deskOfPerson(r.store, r.userId, r.c.get('accountantOffice') === true);
  return officeId ? gateBusiness(r, officeId) : gatePerson(r);
}

async function gateUnclassifiedWrite(r: GatedRequest): Promise<void> {
  await gateClient(r);
  const { entitlements } = await standingOfPerson(r.store, r.userId, r.now);
  for (const [organizationId, entitlement] of await withDetailsDeadline(r.store, entitlements, r.now)) {
    if (!isReviewers(organizationId) && standingOf(entitlement.state) !== 'open') throw lapsedError(organizationId, entitlement);
  }
}

/**
 * MUT-2869: a write whose business the door can't name (PERSON_LEVEL_GATE 'route'). Called by the route after its own
 * access check and before it writes, so the refusal tells nobody about a business that isn't theirs.
 */
export async function gateBusinessWrite(c: Context<AppEnv>, store: GateStore, organizationId: string): Promise<void> {
  if (c.get('billingGate') !== true) return;
  const organization = await store.organizations.getById(organizationId);
  if (organization) await agentWriteGate(store, organization, c.get('now')(), true);
}

/**
 * MUT-2869 (Basel, 2027-01-02): the business writes to its accountant, or its accountant asks about one of its records.
 * Open while the business is read-only; refused only when it is locked. Called as `gateBusinessWrite` is.
 */
export async function gateAnswer(c: Context<AppEnv>, store: GateStore, organizationId: string): Promise<void> {
  const organization = await store.organizations.getById(organizationId);
  const refusal = organization && (await agentReadRefusal(store, organization, c.get('now')(), c.get('billingGate') === true));
  if (refusal) throw refusal;
}

/** Which of these businesses take no writes now, in one read; none while the gate is off. */
export async function readOnlyAmong(store: Pick<GateStore, 'organizations' | 'integrations' | 'billing' | 'planLimits' | 'billingDetails'>, organizationIds: readonly string[], when: { now: Date; enforced: boolean }): Promise<ReadonlySet<string>> {
  if (!when.enforced || organizationIds.length === 0) return new Set();
  const { now } = when;
  const organizations = await store.organizations.getByIds([...organizationIds]);
  const connected = new Set((await store.integrations.listByOrganizationsAndProvider(organizationIds, 'MALAFAT')).filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId));
  const profiles = organizations.map((organization) => ({ organization, malafatConnected: connected.has(organization.id) }));
  const entitlements = await withDetailsDeadline(store, await entitlementsFor(store, profiles, now), now);
  return new Set([...entitlements].filter(([id, e]) => !isReviewers(id) && standingOf(e.state) !== 'open').map(([id]) => id));
}

/** `readOnlyAmong`'s `when` for a request. */
export const gateNow = (c: Context<AppEnv>): { now: Date; enforced: boolean } => ({ now: c.get('now')(), enforced: c.get('billingGate') === true });

/**
 * MUT-434 (guardrail; called by MUT-436's write tools): an agent's write to one profile follows that profile's lapse
 * state exactly as a session's write would — refused with 402 SUBSCRIPTION_LAPSED when it is read-only or locked.
 * `enforced` is the server's BILLING_GATE (off in tests and wherever the gate is off).
 */
export async function agentWriteGate(store: GateStore, organization: SessionAuth['organization'], now: Date, enforced: boolean): Promise<void> {
  if (!enforced) return;
  const entitlement = await entitlementOf(store, organization, now);
  if (standingRefuses(standingOf(entitlement.state), 'POST')) throw lapsedError(organization.id, entitlement);
}

/**
 * MUT-435 (review D2): an agent's read of one profile follows that profile's lapse state as a session's read would —
 * refused (402 SUBSCRIPTION_LAPSED) on a LOCKED profile, where a person only gets the records export; READ_ONLY reads
 * pass. Returns the refusal instead of throwing so a search across profiles can skip a locked one, as /v1/entries does.
 */
export async function agentReadRefusal(store: GateStore, organization: SessionAuth['organization'], now: Date, enforced: boolean): Promise<ApiError | null> {
  if (!enforced) return null;
  const entitlement = await entitlementOf(store, organization, now);
  return standingRefuses(standingOf(entitlement.state), 'GET') ? lapsedError(organization.id, entitlement) : null;
}

/**
 * MUT-435 (re-review finding 2): the person-level twin of agentReadRefusal, for reads on no profile (the inbox). A
 * session's inbox follows the person's best standing (PERSON_LEVEL_GATE `person`); so does an agent's: refused only
 * when every profile the person has is LOCKED.
 */
export async function agentPersonReadRefusal(store: GateStore, userId: string, now: Date, enforced: boolean): Promise<ApiError | null> {
  if (!enforced) return null;
  const { standing, entitlements } = await personStandingOf(store, userId, now);
  return standingRefuses(standing, 'GET') ? lapsedError(null, representativeOf(standing, entitlements)) : null;
}

/**
 * MUT-436: an agent's write on no profile (the inbox) follows the person's standing exactly as a session's POST
 * /v1/inbox does (PERSON_LEVEL_GATE `person`): refused when the person's best standing is read-only or locked.
 */
export async function agentPersonWriteGate(store: GateStore, userId: string, now: Date, enforced: boolean): Promise<void> {
  if (!enforced) return;
  const { standing, entitlements } = await personStandingOf(store, userId, now);
  if (standingRefuses(standing, 'POST')) throw lapsedError(null, representativeOf(standing, entitlements));
}

/**
 * MUT-2667: the gate reads the Malafat connection itself, never `writerOfRecord`, which is null once MTB3A owns the
 * profile's money (MUT-1899) while Malafat still covers it, as GET /v1/me says.
 */
async function entitlementOf(store: GateStore, organization: SessionAuth['organization'], now: Date): Promise<Entitlement> {
  const malafat = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
  const entitlements = await entitlementsFor(store, [{ organization, malafatConnected: malafat?.status === 'CONNECTED' }], now);
  const entitlement = (await withDetailsDeadline(store, entitlements, now)).get(organization.id)!;
  return neverRefused(organization.id, entitlement);
}

/** MUT-2687: whether the profile opens nothing for its own people now; always false while the gate is not enforced. */
export async function profileLocked(store: GateStore, organization: SessionAuth['organization'], now: Date, enforced: boolean): Promise<boolean> {
  return enforced && standingOf((await entitlementOf(store, organization, now)).state) === 'locked';
}

/** For a person-level refusal: the entitlement behind the person's standing (the details name its source and date). */
function representativeOf(standing: Standing, entitlements: ReadonlyMap<string, Entitlement>): Entitlement {
  const match = [...entitlements.values()].find((e) => standingOf(e.state) === standing);
  return match ?? { state: 'LOCKED', source: 'NONE', tier: null, until: null };
}

/**
 * A path parameter read from the request path against its endpoint template (`PATCH /v1/profiles/:profileId`). The
 * gate runs in `/v1/*` middleware, where Hono's `c.req.param()` holds the middleware's own (empty) parameters.
 */
export function pathParam(endpoint: string, path: string, name: string): string | null {
  const template = endpoint.slice(endpoint.indexOf(' ') + 1).split('/');
  const actual = path.split('/');
  if (template.length !== actual.length) return null;
  const index = template.indexOf(`:${name}`);
  // c.req.path is already decoded by Hono: decoding again would throw on a literal '%'.
  return index >= 0 ? actual[index]! : null;
}
