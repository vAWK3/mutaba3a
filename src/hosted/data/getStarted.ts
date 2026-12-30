import type { HostedProfile, Me, Schemas } from '../api/client';
import { sharingOpen } from '../pages/sharing/sharingRules';
import { invoicingWorthAsking } from './issuingQueries';
import { offers } from './jurisdiction';

/**
 * MUT-676 (ADR-345): the Get started card's rules, pure. The server (MUT-675, ADR-344) says which steps apply and which
 * are done; this says how many, whether the card shows, and where a row goes. Done is never decided here.
 */

export type GetStartedStepView = Schemas['GetStartedStep'];
export type GetStartedStepId = GetStartedStepView['id'];

/**
 * The guide each step teaches, by file name (`src/content/guides/<id>.json`). A step with no entry has no portal guide:
 * Scan's is phone-only (`scan-a-receipt`, MUT-681) and Add a client has none. A row opens the guide only when the file
 * exists (`hasGuide`), so adding a guide file and one line here is all a later story needs.
 */
export const GET_STARTED_GUIDES: Partial<Record<GetStartedStepId, string>> = {
  invoicing: 'issue-first-invoice',
  tax_authority: 'tax-authority',
  accountant: 'accountant-access',
  expense: 'record-income-and-expenses',
  claude: 'connect-claude',
};

export function progressOf(steps: readonly GetStartedStepView[]): { done: number; total: number } {
  return { done: steps.filter((step) => step.done).length, total: steps.length };
}

/**
 * The card on Home: while there are steps that apply, not yet
 * dismissed, and not every one done ("stays until finished or dismissed"). The hub does not use this: it lists all.
 */
export function cardVisible({ steps, dismissed }: { steps: readonly GetStartedStepView[] | undefined; dismissed: boolean | undefined }): boolean {
  if (!steps || dismissed !== false || steps.length === 0) return false;
  const { done, total } = progressOf(steps);
  return done < total;
}

/** Where a row goes: a guide over the page, a page, or a drawer over the page. */
export type GetStartedTarget = { kind: 'guide'; id: string } | { kind: 'route'; to: string; search?: Record<string, true | string> } | { kind: 'overlay'; key: 'connectClaude' };

export interface TargetContext {
  me: Me;
  /** The open profile, or null on the profile-less You page. */
  profile: HostedProfile | null;
  /** Whether a guide file exists (`isGuideId`); injected so the rule is a unit test. */
  hasGuide: (id: string) => boolean;
}

/** The open profile when it qualifies, else the first profile the person has that does (the state is the person's, not a profile's). */
function profileFor(context: TargetContext, qualifies: (profile: HostedProfile) => boolean): HostedProfile | null {
  if (context.profile && qualifies(context.profile)) return context.profile;
  return context.me.profiles.find(qualifies) ?? null;
}

const routeIn = (profile: HostedProfile | null, path: string, search?: Record<string, true | string>): GetStartedTarget | null =>
  profile ? { kind: 'route', to: `/p/${profile.id}${path}`, ...(search ? { search } : {}) } : null;

/** MUT-788: the business steps open on a business profile the person owns (the drawer over its page). */
const ownBusiness = (profile: HostedProfile) => profile.type === 'BUSINESS' && profile.owned;

/** The guide when its file exists, else the feature; null when nothing can open (no profile qualifies), so the row is inert. */
export function targetOf(step: GetStartedStepView, context: TargetContext): GetStartedTarget | null {
  const guide = GET_STARTED_GUIDES[step.id];
  if (guide && context.hasGuide(guide)) return { kind: 'guide', id: guide };
  switch (step.id) {
    case 'client':
      return routeIn(profileFor(context, ownBusiness), '/clients', { newClient: true });
    case 'expense':
      return routeIn(profileFor(context, ownBusiness), '/expenses', { newExpense: true });
    case 'invoicing':
      return routeIn(profileFor(context, (profile) => invoicingWorthAsking(profile, context.me)), '/you/invoicing');
    case 'tax_authority':
      return routeIn(profileFor(context, (profile) => offers(profile, 'CLEARANCE') && invoicingWorthAsking(profile, context.me)), '/you/invoicing');
    case 'scan':
      return routeIn(profileFor(context, () => true), '/expenses/receipts');
    case 'accountant':
      return routeIn(profileFor(context, (profile) => sharingOpen(context.me, profile)), '/you/sharing');
    case 'claude':
      return { kind: 'overlay', key: 'connectClaude' };
    // MUT-2136: sent only while CATEGORY_SETUP is on; the review opens in a drawer over the profile's Expenses (MUT-2139).
    case 'categories':
      return routeIn(profileFor(context, ownBusiness), '/expenses', { categories: 'review' });
  }
}
