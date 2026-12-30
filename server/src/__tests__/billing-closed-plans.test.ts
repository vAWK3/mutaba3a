import { describe, expect, it } from 'vitest';
import { accountantHarness, json, person, read } from './helpers/accountants.js';

/** MUT-2630: Business and Firm are closed, so nobody is moved to them (their Checkout: billing-plan-checkout.test.ts). */
describe('changing to a closed plan', () => {
  it.each(['/v1/billing/plan-change/preview', '/v1/billing/plan-change'])('%s refuses Business and Firm', async (path) => {
    const h = accountantHarness({ planCheckout: true, planSales: true, paymentsOpen: true });
    const p = await person(h);
    for (const plan of ['business', 'firm']) {
      const res = await h.app.request(path, json({ plan }, p.auth));
      expect(res.status).toBe(409);
      expect((await read(res)).error.details).toMatchObject({ reason: 'PLAN_CHECKOUT_OFF' });
    }
  });
});
