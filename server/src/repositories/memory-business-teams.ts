import type { BusinessTeamRecord, BusinessTeamRepository, TeamDetailsCarry } from './ports.js';

export type CarryRow = TeamDetailsCarry & { claimedUntil: Date | null };
export const newCarry = (): CarryRow => ({ savedAs: null, fields: [], identityVersion: null, refused: null, supplied: {}, claimedUntil: null });

/** BAR-46: the team records in memory. `rows` and `carries` are the store's own maps, so a deleted business's rows go with it. */
export function memoryBusinessTeams(rows: Map<string, BusinessTeamRecord>, carries: Map<string, CarryRow>): BusinessTeamRepository {
  return {
    get: async (organizationId) => {
      const row = rows.get(organizationId);
      return row ? { ...row, mirroredMemberIds: [...row.mirroredMemberIds] } : null;
    },
    listTeamSourced: async () => [...rows.values()].filter((r) => r.source === 'TEAM').map((r) => r.organizationId).sort(),
    record: async ({ organizationId, source, mirroredMemberIds, at }) => {
      rows.set(organizationId, { organizationId, source, mirroredMemberIds: [...mirroredMemberIds], updatedAt: at });
    },
    addMirrored: async ({ organizationId, memberIds, at }) => {
      const row = rows.get(organizationId);
      if (row?.source !== 'MIRROR') return false;
      rows.set(organizationId, { ...row, mirroredMemberIds: [...new Set([...row.mirroredMemberIds, ...memberIds])].sort(), updatedAt: at });
      return true;
    },
    pendingDetails: async (organizationIds) => organizationIds.filter((id) => carries.has(id)).sort(),
    claimDetails: async ({ organizationId, at, until }) => {
      const row = carries.get(organizationId);
      if (!row || (row.claimedUntil && row.claimedUntil > at)) return null;
      row.claimedUntil = until;
      return { savedAs: row.savedAs, fields: [...row.fields], identityVersion: row.identityVersion, refused: row.refused && { ...row.refused }, supplied: { ...row.supplied } };
    },
    noteDetails: async ({ organizationId, savedAs, fields, identityVersion, refused, supplied }) => {
      const row = carries.get(organizationId);
      if (row) Object.assign(row, { savedAs, fields: [...fields], identityVersion, refused: refused && { ...refused }, supplied: { ...supplied } });
    },
    releaseDetails: async (organizationId) => {
      const row = carries.get(organizationId);
      if (row) row.claimedUntil = null;
    },
    endDetails: async (organizationId) => void carries.delete(organizationId),
  };
}
