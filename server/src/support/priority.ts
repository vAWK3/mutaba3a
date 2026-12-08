import type { SupportPriorityLevel } from './clock.js';

/**
 * MUT-1240 (epic MUT-1238, plan D6): what a person can ask about, and the priority each category opens at. An operator
 * can change the priority later (the reply-by is then recomputed). A security thread carries the incident procedure's
 * link, which the console shows: security hands off to that procedure rather than being handled as a support answer.
 */
export const SUPPORT_CATEGORIES = ['signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_PRIORITIES = ['P1', 'P2', 'P3'] as const satisfies readonly SupportPriorityLevel[];

const PRIORITY_OF: Readonly<Record<SupportCategory, SupportPriorityLevel>> = {
  signin: 'P1',
  money: 'P1',
  tax_authority: 'P1',
  security: 'P1',
  how_to: 'P2',
  billing: 'P2',
  other: 'P2',
  idea: 'P3',
};

/** The incident procedure (MUT-1154), in the repo; the console links it on every security thread. */
export const INCIDENT_PROCEDURE_LINK = 'docs/operations/incident-procedure.md';

export function priorityOf(category: SupportCategory): SupportPriorityLevel {
  return PRIORITY_OF[category];
}

export function incidentLinkOf(category: SupportCategory): string | null {
  return category === 'security' ? INCIDENT_PROCEDURE_LINK : null;
}
