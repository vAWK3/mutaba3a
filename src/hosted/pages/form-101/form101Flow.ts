import {
  attachmentSet,
  contextFor,
  problemsOf,
  stepsFor,
  validate,
  STEP_PARTS,
  type Form101Data,
  type StepId,
} from './form101Rules';
import type { Form101View } from './form101Api';

type T = (key: string, vars?: Record<string, string | number>) => string;

const STEP_KEY: Record<StepId, string> = { B: 'details', C: 'children', F: 'spouse', DE: 'income', H: 'credits', I: 'coordination', J: 'declaration' };

/** A step's name in the UI language. */
export const stepName = (step: StepId, t: T): string => t(`hosted.form101.steps.${STEP_KEY[step]}`);

/** The DOM id of a field, from its concrete path. */
export const fieldId = (path: string): string => `f101-${path.replace(/[^A-Za-z0-9]+/g, '-')}`;

/** The carried part each step confirms (rule ב.2.ב). */
export const CARRY_OF_STEP: Partial<Record<StepId, 'B' | 'C' | 'F'>> = { B: 'B', C: 'C', F: 'F' };

/** The first step a person has not finished: the first part not yet confirmed, else the first one with a gap. */
export function firstOpenStep(view: Form101View): StepId {
  const data = view.data as Form101Data;
  const steps = stepsFor(data);
  for (const id of steps) {
    const carry = CARRY_OF_STEP[id];
    if (carry && view.version.carriedParts.includes(carry) && !view.version.confirmedParts.includes(carry)) return id;
  }
  const result = validate(data, contextFor(view.version.taxYear, attachmentSet(view.attachments)));
  const gaps = (id: StepId) => {
    const own = problemsOf(result, STEP_PARTS[id]);
    return own.missing.length + own.invalid.length + own.groups.length + own.attachmentsMissing.length > 0;
  };
  return steps.find((id) => id !== 'J' && gaps(id)) ?? 'J';
}
