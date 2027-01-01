import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * MUT-2860 (with MTHOOL-381): "Demo Bakery (DEMO)" is the app stores' reviewers' business. It is known by this id, never by
 * name. It is kept: closing its owner's account doesn't delete it, operator runs over all businesses pass it by, it is
 * left out of business lists and counts, nothing is sold to it, and PostHog hears nothing about it or its sign-ins.
 * The portal (src/hosted/analytics/reviewers.ts) and the phone app carry the same id.
 */
export const REVIEWERS_PROFILE_ID = 'b5d26111-7312-4e96-991b-24dae2886e6c';

export const isReviewers = (organizationId: string | null | undefined): boolean => organizationId?.toLowerCase() === REVIEWERS_PROFILE_ID;

/** The reviewers' own sign-ins. Only analytics reads this: nothing else is decided by an address. */
export const isReviewerEmail = (email: string | null | undefined): boolean => /^demo-(owner|supervisor|employee|spare)@brmajiyat\.com$/i.test(email ?? '');

export class ReviewersBusinessError extends Error {
  constructor() {
    super("this is the store reviewers' business (Demo Bakery): it is not deleted, re-linked or disconnected (MUT-2860)");
    this.name = 'ReviewersBusinessError';
  }
}

const call = new AsyncLocalStorage<{ silent: boolean }>();

/** One request's own answer to "is this the reviewers?", asked of nobody else's. */
export const runMeasured = <T>(run: () => T): T => call.run({ silent: false }, run);

/** From here to the end of this request, no analytics event leaves. */
export function silenceThisCall(): void {
  const current = call.getStore();
  if (current) current.silent = true;
}

export const isSilenced = (): boolean => call.getStore()?.silent === true;

/** Work done for one business inside a run over many: silent for the reviewers' one only. */
export const silentWhen = <T>(silent: boolean, run: () => T): T => (silent ? call.run({ silent: true }, run) : run());

export const silentFor = <T>(organizationId: string, run: () => T): T => silentWhen(isReviewers(organizationId), run);

/** The `fetch` every PostHog sender is given: while silenced, nothing is sent. */
export const measuredFetch: typeof fetch = (input, init) => (isSilenced() ? Promise.resolve(new Response(null, { status: 200 })) : fetch(input, init));
