import { compareIsoDates, isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { ProjectRecord, UpdateProjectPatch } from '../repositories/ports.js';

/**
 * MUT-1456 (ADR-475): one Project holds income, payments and expenses, with or without a customer. Expense groups
 * became projects with no customer; these are the rules every route reads.
 */

/** Active projects with no customer a profile may hold (the expense groups' cap, carried over). Matters have none. */
export const MAX_NO_CUSTOMER_PROJECTS = 200;

/** Entries one call of POST/DELETE /v1/projects/{id}/entries may name, all kinds together. */
export const MAX_ENTRIES_PER_CALL = 500;

export const projectCapacity = { noCustomerCap: MAX_NO_CUSTOMER_PROJECTS } as const;

export interface ProjectDates {
  startOn: IsoDate | null;
  endOn: IsoDate | null;
}

/** Optional informational dates: real calendar dates, and the end not before the start (422 END_BEFORE_START). */
/** agreements/compose.ts's helpers, here so this module never imports it back (it imports this one). */
function validationError(reason: string, message: string, extra: Record<string, unknown> = {}): ApiError {
  return new ApiError('VALIDATION_FAILED', message, { reason, ...extra });
}

function assertIsoDate(value: string, field: string): IsoDate {
  if (!isIsoDate(value)) throw validationError('DATE_INVALID', `${field} must be a valid YYYY-MM-DD date`, { field });
  return value;
}

export function projectDates(startOn: string | null | undefined, endOn: string | null | undefined): ProjectDates {
  const start = startOn ? assertIsoDate(startOn, 'startOn') : null;
  const end = endOn ? assertIsoDate(endOn, 'endOn') : null;
  if (start && end && compareIsoDates(end, start) < 0) throw validationError('END_BEFORE_START', '`endOn` is before `startOn`', { field: 'endOn' });
  return { startOn: start, endOn: end };
}

/** The dates a PATCH sets, checked against the project's other date when only one changes. */
export function patchDates(existing: ProjectRecord, body: { startOn?: string | null | undefined; endOn?: string | null | undefined }): Pick<UpdateProjectPatch, 'startOn' | 'endOn'> {
  if (body.startOn === undefined && body.endOn === undefined) return {};
  const merged = projectDates(body.startOn !== undefined ? body.startOn : existing.startOn, body.endOn !== undefined ? body.endOn : existing.endOn);
  return {
    ...(body.startOn !== undefined ? { startOn: merged.startOn } : {}),
    ...(body.endOn !== undefined ? { endOn: merged.endOn } : {}),
  };
}

export function projectName(raw: string): string {
  const name = raw.trim();
  if (!name) throw validationError('NAME_REQUIRED', 'A project needs a name', { field: 'name' });
  return name;
}

export function nameTaken(): ApiError {
  return new ApiError('CONFLICT', 'An active project with this name already exists', { reason: 'PROJECT_NAME_TAKEN', field: 'name' });
}

export function capReached(): ApiError {
  return new ApiError('CONFLICT', `A profile holds at most ${MAX_NO_CUSTOMER_PROJECTS} active projects with no customer; archive one first`, { reason: 'PROJECT_CAP', max: MAX_NO_CUSTOMER_PROJECTS });
}

/** A project fees may hang off: a customer and a fee currency (MUT-1456). */
export type FeeProject = ProjectRecord & { customerId: string; currency: string };

/**
 * Agreements and fee proposals hang only off a project with a customer and a fee currency (422
 * PROJECT_NEEDS_CUSTOMER), so a fee always has someone to bill and one currency to bill in.
 */
export function assertFeeProject(project: ProjectRecord): asserts project is FeeProject {
  if (project.customerId === null || project.currency === null) {
    throw validationError('PROJECT_NEEDS_CUSTOMER', 'Fees need a project with a customer and a currency', { field: 'projectId', missing: project.customerId === null ? 'customerId' : 'currency' });
  }
}

/**
 * The currency a project's single-currency summary fields are in (ADR-218's wire, kept for Malafat and phone builds
 * before projects): its fee currency, else the profile's default currency.
 */
export function legacyCurrencyOf(project: Pick<ProjectRecord, 'currency'>, organization: { defaultCurrency: string }): string {
  return project.currency ?? organization.defaultCurrency;
}

/**
 * MUT-1456: PROJECTS_V2 off, the new project routes, and a person's PATCH and archive (the key's alone before), answer
 * 404 as if they did not exist (not 403: the route still declares the person, and route-security checks no handler
 * re-refuses a principal it declares).
 */
export function projectsOff(): ApiError {
  return new ApiError('NOT_FOUND', 'Not found', { reason: 'PROJECTS_V2_OFF' });
}

