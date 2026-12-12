import { randomUUID } from 'node:crypto';
import type { AuditEventInput, StepUpKeyRecord, StepUpRepository } from './ports.js';

/** MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids in memory, one definition with the Postgres one. */
export class MemoryStepUp implements StepUpRepository {
  readonly #keys: StepUpKeyRecord[] = [];
  readonly #spent = new Map<string, Date>();

  readonly #appendAudit: (rows: AuditEventInput[], at: Date) => void;

  constructor(appendAudit: (rows: AuditEventInput[], at: Date) => void) {
    this.#appendAudit = appendAudit;
  }

  #copy = (k: StepUpKeyRecord): StepUpKeyRecord => ({ ...k, jwk: structuredClone(k.jwk) });

  putKey: StepUpRepository['putKey'] = async ({ integrationId, kid, jwk, at, retiresAt, audit }) => {
    const same = this.#keys.find((k) => k.integrationId === integrationId && k.kid === kid);
    if (same) return JSON.stringify(same.jwk) === JSON.stringify(jwk) ? { kind: 'unchanged', key: this.#copy(same) } : { kind: 'kid_taken' };
    for (const k of this.#keys) if (k.integrationId === integrationId && k.retiredAt === null) k.retiredAt = retiresAt;
    const key: StepUpKeyRecord = { id: randomUUID(), integrationId, kid, jwk: structuredClone(jwk), createdAt: at, retiredAt: null };
    this.#keys.push(key);
    this.#appendAudit(audit, at);
    return { kind: 'created', key: this.#copy(key) };
  };

  usableKeys: StepUpRepository['usableKeys'] = async (integrationId, now) =>
    this.#keys.filter((k) => k.integrationId === integrationId && (k.retiredAt === null || k.retiredAt.getTime() > now.getTime())).map(this.#copy);

  claimJti: StepUpRepository['claimJti'] = async ({ integrationId, jti, expiresAt, now }) => {
    for (const [key, until] of this.#spent) if (key.startsWith(`${integrationId}:`) && until.getTime() < now.getTime()) this.#spent.delete(key);
    const key = `${integrationId}:${jti}`;
    if (this.#spent.has(key)) return false;
    this.#spent.set(key, expiresAt);
    return true;
  };
}
