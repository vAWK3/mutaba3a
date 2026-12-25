import { useMe, useMeOrNull } from './me';

/**
 * MUT-434: whether the signed-in person holds an operator-granted feature (MUT-433), from /v1/me. The server still
 * checks every call; this only hides what the person can't use. Only valid under the authenticated routes.
 */
export function useHasFeature(feature: 'document_actions' | 'document_send'): boolean {
  return useMe().user.features.includes(feature);
}

/**
 * MUT-1158: whether the person's own Claude switch is on (Settings › Connect Claude): the server's `agentAccess`, from the
 * grant or AGENT_ACCESS_FOR_ALL and not switched off. An API older than 1.416.0 sends none, and its `agent_access` feature says the same.
 */
export function useAgentAccess(): boolean {
  const me = useMe();
  return me.agentAccess?.on ?? me.user.features.includes('agent_access');
}

/** MUT-460: whether the signed-in person is an operator (MUT-459): /v1/me names it only for them. The server's gate decides. */
export function useIsOperator(): boolean {
  return useMe().user.operator === true;
}

/** MUT-1457 (ADR-475, MUT-1456): `projects_v2` in /v1/me's features, set with the server's PROJECTS_V2. Off = groups and matters as before. */
export const PROJECTS_FEATURE = 'projects_v2';
export function useProjectsV2(): boolean {
  // `OrNull`: shared fields (the Project picker, the Project filter) also mount in tests and drawers outside the authenticated routes
  return useMeOrNull()?.user.features.includes(PROJECTS_FEATURE) === true;
}

/** MUT-2472 (MUT-2470): `expense_events` in /v1/me's features: the expense-group routes are Events, beside Projects whatever `projects_v2` says. An older server names none, and the ✦ row stays Groups. */
export const EXPENSE_EVENTS_FEATURE = 'expense_events';
export function useExpenseEvents(): boolean {
  return useMeOrNull()?.user.features.includes(EXPENSE_EVENTS_FEATURE) === true;
}

/** MUT-2540 (epic MUT-2445): `portal_nav` in /v1/me's features, set with the server's PORTAL_NAV or a grant: the sidebar and its places. Off = the pill and the ✦ menu as before. */
export const PORTAL_NAV_FEATURE = 'portal_nav';
export function usePortalNav(): boolean {
  return useMeOrNull()?.user.features.includes(PORTAL_NAV_FEATURE) === true;
}

/** MUT-2456 (epic MUT-2445): `savings_goals` in /v1/me's features: goals, on You only. */
export const SAVINGS_GOALS_FEATURE = 'savings_goals';
