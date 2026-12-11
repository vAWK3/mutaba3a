import type { Logger } from '../../logger.js';

/**
 * MUT-1711 (docs/analytics/events.json `serverEvents.accountant_thread_message`, contract 2.107.0): the server's event for a
 * message written in a client-accountant conversation. Codes only, never the text, a name or an id. The API has no PostHog
 * client yet (observability/telemetry-gate.ts), so, as `receipt_ai_read` and the desk's events, the default sink is a
 * structured log line with the event's name (tech debt: a PostHog sink behind the server telemetry gate).
 */
export interface ThreadEvents {
  message(event: { from: 'client' | 'accountant' | 'broadcast'; deferred: boolean }): void;
  /** MUT-1732 (`serverEvents.accountant_thread_notice`, contract 2.108.0): a client's message and one of the accountant's notice channels. */
  notice?(event: { channel: 'push' | 'email'; outcome: 'queued' | 'coalesced'; deferred: boolean }): void;
}

export function loggedThreadEvents(logger: Pick<Logger, 'info'>): ThreadEvents {
  return {
    message: (e) => logger.info({ event: 'accountant_thread_message', ...e }, 'accountant_thread_message'),
    notice: (e) => logger.info({ event: 'accountant_thread_notice', ...e }, 'accountant_thread_notice'),
  };
}

export const SILENT_THREAD_EVENTS: ThreadEvents = { message: () => {}, notice: () => {} };
