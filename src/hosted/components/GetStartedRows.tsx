import { useNavigate } from '@tanstack/react-router';
import { isGuideId } from '../../content/guides';
import { CheckIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { targetOf, type GetStartedStepView, type GetStartedTarget } from '../data/getStarted';
import { useMe, useOptionalProfile } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { RowButton } from './YouRows';

/**
 * MUT-676 (ADR-345): the Get started rows, one component for the card on Home and the hub under You, so the two never
 * disagree. A row opens its guide when one exists, else the feature (`targetOf`); a done step keeps its row, ticked,
 * and still opens its guide. A row with nowhere to go is inert, not hidden: the step is still the person's.
 */
export function GetStartedRows({ steps }: { steps: readonly GetStartedStepView[] }) {
  const t = useT();
  const me = useMe();
  const profile = useOptionalProfile();
  const drawers = useAccountDrawers();
  const navigate = useNavigate();
  const open = (target: GetStartedTarget) => {
    if (target.kind === 'guide') drawers.openGuide(target.id);
    else if (target.kind === 'overlay') drawers.openConnectClaude();
    else void navigate({ to: target.to, ...(target.search ? { search: target.search } : {}) } as never);
  };
  return (
    <>
      {steps.map((step) => {
        const target = targetOf(step, { me, profile, hasGuide: isGuideId });
        return (
          <RowButton
            key={step.id}
            label={
              <>
                {t(`hosted.getStarted.steps.${step.id}`)}
                {/* a space beside the span, not a comma and not inside it: a browser puts a space around a clipped span (a comma then reads "receipt , Done"), a test engine trims one inside it */}
                {step.done && ' '}
                {step.done && <span className="sr-only">{t('hosted.getStarted.done')}</span>}
              </>
            }
            lead={
              <span className="hp-getstarted-dot" data-done={step.done || undefined} aria-hidden="true">
                {step.done && <CheckIcon size={14} />}
              </span>
            }
            tail={
              <span className="hp-you-row-tail" aria-hidden="true">
                ›
              </span>
            }
            inert={!target}
            onClick={() => target && open(target)}
          />
        );
      })}
    </>
  );
}
