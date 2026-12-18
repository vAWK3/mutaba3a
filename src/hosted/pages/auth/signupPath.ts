/**
 * MUT-788: the signup choice and the two paths after it. Pure, so the page and its tests share one rule.
 *
 * Order for a SIGNUP link: the choice → the password → (the passkey offer, when offerable) → the path. The business
 * path is one screen ("Your business") and then Home; the private path is the three receipt screens and then capture.
 * MUT-1647: both paths end with the AI reading agreement (`ai`) while the server says the start ask is due.
 */

/** "For a business" (`business`) or "For my own expenses" (`private`). Required: there is no default. */
export type SignupChoice = 'business' | 'private';

/** The screens after sign-in: the business details (MUT-2139: then Your categories), or one of the three scan screens, then (MUT-1647) the AI step. */
export type PathStage = 'business' | 'categories' | 'scan1' | 'scan2' | 'scan3' | 'ai';

export const SCAN_STAGES: readonly Extract<PathStage, `scan${number}`>[] = ['scan1', 'scan2', 'scan3'];

/** Where the path starts once the person is signed in (and past the passkey offer). */
export function pathStartFor(choice: SignupChoice): PathStage {
  return choice === 'business' ? 'business' : 'scan1';
}

/** The next scan screen, or null after the last one (the CTA goes to capture instead). */
export function nextScanStage(stage: PathStage): PathStage | null {
  const index = SCAN_STAGES.indexOf(stage as (typeof SCAN_STAGES)[number]);
  return index >= 0 && index < SCAN_STAGES.length - 1 ? SCAN_STAGES[index + 1]! : null;
}

/** Scan 2 and 3 have a reading direction; scan 1 is neutral. Arabic reads right to left, so it takes the `-rtl` drawing. */
export function sceneVariantOf(stage: Extract<PathStage, `scan${number}`>, rtl: boolean): { scene: string; rtl: boolean } {
  return { scene: `signup-scan-${stage.slice('scan'.length)}`, rtl: rtl && stage !== 'scan1' };
}


/**
 * MUT-1647 (brief P1): after the business step and after the last scan screen, the AI step comes only while
 * `receiptAi.ask` is `start` (a plan with AI reads, never asked, reading off); otherwise the path ends as before. An
 * older API without `ask`, or a failed read of the person, skips it.
 */
export function aiStepDue(receiptAi: { ask?: string | null } | null | undefined): boolean {
  return receiptAi?.ask === 'start';
}
