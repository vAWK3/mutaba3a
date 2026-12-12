import { describe, expect, it } from 'vitest';
import { canConnectToMalafat } from '../personal-profile.js';

/** MUT-963 (ADR-512): Malafat binds to any Business profile, never to a person's Personal one. MUT-721's "firm only" is gone. */
describe('canConnectToMalafat', () => {
  it('an operator profile with no type (a firm) and a Business profile may bind', () => {
    expect(canConnectToMalafat({ profileType: null, personalOwnerUserId: null })).toBe(true);
    expect(canConnectToMalafat({ profileType: 'BUSINESS', personalOwnerUserId: null })).toBe(true);
  });

  it('a Personal profile never binds, built in or typed', () => {
    expect(canConnectToMalafat({ profileType: 'PERSONAL', personalOwnerUserId: null })).toBe(false);
    expect(canConnectToMalafat({ profileType: 'BUSINESS', personalOwnerUserId: 'u-1' })).toBe(false);
    expect(canConnectToMalafat({ profileType: null, personalOwnerUserId: 'u-1' })).toBe(false);
  });
});
