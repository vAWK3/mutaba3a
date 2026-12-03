import type { ConsentAnswerRecord, ConsentCountRecord, ConsentRepository } from './ports.js';

/** One order for the counters in both stores: consent, version, surface, choice. */
export const byCountKey = (a: ConsentCountRecord, b: ConsentCountRecord): number =>
  a.consentId.localeCompare(b.consentId) || a.version - b.version || a.surface.localeCompare(b.surface) || a.choice.localeCompare(b.choice);

/** MUT-1112 (ADR-382): the consent answers and counters in memory, one definition with the Postgres one (the contract tests). */
export class MemoryConsents implements ConsentRepository {
  readonly #answers = new Map<string, ConsentAnswerRecord>();
  readonly #counts = new Map<string, ConsentCountRecord>();

  #bump(input: Omit<ConsentCountRecord, 'count'>): void {
    const key = `${input.consentId}\n${input.version}\n${input.surface}\n${input.choice}`;
    const row = this.#counts.get(key);
    if (row) row.count += 1;
    else this.#counts.set(key, { ...input, count: 1 });
  }

  answersOf: ConsentRepository['answersOf'] = async (userId) =>
    [...this.#answers.values()].filter((a) => a.userId === userId).sort((a, b) => a.consentId.localeCompare(b.consentId)).map((a) => ({ ...a }));

  recordAnswer: ConsentRepository['recordAnswer'] = async (answer) => {
    const key = `${answer.userId}\n${answer.consentId}`;
    const existing = this.#answers.get(key);
    if (existing && (answer.source === 'legacy' || (existing.version === answer.version && existing.choice === answer.choice && existing.source === answer.source))) {
      return { answer: { ...existing }, changed: false, counted: false };
    }
    const counted = answer.source === 'prompt' && (!existing || existing.version !== answer.version || existing.choice !== answer.choice);
    this.#answers.set(key, { ...answer });
    if (counted) this.#bump({ consentId: answer.consentId, version: answer.version, surface: answer.surface, choice: answer.choice });
    return { answer: { ...answer }, changed: true, counted };
  };

  countAnswer: ConsentRepository['countAnswer'] = async (input) => {
    this.#bump(input);
  };

  counts: ConsentRepository['counts'] = async () => [...this.#counts.values()].map((r) => ({ ...r })).sort(byCountKey);

  /** MUT-333 purge: the person's answers go; the counters name no one and stay. */
  forgetPerson(userId: string): void {
    for (const [key, answer] of this.#answers) if (answer.userId === userId) this.#answers.delete(key);
  }
}
