import type { BusinessSetupRepository, IntegrationProvider } from './ports.js';

export interface MemoryBusinessSetupRows {
  leases: Map<string, { holder: string; until: Date }>;
  editors: { organizationId: string; provider: IntegrationProvider; uid: string }[];
}

export const emptyBusinessSetupRows = (): MemoryBusinessSetupRows => ({ leases: new Map(), editors: [] });

/** MUT-2505: the setup's records in memory, one definition with Postgres'. */
export function memoryBusinessSetup(rows: MemoryBusinessSetupRows): BusinessSetupRepository {
  const at = (organizationId: string, provider: IntegrationProvider, uid: string) => rows.editors.findIndex((e) => e.organizationId === organizationId && e.provider === provider && e.uid === uid);
  return {
    takeWriteLease: async ({ organizationId, holder, at: now, until }) => {
      const held = rows.leases.get(organizationId);
      if (held && held.until > now) return false;
      rows.leases.set(organizationId, { holder, until });
      return true;
    },
    releaseWriteLease: async ({ organizationId, holder }) => {
      if (rows.leases.get(organizationId)?.holder === holder) rows.leases.delete(organizationId);
    },
    listPeopleEditors: async (organizationId, provider) => rows.editors.filter((e) => e.organizationId === organizationId && e.provider === provider).map((e) => e.uid).sort(),
    peopleEditorApps: async (organizationId, uid) => rows.editors.filter((e) => e.organizationId === organizationId && e.uid === uid).map((e) => e.provider),
    addPeopleEditor: async ({ organizationId, provider, uid }) => {
      if (at(organizationId, provider, uid) < 0) rows.editors.push({ organizationId, provider, uid });
    },
    removePeopleEditor: async ({ organizationId, provider, uid }) => {
      const found = at(organizationId, provider, uid);
      if (found >= 0) rows.editors.splice(found, 1);
    },
  };
}
