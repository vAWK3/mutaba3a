import type { TeamRole } from './team-client.js';

/**
 * BAR-46 / BAR-69 (ADR-711 d2): the one mapping from an MTB3A membership role to a Team role. Owner and co-owner are
 * ADMIN (a co-owner is an OWNER member, MUT-373); every other MTB3A role is MEMBER. The backfill, the reconciler and
 * the profile list all read it here.
 */
export const teamRoleOf = (mtb3aRole: string): TeamRole => (mtb3aRole === 'OWNER' ? 'ADMIN' : 'MEMBER');
