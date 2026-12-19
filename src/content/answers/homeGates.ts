import type { Answer } from './answerSchema.ts';

/**
 * MUT-2260: the home says nothing the product does not do yet (MUT-736, MUT-365): an answer that speaks of issuing
 * documents shows only while the free Starter plan is on, and the one about cost only while the plans' prices are
 * served. The build-time FAQPage carries only the answers that always show, so it is never wider than the page.
 * Pure and dependency-free, so the prerender and `node --test` load it as is.
 */
export type HomeGate = 'starter' | 'prices';

/** Invoicing and the free plan (MUT-736, MUT-731): the English text is the reference, the languages say the same. */
const STARTER_WORDS = /invoic|starter/i;
/** A price, a plan's billing, a checkout or a trial (MUT-365). */
const PRICE_WORDS = /\bprices?\b|checkout|monthly|yearly|per month|trial|[₪$€]\s?\d/i;

/** The gate an answer sits behind, from its own words, so a new answer that says either is held without a list to update. */
export function gateOf(answer: Pick<Answer, 'text'>): HomeGate | null {
  const { q, a, more } = answer.text.en;
  const words = `${q} ${a} ${more ?? ''}`;
  if (STARTER_WORDS.test(words)) return 'starter';
  if (PRICE_WORDS.test(words)) return 'prices';
  return null;
}

/** The answers the home shows given what the server has on; with neither, the ungated ones. */
export function homeAnswers(built: readonly Answer[], on: { starter: boolean; prices: boolean }): Answer[] {
  return built.filter((answer) => {
    const gate = gateOf(answer);
    return gate === null || on[gate];
  });
}
