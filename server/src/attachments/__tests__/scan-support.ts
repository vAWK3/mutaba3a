import pino from 'pino';
import type { LedgerStore } from '../../repositories/ports.js';
import { runSweep } from '../scan/scan-sweep.js';
import { FakeScanner } from '../scan/scanner-client.js';
import type { AttachmentStorage } from '../storage.js';

/**
 * The sweep's clock for tests whose own clocks sit at any date: far in the past, so no row looks 30 minutes old (the give-up
 * is measured from a clock the test controls) and a lease never outlives the next call.
 */
const LONG_AGO = new Date('2000-01-01T00:00:00Z');

/** MUT-56: a test's stand-in for the scheduler tick: one sweep with the fake scanner, so uploaded files read CLEAN (or INFECTED if they carry EICAR). */
export async function scanAll(store: LedgerStore, storage: AttachmentStorage, scanner: FakeScanner = new FakeScanner(), now: () => Date = () => LONG_AGO) {
  return runSweep({ store, storage, scanner, logger: pino({ level: 'silent' }), timeoutMs: 10_000 }, now, 10_000);
}

/** For rows made on the store with no object in a bucket (so there is nothing to read): the verdict a clean scan would write. */
export async function markAllClean(store: LedgerStore): Promise<void> {
  for (;;) {
    const target = await store.scans.claimNext(LONG_AGO, 1_000);
    if (!target) return;
    await store.scans.applyVerdict(target, target.objectGeneration ?? 'test-generation', { verdict: 'CLEAN', engine: 'test', signatures: [] }, LONG_AGO);
  }
}
