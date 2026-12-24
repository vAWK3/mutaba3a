import type { Logger } from '../logger.js';
import type { LedgerStore, PushDeviceRecord, PushEnvironment, PushPlatform, UserLocale } from '../repositories/ports.js';
import { momentEntry } from '../moments/catalog.js';
import { recordServerPush, serverEventId } from '../moments/ledger.js';
import { renderPush } from './messages.js';
import { PUSH_SOUND, pushChannelOf, pushGroupOf } from './presentation.js';
import type { PushKind, PushRequest, PushSender, PushSendResult } from './ports.js';

/**
 * MUT-780 (ADR-352): the one way a feature pushes a person. It reads the person's devices whose session is live,
 * words the push in their locale, sends to each, drops the tokens the platform says are gone, and never throws: a push
 * is a nudge, never part of the job that asked for it. MUT-782's reminders call `notifyUser` with their own kind.
 *
 * MUT-1251: `sendTest` is the operator's check of the same path (`push:test`): kind `test` to every live phone of the
 * person, whatever their role, answered per phone. It throws only when the store does; a sender failure is a result.
 */
export interface PushSummary {
  sent: number;
  failed: number;
  removed: number;
}

/** MUT-1251: one phone's answer to the test push. Never the token. `token_gone`: the platform refused it for good; its row is deleted. */
export interface PushTestResult {
  platform: PushPlatform;
  environment: PushEnvironment;
  result: 'sent' | 'failed' | 'token_gone';
  errorCode?: string;
}

export interface PushService {
  /** True when a sender is configured; features may skip building a push when it is not. */
  readonly enabled: boolean;
  notifyUser(userId: string, request: PushRequest, now: Date): Promise<PushSummary>;
  /** MUT-1251: an empty list when the person has no live phone (or push is off). */
  sendTest(userId: string, now: Date): Promise<PushTestResult[]>;
}

const NONE: PushSummary = { sent: 0, failed: 0, removed: 0 };
/** MUT-1251: the sender threw (network, timeout) before FCM answered. */
export const SEND_ERROR = 'SEND_ERROR';
const TEST_KIND: PushKind = 'test';

export const DISABLED_PUSH: PushService = { enabled: false, notifyUser: async () => ({ ...NONE }), sendTest: async () => [] };

export function createPushService(deps: { store: LedgerStore; sender: PushSender; logger: Pick<Logger, 'warn'> }): PushService {
  const { store, sender, logger } = deps;

  /** Sends one push to each device, in order, then deletes the rows whose token is gone. Each answer is per device. */
  async function deliver(devices: readonly PushDeviceRecord[], request: PushRequest, locale: UserLocale): Promise<{ results: PushSendResult[]; removed: number }> {
    const { title, body } = renderPush(request.kind, request.vars, locale, request.names);
    const data = { ...request.data, kind: request.kind };
    const threadId = pushGroupOf(request.kind, request.data);
    const arrives = { sound: PUSH_SOUND[request.kind], threadId, collapseKey: request.collapseKey ?? threadId };
    const results: PushSendResult[] = [];
    for (const device of devices) {
      try {
        results.push(await sender.send({ platform: device.platform, token: device.token, title, body, data, ...arrives, ...(device.channels ? { channel: pushChannelOf(request.kind) } : {}) }));
      } catch (err) {
        logger.warn({ err, event: 'push_send_threw' }, 'push not sent');
        results.push({ outcome: 'failed', errorCode: SEND_ERROR });
      }
    }
    const gone = devices.filter((_, i) => results[i]!.outcome === 'invalid_token').map((d) => d.id);
    return { results, removed: gone.length > 0 ? await store.pushDevices.removeByIds(gone) : 0 };
  }

  /** MUT-1247: one `sent` row per send that reached a phone (not per phone), idempotent by moment, person and key. Best effort. */
  async function recordSent(userId: string, request: PushRequest, now: Date): Promise<void> {
    const entry = momentEntry(request.momentId!);
    if (!entry) {
      logger.warn({ event: 'push_moment_unknown', momentId: request.momentId }, 'push moment is not in the catalog; no ledger row');
      return;
    }
    const clientEventId = serverEventId('push', entry.id, userId, request.eventKey ?? now.toISOString().slice(0, 10));
    await recordServerPush(store, { userId, entry, at: now, clientEventId, ...(request.work ? { meta: { work: true } } : {}) }, logger);
  }

  return {
    enabled: true,
    async notifyUser(userId, request, now) {
      const summary: PushSummary = { ...NONE };
      try {
        const [user, devices] = await Promise.all([store.users.getById(userId), store.pushDevices.listLive(userId, now)]);
        if (!user || user.status !== 'ACTIVE' || devices.length === 0) return summary;
        const { results, removed } = await deliver(devices, request, user.locale as UserLocale);
        summary.sent = results.filter((r) => r.outcome === 'sent').length;
        summary.failed = results.filter((r) => r.outcome === 'failed').length;
        summary.removed = removed;
        if (summary.sent > 0 && request.momentId) await recordSent(userId, request, now);
      } catch (err) {
        logger.warn({ err, event: 'push_failed' }, 'push not sent');
        summary.failed += 1;
      }
      return summary;
    },
    async sendTest(userId, now) {
      const [user, devices] = await Promise.all([store.users.getById(userId), store.pushDevices.listLive(userId, now)]);
      if (!user || devices.length === 0) return [];
      const { results } = await deliver(devices, { kind: TEST_KIND, vars: {}, data: {} }, user.locale as UserLocale);
      return devices.map((device, i) => testResult(device, results[i]!));
    },
  };
}

function testResult(device: PushDeviceRecord, { outcome, errorCode }: PushSendResult): PushTestResult {
  const result = outcome === 'invalid_token' ? 'token_gone' : outcome;
  return { platform: device.platform, environment: device.environment, result, ...(outcome !== 'sent' && errorCode ? { errorCode } : {}) };
}
