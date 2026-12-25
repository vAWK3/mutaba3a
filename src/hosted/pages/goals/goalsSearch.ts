/** The Goals page's address: the goal that is open, the main one when none is. */
export interface GoalsSearch {
  goal?: string;
}
export const parseGoals = (raw: Record<string, unknown>): GoalsSearch => (typeof raw.goal === 'string' && raw.goal !== '' ? { goal: raw.goal } : {});
