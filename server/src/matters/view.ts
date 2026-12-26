import { todayFor } from '../agreements/compose.js';
import { firmRoleOf } from '../auth/firm-roles.js';
import { sessionAccessFor } from '../auth/writability.js';
import { moneyInMtb3a } from '../malafat/two-way.js';
import type { IntegrationRecord, LedgerStore, MembershipRole, Organization } from '../repositories/ports.js';

/**
 * MUT-2612 (ADR-793): where a profile has matters. They are Malafat's: a profile connected to it, or one that was and
 * still holds some (read-only then). Any other profile never hears of them.
 */
export interface MattersView {
  state: 'CONNECTED' | 'DISCONNECTED';
  /** The profile's calendar day of the disconnect; null while connected. */
  disconnectedOn: string | null;
  /** A new matter may be made here: MTB3A holds the money, so Malafat takes it from the feed. */
  canCreate: boolean;
}

export async function mattersViewOf(store: Pick<LedgerStore, 'projects'>, organization: Organization, malafat: Pick<IntegrationRecord, 'status' | 'disconnectedAt'> | null, now: Date): Promise<MattersView | null> {
  if (!malafat) return null;
  if (malafat.status === 'CONNECTED') return { state: 'CONNECTED', disconnectedOn: null, canCreate: moneyInMtb3a(organization) };
  if (!(await store.projects.hasMatters(organization.id))) return null;
  return { state: 'DISCONNECTED', disconnectedOn: todayFor(organization, malafat.disconnectedAt ?? now), canCreate: false };
}

/**
 * The same for each of a person's profiles (`/v1/me`), the integrations read once. A submitter never has matters, and
 * only a person who writes projects may make one.
 */
export async function mattersViews(
  store: Pick<LedgerStore, 'projects' | 'integrations'>,
  profiles: ReadonlyArray<{ organization: Organization; membershipRole: MembershipRole | null }>,
  now: Date,
): Promise<Map<string, MattersView | null>> {
  const rows = await store.integrations.listByOrganizationsAndProvider(profiles.map((p) => p.organization.id), 'MALAFAT');
  const byOrganization = new Map(rows.map((r) => [r.organizationId, r]));
  const views = await Promise.all(
    profiles.map(async ({ organization, membershipRole }) => {
      const role = firmRoleOf(organization, membershipRole);
      const view = role === 'SUBMITTER' ? null : await mattersViewOf(store, organization, byOrganization.get(organization.id) ?? null, now);
      // `canCreate` holds only where MTB3A owns the money, so no writer of record holds the profile.
      return [organization.id, view && { ...view, canCreate: view.canCreate && sessionAccessFor('projects', null, role, membershipRole) === 'read-write' }] as const;
    }),
  );
  return new Map(views);
}

/** Whether a person here may make a matter now. */
export async function connectedForMatters(store: Pick<LedgerStore, 'integrations'>, organization: Organization): Promise<boolean> {
  return moneyInMtb3a(organization) && (await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT'))?.status === 'CONNECTED';
}

/** Whether Malafat names this matter (its MALAFAT reference). */
export async function inMalafat(store: Pick<LedgerStore, 'externalReferences'>, organizationId: string, projectId: string): Promise<boolean> {
  return (await store.externalReferences.findByEntities(organizationId, 'PROJECT', [projectId])).some((r) => r.provider === 'MALAFAT');
}
