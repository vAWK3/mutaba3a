import type { PeopleEventType } from '../../repositories/ports.js';

/**
 * MUT-1882 (Mthool ADR 0001 d5): the names apps see for the directory's events, and which one a change makes.
 * Ids and a type only: a name or an ID number never goes in an event (ADR-393, ADR-396).
 * The same names go to connected apps' webhooks (MUT-1822, `recordPeopleEvent`).
 */
export const PEOPLE_EVENT_NAMES = { EMPLOYEE_CREATED: 'employee.created', EMPLOYEE_UPDATED: 'employee.updated', EMPLOYEE_ENDED: 'employee.ended' } as const satisfies Record<PeopleEventType, string>;
export type PeopleEventName = (typeof PEOPLE_EVENT_NAMES)[PeopleEventType];

/** An end day set for the first time ends the employment; any other directory change updates it; no change, no event. */
export function peopleEventOfChange(before: { endOn: string | null }, changed: Record<string, unknown>): PeopleEventType | null {
  if (typeof changed.endOn === 'string' && before.endOn === null) return 'EMPLOYEE_ENDED';
  return Object.keys(changed).length > 0 ? 'EMPLOYEE_UPDATED' : null;
}
