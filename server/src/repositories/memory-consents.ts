import { replacesAnswer } from '../consent/rules.js';
import type { ConsentAnswerRecord, ConsentCountRecord, ConsentEventRecord, ConsentRepository } from './ports.js';

/** One order for the counters in both stores: consent, version, surface, choice. */
export const byCountKey = (a: ConsentCountRecord, b: ConsentCountRecord): number =>
  a.consentId.localeCompare(b.consentId) || a.version - b.version || a.surface.localeCompare(b.surface) || a.choice.localeCompare(b.choice);

/** MUT-1112 (ADR-386): the consent answers and counters in memory, one definition with the Postgres one (the contract tests). */
export class MemoryConsents implements ConsentRepository {
  readonly #answers = new Map<string, ConsentAnswerRecord>();
  readonly #counts = new Map<string, ConsentCountRecord>();
  readonly #history: ConsentEventRecord[] = [];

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
    // Only a prompt answer counts, and a prompt is only ever asked on a client surface.
    if (counted) this.#bump({ consentId: answer.consentId, version: answer.version, surface: answer.surface as ConsentCountRecord['surface'], choice: answer.choice });
    return { answer: { ...answer }, changed: true, counted };
  };

  countAnswer: ConsentRepository['countAnswer'] = async (input) => {
    this.#bump(input);
  };

  counts: ConsentRepository['counts'] = async () => [...this.#counts.values()].map((r) => ({ ...r })).sort(byCountKey);

  /** MUT-2318 (ADR-724): synchronous, so the store's sign-up redeem writes it in the same step as the account. */
  recordChangeNow(change: ConsentEventRecord): { answer: ConsentAnswerRecord; changed: boolean } {
    const key = `${change.userId}\n${change.consentId}`;
    const existing = this.#answers.get(key);
    if (existing && !replacesAnswer(existing, change)) return { answer: { ...existing }, changed: false };
    const answer: ConsentAnswerRecord = { userId: change.userId, consentId: change.consentId, version: change.version, choice: change.choice, source: change.source, surface: change.surface, answeredAt: change.at };
    this.#answers.set(key, answer);
    this.#history.push({ ...change });
    return { answer: { ...answer }, changed: true };
  }

  /** MUT-2318: the person's answer to one consent, synchronously (the memory product-news recipients read it). */
  answerNow(userId: string, consentId: string): ConsentAnswerRecord | null {
    const answer = this.#answers.get(`${userId}\n${consentId}`);
    return answer ? { ...answer } : null;
  }

  recordWithHistory: ConsentRepository['recordWithHistory'] = async (change) => this.recordChangeNow(change);

  historyOf: ConsentRepository['historyOf'] = async (userId, consentId) => this.#history.filter((e) => e.userId === userId && e.consentId === consentId).map((e) => ({ ...e }));

  /** MUT-333 purge: the person's answers go; the counters name no one and stay. MUT-2375: what they recorded for others stays, naming no one. */
  forgetPerson(userId: string): void {
    for (const [key, answer] of this.#answers) if (answer.userId === userId) this.#answers.delete(key);
    for (let i = this.#history.length - 1; i >= 0; i -= 1) if (this.#history[i]!.userId === userId) this.#history.splice(i, 1);
    for (const e of this.#history) if (e.recordedByUserId === userId) delete e.recordedByUserId;
  }
}
