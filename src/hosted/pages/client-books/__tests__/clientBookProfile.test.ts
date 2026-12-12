import { describe, expect, it } from 'vitest';
import { canAddClient, incomeAffordancesFor, redateAffordancesFor } from '../../../data/incomeAffordances';
import { clientBookProfile } from '../clientBookProfile';

/** MUT-1777: the client's profile as the income and customer gates read it, built from the desk row (ADR-512 d5). */

const row = { profileId: '55555555-5555-4555-8555-555555555555', name: 'Studio', profileType: 'business' as const, canWrite: true };

describe('clientBookProfile', () => {
  it('carries the client’s id and name, and is read as the client’s own money by the income gates', () => {
    const profile = clientBookProfile(row);
    expect(profile.id).toBe(row.profileId);
    expect(profile.name).toBe('Studio');
    expect(incomeAffordancesFor(profile).kinds).toEqual(['received', 'owed']);
    expect(incomeAffordancesFor(profile).canSettle).toBe(true);
    expect(redateAffordancesFor(profile)).toEqual({ owed: true, payments: true });
    expect(canAddClient(profile)).toBe(true);
  });

  it('follows the client’s kind', () => {
    expect(clientBookProfile(row).type).toBe('BUSINESS');
    expect(clientBookProfile({ ...row, profileType: 'personal' }).type).toBe('PERSONAL');
    expect(clientBookProfile({ ...row, profileType: null }).type).toBeNull();
  });

  it('offers nothing to write where the grant does not carry canWrite', () => {
    const profile = clientBookProfile({ ...row, canWrite: false });
    expect(incomeAffordancesFor(profile).kinds).toEqual([]);
    expect(incomeAffordancesFor(profile).canSettle).toBe(false);
    expect(redateAffordancesFor(profile)).toEqual({ owed: false, payments: false });
    expect(clientBookProfile({ ...row, canWrite: undefined }).access.capture).toBe('read');
  });

  it('is never a Malafat firm and never a billing-gated profile', () => {
    const profile = clientBookProfile(row);
    expect(profile.writerOfRecord).toBeNull();
    expect(profile.managedInMalafat).toBe(false);
    expect(profile.billing ?? null).toBeNull();
  });
});
