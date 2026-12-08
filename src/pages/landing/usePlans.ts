import { useEffect, useState } from 'react';
import { hostedPortalUrl } from '../../lib/goHosted';
import { fetchPlans, type PublicPlan } from '../../lib/pricing/plans';

/**
 * MUT-365: the plans and prices the landing shows, from the portal's public `GET /v1/plans`. One question per page
 * load, like the doors (signupDoor.ts); null (no prices on the page) until it answers well, and on any failure.
 */
let asked: Promise<PublicPlan[] | null> | null = null;

export function plansOnce(portalUrl: string): Promise<PublicPlan[] | null> {
  asked ??= fetchPlans(portalUrl);
  return asked;
}

export function resetPlansForTests() {
  asked = null;
}

export function usePlans(): PublicPlan[] | null {
  const portalUrl = hostedPortalUrl();
  const [plans, setPlans] = useState<PublicPlan[] | null>(null);
  useEffect(() => {
    if (!portalUrl) return;
    let live = true;
    void plansOnce(portalUrl).then((answer) => {
      if (live && answer) setPlans(answer);
    });
    return () => {
      live = false;
    };
  }, [portalUrl]);
  return plans;
}
