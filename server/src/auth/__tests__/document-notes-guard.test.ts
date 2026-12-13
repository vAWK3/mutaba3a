import { describe, expect, it } from 'vitest';
import { ACCOUNTANT_NOTE_WRITES, accountantStoreGuard, agentStoreGuard, periodDownloadStoreGuard, principalStoreGuard, shareLinkStoreGuard } from '../store-guard.js';

/** MUT-1599 AC5: who may call the notes port below the routes. */
const WRITES = ['add', 'edit', 'remove', 'restore'];
const office = { profileWriter: null, clientId: 'c', officeId: 'o', userId: 'u', grantId: 'g' } as const;

describe('the notes port under each guard (MUT-1599)', () => {
  it('a member’s session reads and writes; an API key reads nothing it may not and writes no note', () => {
    for (const m of WRITES) expect(() => principalStoreGuard('session', null).assertCanCall('documentNotes', m)).not.toThrow();
    for (const m of WRITES) expect(() => principalStoreGuard('apiKey', null).assertCanCall('documentNotes', m)).toThrow();
  });

  it('an accountant, with a read or a write grant, writes notes and still nothing else of issuing', () => {
    expect([...ACCOUNTANT_NOTE_WRITES].sort()).toEqual(WRITES.map((m) => `documentNotes.${m}`).sort());
    for (const guard of [accountantStoreGuard(), accountantStoreGuard(office)]) {
      expect(() => guard.assertCanCall('documentNotes', 'list')).not.toThrow();
      for (const m of WRITES) expect(() => guard.assertCanCall('documentNotes', m)).not.toThrow();
      expect(() => guard.assertCanCall('issuing', 'issue')).toThrow();
    }
    // A read grant opens no `control` method with them: each notes write appends its own audit row.
    expect(() => accountantStoreGuard().assertCanCall('audit', 'append')).toThrow();
  });

  it('a share link, a period download and an agent never write one', () => {
    for (const guard of [shareLinkStoreGuard(), periodDownloadStoreGuard('member'), periodDownloadStoreGuard('accountant'), agentStoreGuard()]) {
      for (const m of WRITES) expect(() => guard.assertCanCall('documentNotes', m)).toThrow();
    }
  });
});
