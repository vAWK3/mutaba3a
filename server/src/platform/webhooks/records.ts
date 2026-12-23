import type { PushedEventRecord } from '../../repositories/ports.js';

/** MUT-1783: an outbox event leased for sending, with where to and what signs it (the secrets sealed). */
export interface DueWebhook extends PushedEventRecord {
  queuedAt: Date;
  webhookUrl: string;
  webhookSecret: string;
  webhookPreviousSecret: string | null;
  webhookPreviousUntil: Date | null;
}
