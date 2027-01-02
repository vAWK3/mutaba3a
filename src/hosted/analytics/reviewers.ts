// MUT-2860: the store reviewers' business, "Demo Bakery (DEMO)", and their sign-ins: PostHog hears nothing from them
// (server/src/reviewers.ts has the same id).
export const REVIEWERS_PROFILE_ID = 'b5d26111-7312-4e96-991b-24dae2886e6c';

export const isReviewersView = (email: string | null | undefined, profileId: string | null | undefined): boolean =>
  profileId === REVIEWERS_PROFILE_ID || /^demo-(owner|supervisor|employee|spare)@brmajiyat\.com$/i.test(email ?? '');
