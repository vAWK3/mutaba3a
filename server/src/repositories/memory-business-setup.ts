import type { BusinessSetupRepository, IntegrationProvider } from './ports.js';

export interface MemoryBusinessSetupRows {
  leases: Map<string, { holder: string; until: Date }>;
  editors: Map<string, { organizationId: string; provider: IntegrationProvider; uid: string }>;
}

export const emptyBusinessSetupRows = (): MemoryBusinessSetupRows => ({ leases: new Map(), editors: new Map() });

/** MUT-2505: the setup's records in memory, one definition with Postgres'. */
export function memoryBusinessSetup(rows: MemoryBusinessSetupRows): BusinessSetupRepository {
  const key = (organizationId: string, provider: IntegrationProvider, uid: string) => JSON.stringify([organizationId, provider, uid]);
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
    listPeopleEditors: async (organizationId, provider) => [...rows.editors.values()].filter((e) => e.organizationId === organizationId && e.provider === provider).map((e) => e.uid).sort(),
    peopleEditorApps: async (organizationId, uid) => [...rows.editors.values()].filter((e) => e.organizationId === organizationId && e.uid === uid).map((e) => e.provider),
    addPeopleEditor: async ({ organizationId, provider, uid }) => {
      rows.editors.set(key(organizationId, provider, uid), { organizationId, provider, uid });
    },
    removePeopleEditor: async ({ organizationId, provider, uid }) => {
      rows.editors.delete(key(organizationId, provider, uid));
    },
  };
}
