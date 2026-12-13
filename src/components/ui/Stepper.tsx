import type { ReactNode } from 'react';
import './Stepper.css';

/**
 * MUT-1904 (story MUT-1887, ux.md §4 E2): a step rail with a progress bar. At 760 px or wider the rail sits at the
 * inline start (finished steps carry a check and can be clicked to go back; later steps are muted and cannot be);
 * on a phone a 4 px segmented bar and "3 of 5" take its place. The current step carries `aria-current="step"`.
 * Not `StatusSegment` (a segment control, not a path). The words come from the caller; the component knows no language.
 */
export interface StepperStep {
  id: string;
  label: string;
  /** A muted reference beside the label (the form's Hebrew letter). */
  reference?: string;
}

export interface StepperProps {
  steps: readonly StepperStep[];
  /** The current step's id. */
  current: string;
  /** Ids of finished steps (clickable). */
  done: ReadonlySet<string>;
  onSelect: (id: string) => void;
  railLabel: string;
  /** "3 of 5", for the phone's counter. */
  counter: string;
  /** What a finished step's check says (an accessible name). */
  doneLabel: string;
  children?: ReactNode;
}

export function Stepper({ steps, current, done, onSelect, railLabel, counter, doneLabel }: StepperProps) {
  const index = Math.max(0, steps.findIndex((s) => s.id === current));
  return (
    <>
      <div className="stepper-progress" role="presentation">
        <div className="stepper-segments" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s.id} className={`stepper-segment${i <= index ? ' stepper-segment-on' : ''}`} />
          ))}
        </div>
        <p className="stepper-counter">{counter}</p>
      </div>
      <nav className="stepper-rail" aria-label={railLabel}>
        <ol>
          {steps.map((s) => {
            const isCurrent = s.id === current;
            const isDone = done.has(s.id) && !isCurrent;
            return (
              <li key={s.id}>
                <button type="button" className={`stepper-step${isCurrent ? ' stepper-step-current' : ''}${isDone ? ' stepper-step-done' : ''}`} aria-current={isCurrent ? 'step' : undefined} disabled={!isDone} onClick={() => onSelect(s.id)}>
                  <span className="stepper-mark" aria-hidden="true">{isDone ? '✓' : ''}</span>
                  <span className="stepper-label">
                    {s.label}
                    {s.reference && <span className="stepper-ref" lang="he">{s.reference}</span>}
                  </span>
                  {isDone && <span className="stepper-sr">{doneLabel}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
