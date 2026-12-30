import type { BusinessTeamRecord, BusinessTeamRepository } from './ports.js';

/** BAR-46: the team records in memory. `rows` is the store's own map, so a deleted business's row goes with it. */
export function memoryBusinessTeams(rows: Map<string, BusinessTeamRecord>): BusinessTeamRepository {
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
  };
}
