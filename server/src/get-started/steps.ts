/**
 * MUT-675 (plan D2): the Get started steps, derived from facts and never from clicks. This file is the rules and
 * nothing else: `facts.ts` reads the ports, the route serves the answer. A step appears only when its feature is on for
 * the account, and it is done only while its fact holds, so it un-completes when the fact reverses (the Tax
 * Authority's 90 days end, the last accountant invite is stopped, Claude is disconnected).
 */

export const GET_STARTED_STEP_IDS = ['client', 'expense', 'categories', 'invoicing', 'tax_authority', 'scan', 'accountant', 'claude'] as const;
export type GetStartedStepId = (typeof GET_STARTED_STEP_IDS)[number];

export interface GetStartedStep {
  id: GetStartedStepId;
  done: boolean;
}

/** One owned profile that issues documents (a business profile, not Malafat's, with invoicing on for it). */
export interface IssuingProfileFacts {
  /** The business details and the numbering are in (`setupMissing` is empty). */
  canIssue: boolean;
  /** The profile's country has a Tax Authority to connect to (MUT-2754) and the payer's plan includes it (Solo and above, ADR-282). */
  taxPlanAllowed: boolean;
  /** The connection is good now, and the plan allows it. */
  taxConnected: boolean;
}

export interface GetStartedFacts {
  /** The person holds an active grant as an accountant: they see no steps. */
  accountantWithGrant: boolean;
  /** The per-person `agent_access` feature. */
  agentAccess: boolean;
  /** Whether they may invite an accountant (MUT-2892: every owner not turned off). */
  accountantAccess: boolean;
  /** The person owns or co-owns at least one profile (the personal one counts; a Malafat firm they are a partner of too). */
  ownsProfile: boolean;
  issuingProfiles: IssuingProfileFacts[];
  /** This server has the Tax Authority connection configured. */
  taxAuthorityConfigured: boolean;
  /** A scan has ever been counted for the person. */
  scanned: boolean;
  /** A pending (not expired) or active accountant invite exists on a profile the person owns. */
  accountantInvited: boolean;
  /** The person holds a live connection from their own AI agent. */
  claudeConnected: boolean;
  /** MUT-788: the person chose "For a business" at signup or owns a business profile (`User.businessAt`, MUT-787). */
  business: boolean;
  /** MUT-788: one of the person's own business profiles has a client. */
  hasClient: boolean;
  /** MUT-788: one of the person's own business profiles has an expense. */
  hasExpense: boolean;
  /**
   * MUT-2136 (ADR-648): a business profile the person owns has finished the categories review; null when the step
   * doesn't apply (CATEGORY_SETUP off, or no business profile of their own).
   */
  categoriesReviewed: boolean | null;
}

export function getStartedSteps(facts: GetStartedFacts): GetStartedStep[] {
  if (facts.accountantWithGrant) return [];
  const steps: GetStartedStep[] = [];
  // MUT-788: a business starts with its first client and its first expense, ahead of everything else.
  if (facts.business) steps.push({ id: 'client', done: facts.hasClient }, { id: 'expense', done: facts.hasExpense });
  // MUT-2136: a stored act (the review's Done), not a derived fact; a type change clears it, so the step comes back.
  if (facts.categoriesReviewed !== null) steps.push({ id: 'categories', done: facts.categoriesReviewed });
  const issuing = facts.issuingProfiles;
  if (issuing.length > 0) {
    steps.push({ id: 'invoicing', done: issuing.some((p) => p.canIssue) });
    if (facts.taxAuthorityConfigured && issuing.some((p) => p.taxPlanAllowed)) steps.push({ id: 'tax_authority', done: issuing.some((p) => p.taxConnected) });
  }
  steps.push({ id: 'scan', done: facts.scanned });
  if (facts.accountantAccess && facts.ownsProfile) steps.push({ id: 'accountant', done: facts.accountantInvited });
  if (facts.agentAccess) steps.push({ id: 'claude', done: facts.claudeConnected });
  return steps;
}
