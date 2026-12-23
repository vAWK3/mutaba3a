import { daysBetween } from '../dates.js';
import { isGroupMember, windowEnd } from '../expenses/groups.js';
import type { ExpenseGroupOverrideRecord, ExpenseGroupRecord, ExpenseRecord, GroupProjectRecord, ProjectRecord } from '../repositories/ports.js';

/**
 * MUT-1456 (ADR-475): every live expense group becomes a project with no customer, and its members join it. The
 * rules of the Postgres step (prisma/sql/mut1456_groups_to_projects.sql), for local mode
 * (src/hosted/local/migrations `groupsBecomeProjects`):
 * - members are worked out as groups.ts always did (kept, left out, else the date window);
 * - an expense that already has a project keeps it (a matter beats a group);
 * - an expense in two groups joins the one with the shorter window; on a tie, the newer group;
 * - a name already taken by an active no-customer project gets " (2)", " (3)", …;
 * - a group already in the map is skipped, so running it twice changes nothing.
 * Pure: it never changes what it is given; the caller writes what it returns.
 */
export interface GroupsToProjectsInput {
  groups: Iterable<ExpenseGroupRecord>;
  marks: Iterable<ExpenseGroupOverrideRecord>;
  expenses: Iterable<ExpenseRecord>;
  projects: Iterable<ProjectRecord>;
  mapped: Iterable<GroupProjectRecord>;
}

export interface GroupsToProjectsResult {
  projects: ProjectRecord[];
  mapRows: GroupProjectRecord[];
  /** expense id → the project it joins */
  joins: Map<string, string>;
  renamed: number;
}

export function groupsToProjects(input: GroupsToProjectsInput, at: Date, newId: (group: ExpenseGroupRecord) => string): GroupsToProjectsResult {
  const done = new Set([...input.mapped].map((m) => m.groupId));
  const groups = [...input.groups]
    .filter((g) => g.deletedAt === null && !done.has(g.id))
    .sort((a, b) => a.organizationId.localeCompare(b.organizationId) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
  const taken = new Map<string, Set<string>>();
  for (const p of input.projects) {
    if (p.customerId !== null || p.archivedAt !== null) continue;
    namesOf(taken, p.organizationId).add(p.name.toLowerCase());
  }

  const projects: ProjectRecord[] = [];
  const mapRows: GroupProjectRecord[] = [];
  const projectOf = new Map<string, string>();
  let renamed = 0;
  for (const g of groups) {
    const names = namesOf(taken, g.organizationId);
    const base = g.name.trim();
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
    if (name !== base) renamed += 1;
    names.add(name.toLowerCase());
    const id = newId(g);
    projects.push({
      id,
      organizationId: g.organizationId,
      customerId: null,
      name,
      currency: null,
      vatTreatment: null,
      status: 'ACTIVE',
      archivedAt: null,
      startOn: g.startOn,
      endOn: g.endOn,
      notes: g.notes,
      version: 1,
      createdAt: g.createdAt,
      updatedAt: at,
    });
    mapRows.push({ groupId: g.id, projectId: id, organizationId: g.organizationId, migratedAt: at });
    projectOf.set(g.id, id);
  }

  const marks = new Map([...input.marks].map((m) => [`${m.groupId}:${m.expenseId}`, m.mode]));
  const joins = new Map<string, string>();
  for (const e of input.expenses) {
    if (e.projectId !== null) continue;
    const best = groups
      .filter((g) => g.organizationId === e.organizationId && isGroupMember(e, g, marks.get(`${g.id}:${e.id}`) ?? null))
      .sort((a, b) => windowDays(a) - windowDays(b) || b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))[0];
    if (best) joins.set(e.id, projectOf.get(best.id)!);
  }
  return { projects, mapRows, joins, renamed };
}

function windowDays(group: ExpenseGroupRecord): number {
  return daysBetween(group.startOn, windowEnd(group));
}

function namesOf(taken: Map<string, Set<string>>, organizationId: string): Set<string> {
  let names = taken.get(organizationId);
  if (!names) {
    names = new Set();
    taken.set(organizationId, names);
  }
  return names;
}
