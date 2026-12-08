import { describe, expect, it } from 'vitest';
import { isStepUpExempt } from '../../auth/operator-gate.js';

/** MUT-1240 (plan D3, ADR-470): the step-up exemption is the support prefix and the step-up's own two routes, nothing else. */
describe('isStepUpExempt (MUT-1240 AC 8)', () => {
  it('exempts the support desk and the step-up itself', () => {
    for (const path of ['/v1/operator/support/threads/abc/messages', '/v1/operator/support/settings', '/v1/operator/step-up', '/v1/operator/step-up/options']) expect(isStepUpExempt(path)).toBe(true);
  });

  it('never a sibling, the bare prefix, or any other operator write', () => {
    for (const path of ['/v1/operator/support', '/v1/operator/supporters/x', '/v1/operator/accounts/u1/suspend', '/v1/operator/product-news/2026-12', '/v1/operator/step-up/other', '/v1/support/threads']) expect(isStepUpExempt(path)).toBe(false);
  });
});
