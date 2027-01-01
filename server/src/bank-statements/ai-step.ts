import type { Logger } from '../logger.js';
import { POSTHOG_CAPTURE_URL } from '../receipts/ai/posthog-events.js';
import { aiErrorOf } from '../receipts/ai/model.js';
import { loadReceiptAiGate, receiptAiGate } from '../receipts/ai/gate.js';
import { noteAiLimitReached, type AiLimitEvents } from '../receipts/ai/limit-reached.js';
import type { BankStatementReadRecord, LedgerStore } from '../repositories/ports.js';
import { hardCapOf, weekCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { usageStampFor } from '../usage/plan-of.js';
import { buildStatementAiPrompt, filledCount, parseStatementAi, rowsForAi, type StatementAiSuggestions } from './ai.js';
import type { StatementAiModel } from './ai-model.js';
import { loadProfileContext } from './context.js';
import { suggest } from './suggest.js';
import type { StatementReading } from './types.js';
import { silentFor } from '../reviewers.js';

/**
 * MUT-1361 (ADR-536): the AI step of a statement read, run once by the read job when the rows are read and before the
 * read is DONE. Never fails the read: any failure is the rules-only read of today, and nothing is counted.
 *
 * 1. Gates (the receipts', receipts/ai/gate.ts): STATEMENT_AI and RECEIPT_AI on, the uploader opted in, a plan with AI
 *    reads on the payer of the upload's profile (Starter too, MUT-1647), AI reads left this week and this month. Any no:
 *    no call.
 * 2. The rules for the upload's profile; the rows they left open go (rowsForAi). None: no call.
 * 3. One call. An answer that parses is counted as one AI_READ (detail STATEMENT) on that payer, keyed by the read, so
 *    a retried job counts nothing more; `cap` then (a race at the last read) drops the answer.
 *
 * Logs and the event carry ids, codes and counts only (epic MUT-790: no statement text anywhere).
 */

export interface StatementAiReadEvent {
  outcome: 'done' | 'skipped' | 'failed';
  /** skipped: the gate's reason, or `no_rows`; failed: an AiReadError code, `invalid`, or `cap`. Null for done. */
  reason: string | null;
  model: string | null;
  rows_sent: number;
  filled_count: number;
}

export interface StatementAiEvents {
  statementAiRead(event: StatementAiReadEvent): void;
}

export interface StatementAiStepOptions {
  store: LedgerStore;
  model: StatementAiModel | null;
  /** STATEMENT_AI && RECEIPT_AI. */
  flagOn: boolean;
  logger: Logger;
  events?: StatementAiEvents;
  /** MUT-1647: where `ai_read_limit_reached` goes (once per payer per window). */
  limitEvents?: AiLimitEvents;
}

/** The entity key of a statement's one AI read: a read is counted once, ever. */
export const statementAiEntityKey = (readId: string) => `statement-ai:${readId}`;

export async function statementAiStep(options: StatementAiStepOptions, record: BankStatementReadRecord, reading: StatementReading, now: Date): Promise<StatementAiSuggestions | null> {
  const { store, model, logger } = options;
  const started = Date.now();
  const end = (event: StatementAiReadEvent, value: StatementAiSuggestions | null) => {
    logger.info({ readId: record.id, phase: 'ai', outcome: event.outcome, code: event.reason, model: event.model, rows: event.rows_sent, filled: event.filled_count, durationMs: Date.now() - started }, 'statement ai');
    silentFor(record.organizationId, () => options.events?.statementAiRead(event));
    return value;
  };
  if (!options.flagOn || !model) return null;
  try {
    const organization = await store.organizations.getById(record.organizationId);
    if (!organization) return null;
    const gate = await loadReceiptAiGate(store, { organization, uploaderUserId: record.uploadedByUserId }, now, true);
    const verdict = receiptAiGate(gate);
    if (!verdict.ok) {
      if (verdict.reason === 'cap') await noteAiLimitReached({ store, events: options.limitEvents }, { organization, window: verdict.window, now });
      return end({ outcome: 'skipped', reason: verdict.reason, model: null, rows_sent: 0, filled_count: 0 }, null);
    }
    const context = await loadProfileContext(store, organization, record.id, reading);
    const results = suggest(reading, context.suggest);
    const byKey = new Map([...results.transactions, ...results.undecided].map((r) => [r.rowKey, r] as const));
    const rows = rowsForAi(reading, byKey);
    if (rows.length === 0) return end({ outcome: 'skipped', reason: 'no_rows', model: null, rows_sent: 0, filled_count: 0 }, null);
    const prompt = buildStatementAiPrompt(rows, context.ai);
    const failed = (reason: string) => end({ outcome: 'failed', reason, model: model.model, rows_sent: rows.length, filled_count: 0 }, null);
    let raw: unknown;
    try {
      raw = await model.suggest({ user: prompt.user });
    } catch (err) {
      return failed(aiErrorOf(err).code);
    }
    const parsed = raw === null ? null : parseStatementAi(raw, prompt.refs);
    if (parsed === null) return failed('invalid');
    const stamp = await usageStampFor(store, { organization, principal: { kind: 'job' }, actorUserId: null }, now);
    const cap = hardCapOf(stamp.plan, 'AI_READS', stamp.caps, stamp.limits) ?? 0;
    const counted = await store.usage.record(usageEvent(stamp, { kind: 'AI_READ', detail: 'STATEMENT', entityKey: statementAiEntityKey(record.id), organizationId: organization.id }, now), cap, weekCapOf(stamp.plan, 'AI_READS', stamp.limits));
    if (counted.kind === 'cap_reached') {
      await noteAiLimitReached({ store, events: options.limitEvents }, { organization, window: counted.window, now });
      return failed('cap');
    }
    const value: StatementAiSuggestions = { v: 1, profileId: organization.id, model: model.model, rows: parsed };
    return end({ outcome: 'done', reason: null, model: model.model, rows_sent: rows.length, filled_count: filledCount(parsed) }, value);
  } catch {
    // A store failure in the AI step is the rules-only read; the read itself goes on.
    return end({ outcome: 'failed', reason: 'store_failed', model: model.model, rows_sent: 0, filled_count: 0 }, null);
  }
}

/** The default sink: a structured log line named after the event (the API has no PostHog client by default, ADR-090). */
export function loggedStatementAiEvents(logger: Logger): StatementAiEvents {
  return { statementAiRead: (event) => logger.info({ event: 'statement_ai_read', ...event }, 'statement_ai_read') };
}

/**
 * MUT-1361: `statement_ai_read` to PostHog, behind the server telemetry gate (index.ts). Only the five counted fields
 * and `environment` are copied, so no statement text can ride along; no person profile. Fire and forget.
 */
export function posthogStatementAiEvents(options: { key: string; environment: string; fetchImpl?: typeof fetch; warn: (message: string) => void }): StatementAiEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    statementAiRead(event: StatementAiReadEvent): void {
      const body = JSON.stringify({
        api_key: options.key,
        event: 'statement_ai_read',
        distinct_id: 'mtb3a-api',
        properties: {
          outcome: event.outcome,
          reason: event.reason,
          model: event.model,
          rows_sent: event.rows_sent,
          filled_count: event.filled_count,
          environment: options.environment,
          $process_person_profile: false,
        },
      });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => {
          if (!res.ok) options.warn(`statement_ai_read: PostHog answered ${res.status}`);
        })
        .catch(() => options.warn('statement_ai_read: PostHog could not be reached'));
    },
  };
}
