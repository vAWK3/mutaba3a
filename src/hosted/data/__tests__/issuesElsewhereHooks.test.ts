import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { HostedProfile } from '../../api/client';
import { useIssueAfterSave, useIssueWithPayment } from '../issuedQueries';

/**
 * MUT-1296 (P3, P4): while the profile issues its invoices in another system, saving income offers no Issue and Record
 * payment / Settle client have no "issue its document" control; the setup isn't even asked. Off: as before.
 */
const state = vi.hoisted(() => ({ setupEnabled: [] as boolean[] }));
vi.mock('../../session/me', async (original) => ({ ...(await original<typeof import('../../session/me')>()), useMeOrNull: () => ({ user: { id: 'u1', features: ['invoicing'] } }) }));
vi.mock('../issuingQueries', async (original) => ({
  ...(await original<typeof import('../issuingQueries')>()),
  useIssuingSetup: (_id: string, enabled: boolean) => {
    state.setupEnabled.push(enabled);
    return { data: enabled ? { canIssue: true, missing: [] } : undefined };
  },
  useIssuer: (_id: string, enabled: boolean) => ({ data: enabled ? { offerAfterSave: true, dealerType: 'COMPANY', defaultDocumentsPreference: 'ON_PAYMENT' } : undefined }),
}));

const business = (issuesInvoicesElsewhere: boolean) => ({ id: 'p1', type: 'BUSINESS', owned: true, issuesInvoicesElsewhere }) as unknown as HostedProfile;

beforeEach(() => void (state.setupEnabled = []));

describe('MUT-1296: the after-save offer and the payment control', () => {
  it('P3: no Issue offer after saving while on, and the setup is not asked; off offers as before', () => {
    expect(renderHook(() => useIssueAfterSave(business(true))).result.current.offer).toBe(false);
    expect(state.setupEnabled).toEqual([false]);
    expect(renderHook(() => useIssueAfterSave(business(false))).result.current.offer).toBe(true);
  });

  it('P4: Record payment cannot issue while on; off it can', () => {
    expect(renderHook(() => useIssueWithPayment(business(true))).result.current.canIssue).toBe(false);
    expect(renderHook(() => useIssueWithPayment(business(false))).result.current.canIssue).toBe(true);
  });
});
