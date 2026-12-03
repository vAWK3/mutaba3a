import { CloudTasksClient } from '@google-cloud/tasks';
import { readTaskName, type ReadDispatcher, type ReadPhase } from './dispatcher.js';

/** MUT-441: the read job's path; the task, the sweep and the route all name it from here. */
export const RECEIPT_READ_JOB_PATH = '/jobs/v1/receipts/read';
/** F10: Cloud Tasks waits this long for the job route; the OCR call inside it gives up at 35 s. */
export const READ_DISPATCH_DEADLINE_SECONDS = 60;
/**
 * MUT-1009: the AI read waits longer: the OCR service's image (35 s at most), then Haiku and, for a field it left empty,
 * Sonnet (20 s each, one retry each). Under the AI read's 200 s lease, so a read still running is never claimed twice.
 */
export const AI_READ_DISPATCH_DEADLINE_SECONDS = 180;
/**
 * MUT-1148: the inbound-mail job parses, scans and files a message of up to 25 MiB, so it gets its own deadline
 * instead of the 60 s OCR one. Matches INBOUND_JOB_PATH in routes/receipt-email-inbound.ts (not imported: the route
 * module imports this one's neighbours).
 */
export const INBOUND_DISPATCH_DEADLINE_SECONDS = 180;
const INBOUND_JOB_PATH_FOR_DEADLINE = '/jobs/v1/email/inbound';
/** gRPC ALREADY_EXISTS: a task by that name exists or ran recently, so this attempt is already queued. */
const ALREADY_EXISTS = 6;

/** The one call this adapter makes, so tests can stand in for Google's client. */
export interface TasksClient {
  createTask(request: {
    parent: string;
    task: {
      name: string;
      dispatchDeadline: { seconds: number };
      httpRequest: { httpMethod: 'POST'; url: string; headers: Record<string, string>; body: string; oidcToken: { serviceAccountEmail: string; audience: string } };
    };
  }): Promise<unknown>;
}

export interface CloudTasksDispatcherOptions {
  /** READ_QUEUE: projects/<project>/locations/<region>/queues/<queue>. */
  queue: string;
  /** API_ORIGIN: where the task POSTs (`<origin>/jobs/v1/receipts/read`). */
  apiOrigin: string;
  /** READ_INVOKER_SA: the service account the task's OIDC token is minted for. */
  invokerServiceAccount: string;
  /** READ_OIDC_AUDIENCE: the token's audience, which the job route checks (R8). */
  audience: string;
  client?: TasksClient;
  /** MUT-791: another job on the same queue (the statement read); default the receipt read. */
  jobPath?: string;
  /** MUT-791: the body's id field for that job; default `receiptId`. */
  idField?: string;
  /** MUT-1148: the task's dispatch deadline; default 180 s for the inbound-mail job, else 60 s (180 s for the AI phase). */
  dispatchDeadlineSeconds?: number;
}

/**
 * MUT-441 (F3, R8, R10 #7): one HTTP task per read attempt, carrying a Google-signed OIDC token and no shared secret.
 * The task is named `<receiptId>-<attempt>`, so a second ask for the same attempt is dropped by Cloud Tasks.
 */
export class CloudTasksDispatcher implements ReadDispatcher {
  private readonly client: TasksClient;
  private readonly url: string;

  constructor(private readonly options: CloudTasksDispatcherOptions) {
    this.client = options.client ?? (new CloudTasksClient() as unknown as TasksClient);
    this.url = `${options.apiOrigin.replace(/\/+$/, '')}${options.jobPath ?? RECEIPT_READ_JOB_PATH}`;
  }

  private deadlineSeconds(phase: ReadPhase): number {
    if (this.options.dispatchDeadlineSeconds !== undefined) return this.options.dispatchDeadlineSeconds;
    if (this.options.jobPath === INBOUND_JOB_PATH_FOR_DEADLINE) return INBOUND_DISPATCH_DEADLINE_SECONDS;
    return phase === 'ai' ? AI_READ_DISPATCH_DEADLINE_SECONDS : READ_DISPATCH_DEADLINE_SECONDS;
  }

  async enqueue(receiptId: string, attempt: number, phase: ReadPhase = 'ocr'): Promise<void> {
    const idField = this.options.idField ?? 'receiptId';
    const body = phase !== 'ocr' ? { [idField]: receiptId, phase } : { [idField]: receiptId };
    try {
      await this.client.createTask({
        parent: this.options.queue,
        task: {
          name: `${this.options.queue}/tasks/${readTaskName(receiptId, attempt, phase)}`,
          dispatchDeadline: { seconds: this.deadlineSeconds(phase) },
          httpRequest: {
            httpMethod: 'POST',
            url: this.url,
            headers: { 'Content-Type': 'application/json' },
            body: Buffer.from(JSON.stringify(body)).toString('base64'),
            oidcToken: { serviceAccountEmail: this.options.invokerServiceAccount, audience: this.options.audience },
          },
        },
      });
    } catch (err) {
      if ((err as { code?: unknown }).code === ALREADY_EXISTS) return;
      throw err;
    }
  }
}
