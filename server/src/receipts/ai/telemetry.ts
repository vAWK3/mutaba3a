import type { Logger } from '../../logger.js';
import type { AiRecheck } from '../../repositories/ports.js';

/**
 * MUT-1009: `receipt_ai_read`, one per AI read that reached an end. Counts, codes and model ids only, never a word or
 * an amount from the receipt. The API has no PostHog client (observability/telemetry-gate.ts: "The API sends nothing
 * to PostHog"), so the default sink is a structured log line with the event's name; a PostHog sink plugs in here,
 * behind the server telemetry gate, when one exists.
 */
export interface ReceiptAiReadEvent {
  outcome: 'done' | 'skipped' | 'failed' | 'retry';
  /** The reason code for skipped, failed and retry (`cap`, `not_opted_in`, `timeout`…); null for done. */
  reason: string | null;
  /** The last model that answered (the escalation's when it ran); null when none was called. */
  model: string | null;
  /** How many suggestion fields the AI wrote. */
  filled_count: number;
  recheck: AiRecheck['outcome'] | null;
}

export interface ReceiptAiEvents {
  receiptAiRead(event: ReceiptAiReadEvent): void;
}

export function loggedReceiptAiEvents(logger: Logger): ReceiptAiEvents {
  return { receiptAiRead: (event) => logger.info({ event: 'receipt_ai_read', ...event }, 'receipt_ai_read') };
}
