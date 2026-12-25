import { kindKey, type GoalKind } from '../data/goalRules';
import { trackPortal, type GoalEvent } from './portalAnalytics';

/** MUT-2461 (contract 2.289.0): the kind of the goal and nothing else: never its name, an amount or a date. */
export const trackGoal = (event: GoalEvent, kind: GoalKind) => void trackPortal(event, { kind: kindKey(kind) });
