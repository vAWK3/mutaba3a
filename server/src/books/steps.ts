/** MUT-2817: which of the five steps a Books check finding belongs to. */
export type FindingStep = 'TO_REVIEW' | 'NEEDS_RECEIPT' | 'BOOKS_CHECK';

export const findingStep = (rule: string): FindingStep => (rule === 'R3' || rule === 'R5' ? 'TO_REVIEW' : rule === 'R4' || rule === 'R17' ? 'NEEDS_RECEIPT' : 'BOOKS_CHECK');

/** The findings the Books check step counts: one whose thing is a row of a step the profile has is counted there. */
export function stepFindings<F extends { rule: string }>(findings: readonly F[], has: { review: boolean; needsReceipt: boolean }): F[] {
  return findings.filter((f) => {
    const step = findingStep(f.rule);
    return step === 'BOOKS_CHECK' || (step === 'TO_REVIEW' ? !has.review : !has.needsReceipt);
  });
}
