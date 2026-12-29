import { describe, expect, it } from 'vitest';
import { decisionBody, defaultAccess, needsUnverifiedStep, offersAccessChoice } from '../consentRules';

/** MUT-2237: the extra step, the starting access and the decision body (wireframe B, decisions D3). */
const claude = { name: 'Claude', kind: 'DCR', partner: null, trust: 'VERIFIED', redirectHost: 'claude.ai' } as const;
const local = { name: 'Claude Code', kind: 'DCR', partner: null, trust: 'LOOPBACK', redirectHost: '127.0.0.1' } as const;
const stranger = { name: 'Expense Helper', kind: 'CIMD', partner: null, trust: 'UNVERIFIED', redirectHost: 'evil.example' } as const;
const malafat = { name: 'Malafat', kind: 'CONFIDENTIAL', partner: 'MALAFAT', trust: 'UNVERIFIED', redirectHost: 'malafat.example' } as const;

describe('consent rules (MUT-2237)', () => {
  it('only an unverified app MTB3A did not register gets the extra step', () => {
    expect([claude, local, stranger, malafat].map(needsUnverifiedStep)).toEqual([false, false, true, false]);
  });

  it('starts on Read and add except for an unverified app', () => {
    expect([claude, local, stranger, malafat].map(defaultAccess)).toEqual(['write', 'write', 'read', 'write']);
  });

  it('offers the choice only when the app asked to read and add', () => {
    expect(offersAccessChoice(['read', 'write'])).toBe(true);
    expect(offersAccessChoice(['read'])).toBe(false);
  });

  it('approve narrows the scopes and acknowledges only on the unverified path', () => {
    const scopes = ['read', 'write'] as const;
    expect(decisionBody({ decision: 'approve', client: claude, scopes, access: 'write' })).toEqual({ decision: 'approve', scopes: ['read', 'write'] });
    expect(decisionBody({ decision: 'approve', client: local, scopes, access: 'read' })).toEqual({ decision: 'approve', scopes: ['read'] });
    expect(decisionBody({ decision: 'approve', client: stranger, scopes, access: 'read' })).toEqual({ decision: 'approve', scopes: ['read'], acknowledgeUnverified: true });
    expect(decisionBody({ decision: 'approve', client: claude, scopes: ['read'], access: 'write' })).toEqual({ decision: 'approve', scopes: ['read'] });
  });

  it('deny carries the decision alone', () => {
    expect(decisionBody({ decision: 'deny', client: stranger, scopes: ['read', 'write'], access: 'read' })).toEqual({ decision: 'deny' });
  });
});
