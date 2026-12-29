import { assertIsoDate, validationError } from '../../agreements/compose.js';
import { todayIn, type IsoDate } from '../../dates.js';
import { ApiError } from '../../errors.js';
import { parseIdNumber, type IdNumberType, type IdNumberVault } from '../../payroll/id-number.js';
import type { AuditEventInput, DirectoryEmployeeRecord, DirectoryPatch, LedgerStore, Organization } from '../../repositories/ports.js';
import { PEOPLE_EVENT_NAMES } from './events.js';
import { idNumberTaken } from './id-taken.js';
import { directoryStatusOf } from './status.js';
import { rulesOf } from '../../jurisdictions/index.js';

/**
 * MUT-1882 (ADR-543, Mthool ADR 0001): the people directory's one service. Platform code: it reads no money table and
 * imports nothing of payroll but the ID number's parser and vault, which seal the number under the same key and digest
 * context (so a number added here is found by payroll's matching, and the reverse). Audit rows carry ids and field
 * names only, never a name or an ID number (ADR-396 d5).
 */

/** Who acts: a partner app's key (its id is the audit actor), or the app itself through its service token (no per-key id). */
export interface PeopleActor {
  organization: Organization;
  actorType: 'API_KEY' | 'SYSTEM' | 'USER';
  actorId: string | null;
  /** `key`, or the partner app's provider code when it comes through its own door; in the audit row as a code. */
  via: string;
  /** MUT-2505: codes the setup page adds to the row (its section, the person's Identity uid). */
  context?: Record<string, string>;
}

export interface PeopleRequest {
  actor: PeopleActor;
  now: Date;
  requestId: string | null;
}

export interface PeopleServiceOptions {
  store: LedgerStore;
  vault: IdNumberVault;
}

export function directoryEmployeeView(employee: DirectoryEmployeeRecord, today: IsoDate) {
  return {
    id: employee.id,
    businessId: employee.organizationId,
    firstName: employee.firstName,
    lastName: employee.lastName,
    idNumberLast4: employee.idNumberLast4,
    startOn: employee.startOn,
    endOn: employee.endOn,
    status: directoryStatusOf(employee, today),
    linkedUserId: employee.linkedUserId,
    jurisdiction: employee.jurisdiction,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');
const TAKEN = 'This business already has an employee with this ID number';

interface Fields {
  firstName?: string | undefined;
  lastName?: string | undefined;
  idNumber?: string | null | undefined;
  idNumberType?: IdNumberType | undefined;
  startOn?: string | undefined;
  endOn?: string | null | undefined;
  linkedUserId?: string | null | undefined;
}

export class PeopleService {
  constructor(private readonly options: PeopleServiceOptions) {}

  private get store(): LedgerStore {
    return this.options.store;
  }

  private audit(req: PeopleRequest, action: string, entityId: string | null, metadata: Record<string, string | number | boolean | null> = {}): AuditEventInput {
    return { organizationId: req.actor.organization.id, actorType: req.actor.actorType, actorId: req.actor.actorId, action, entityType: 'employee', entityId, metadata: { ...metadata, ...req.actor.context, via: req.actor.via }, requestId: req.requestId };
  }

  private today(req: PeopleRequest): IsoDate {
    return todayIn(req.actor.organization.timezone, req.now);
  }

  /** Digits alone read as an Israeli ID, checked; where the country has no such number they are kept as typed, unchecked. */
  private async idTypeOf(req: PeopleRequest, type: IdNumberType | undefined): Promise<IdNumberType | undefined> {
    if (type) return type;
    return (await rulesOf(this.store, req.actor.organization.id)).taxIdentity.registrationNumbers ? undefined : 'PASSPORT';
  }

  private idColumns(raw: string | null | undefined, type: IdNumberType | undefined) {
    if (raw === undefined) return undefined;
    if (raw === null || raw.trim() === '') return this.options.vault.columns(null);
    const parsed = parseIdNumber(raw, type);
    if (!parsed.ok) throw validationError(parsed.reason, 'Not a valid ID or passport number', { field: 'idNumber' });
    return this.options.vault.columns(parsed.id);
  }

  /** A linked account must be a member of the business: a partner never points at an arbitrary person. */
  private async assertMember(req: PeopleRequest, userId: string | null | undefined): Promise<void> {
    if (!userId) return;
    if (!(await this.store.memberships.find(userId, req.actor.organization.id))) throw validationError('LINKED_USER_NOT_MEMBER', 'The linked account is not a member of this business', { field: 'linkedUserId' });
  }

  async list(req: PeopleRequest, page: { limit: number; cursor?: string | undefined }) {
    const rows = await this.store.directory.list(req.actor.organization.id, { limit: page.limit + 1, afterId: page.cursor ?? null });
    const items = rows.slice(0, page.limit);
    const today = this.today(req);
    return { items: items.map((e) => directoryEmployeeView(e, today)), nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async get(req: PeopleRequest, employeeId: string) {
    const employee = await this.store.directory.get(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    return directoryEmployeeView(employee, this.today(req));
  }

  async create(req: PeopleRequest, body: Fields & { firstName: string; lastName: string; startOn: string; jurisdiction?: string | undefined }) {
    const startOn = assertIsoDate(body.startOn, 'startOn');
    const endOn = body.endOn ? assertIsoDate(body.endOn, 'endOn') : null;
    if (endOn !== null && endOn < startOn) throw validationError('END_BEFORE_START', 'The end day is before the start day', { field: 'endOn' });
    await this.assertMember(req, body.linkedUserId);
    const rules = await rulesOf(this.store, req.actor.organization.id);
    const result = await this.store.directory.create({
      organizationId: req.actor.organization.id,
      firstName: body.firstName,
      lastName: body.lastName,
      ...(this.idColumns(body.idNumber ?? null, await this.idTypeOf(req, body.idNumberType)) ?? this.options.vault.columns(null)),
      startOn,
      endOn,
      jurisdiction: body.jurisdiction ?? rules.country,
      linkedUserId: body.linkedUserId ?? null,
      createdByUserId: null,
      at: req.now,
      audit: [this.audit(req, 'people.employee.created', null)],
    });
    if (result.kind === 'duplicate_id') throw idNumberTaken(TAKEN, result.existing, this.today(req));
    if (result.kind !== 'ok') throw notFound();
    return directoryEmployeeView(result.employee, this.today(req));
  }

  async update(req: PeopleRequest, employeeId: string, body: Fields) {
    const employee = await this.store.directory.get(req.actor.organization.id, employeeId);
    if (!employee) throw notFound();
    const patch: DirectoryPatch = {};
    if (body.firstName !== undefined) patch.firstName = body.firstName;
    if (body.lastName !== undefined) patch.lastName = body.lastName;
    if (body.startOn !== undefined) patch.startOn = assertIsoDate(body.startOn, 'startOn');
    if (body.endOn !== undefined) patch.endOn = body.endOn === null ? null : assertIsoDate(body.endOn, 'endOn');
    if (body.linkedUserId !== undefined) {
      await this.assertMember(req, body.linkedUserId);
      patch.linkedUserId = body.linkedUserId;
    }
    const id = this.idColumns(body.idNumber, await this.idTypeOf(req, body.idNumberType));
    if (id) Object.assign(patch, id);
    const startOn = patch.startOn ?? employee.startOn;
    const endOn = patch.endOn === undefined ? employee.endOn : patch.endOn;
    if (endOn !== null && endOn < startOn) throw validationError('END_BEFORE_START', 'The end day is before the start day', { field: 'endOn' });
    // Field names only, never a value; the ID number shows as its name.
    const changed = Object.keys(patch).filter((k) => !k.startsWith('idNumber')).concat(id ? ['idNumber'] : []).sort();
    const result = await this.store.directory.update({
      organizationId: req.actor.organization.id,
      employeeId,
      patch,
      at: req.now,
      audit: changed.length > 0 ? [this.audit(req, 'people.employee.updated', employeeId, { fields: changed.join(',') })] : [],
    });
    if (result.kind === 'duplicate_id') throw idNumberTaken(TAKEN, result.existing, this.today(req));
    if (result.kind === 'not_found') throw notFound();
    return directoryEmployeeView(result.employee, this.today(req));
  }

  async events(req: PeopleRequest, page: { after: number; limit: number }) {
    const rows = await this.store.directory.listEvents(req.actor.organization.id, { afterSeq: page.after, limit: page.limit });
    return {
      items: rows.map((e) => ({ seq: e.seq, type: PEOPLE_EVENT_NAMES[e.type], employeeId: e.employeeId, businessId: e.organizationId, occurredAt: e.occurredAt.toISOString() })),
      next: rows.length > 0 ? rows[rows.length - 1]!.seq : page.after,
    };
  }
}
