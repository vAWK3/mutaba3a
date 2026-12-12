import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { initialApprovalFor, initialApprovalOf, mayApprove, resubmitPatch } from '../approval.js';

/** MUT-307 (firm-books §5.1): the one starting-state rule, for every creation path. */
const firm = (requireApproval: boolean) => ({ ownerUserId: 'owner', personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null, ownerTeamAccess: true, requireApproval });

describe('initialApprovalFor (MUT-307 §5.1)', () => {
  it('a SUBMITTER waits only where the firm requires approval', () => {
    expect(initialApprovalFor('SUBMITTER', firm(true))).toBe('PENDING');
    expect(initialApprovalFor('SUBMITTER', firm(false))).toBe('APPROVED');
    expect(initialApprovalFor('OWNER', firm(true))).toBe('APPROVED');
    expect(initialApprovalFor('BOOKKEEPER', firm(true))).toBe('APPROVED');
    expect(initialApprovalFor(null, firm(true))).toBe('APPROVED');
  });

  it('is a per-profile setting (MUT-960): a SUBMITTER still waits on a record loaded without its owner’s team_access', () => {
    expect(initialApprovalFor('SUBMITTER', { ownerUserId: 'owner', personalOwnerUserId: null, memberSyncAt: null, requireApproval: true })).toBe('PENDING');
  });

  it('reads the membership only when the firm requires approval (receipt approve, inbox filing, MCP)', async () => {
    const store = new MemoryLedgerStore();
    let reads = 0;
    const counting = { memberships: { ...store.memberships, find: async (...args: Parameters<typeof store.memberships.find>) => { reads += 1; return store.memberships.find(...args); } } };
    expect(await initialApprovalOf(counting, { id: 'x', ...firm(false) }, 'u')).toBe('APPROVED');
    expect(reads).toBe(0);
    expect(await initialApprovalOf(counting, { id: 'x', ...firm(true) }, 'u')).toBe('APPROVED');
    expect(reads).toBe(1);
  });
});

describe('who decides, and resubmitting (MUT-307 §4.2, DR9)', () => {
  it('owners and bookkeepers approve; submitters and no role do not', () => {
    expect(mayApprove('OWNER')).toBe(true);
    expect(mayApprove('BOOKKEEPER')).toBe(true);
    expect(mayApprove('SUBMITTER')).toBe(false);
    expect(mayApprove(null)).toBe(false);
  });

  it('only the submitter’s own rejected row goes back to waiting', () => {
    const rejected = { approval: 'REJECTED' as const, createdByUserId: 'u1' };
    expect(resubmitPatch(rejected, 'SUBMITTER', 'u1')).toEqual({ approval: 'PENDING', decidedByUserId: null, decidedAt: null, rejectionReason: null });
    expect(resubmitPatch(rejected, 'BOOKKEEPER', 'u2')).toEqual({});
    expect(resubmitPatch({ approval: 'PENDING', createdByUserId: 'u1' }, 'SUBMITTER', 'u1')).toEqual({});
  });
});
