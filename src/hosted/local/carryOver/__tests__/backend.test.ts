import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalBackend } from '../../../session/localBackendContract.js';

/**
 * MUT-291 through the real local backend (fake-indexeddb, a fake lock
 * manager): the old address's records file arrives through the carry-over
 * (T-I4) with its counts and totals, and nothing is written before `apply()`.
 */

class FakeLockManager {
  private tail: Promise<unknown> = Promise.resolve();
  request<T>(_name: string, _options: unknown, callback: () => Promise<T>): Promise<T> {
    const run = this.tail.then(callback);
    this.tail = run.catch(() => undefined);
    return run;
  }
}

const PAGE_LOAD_TIMEOUT_MS = 30_000;

async function openPage(): Promise<{ page: LocalBackend; countRecordsOnThisDevice: () => Promise<number> }> {
  vi.resetModules();
  const module = await import('../../index.js');
  return { page: await module.bootLocalBackend(), countRecordsOnThisDevice: module.countRecordsOnThisDevice };
}

/** Money received on the old address's personal profile, through its own routes. */
async function receive(page: LocalBackend, amount: string): Promise<void> {
  const me = (await (await page.fetch(new Request('http://localhost/v1/me'))).json()) as { profiles: Array<{ id: string }> };
  const response = await page.fetch(
    new Request('http://localhost/v1/income', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Mutaba3a-Profile': me.profiles[0]!.id, 'Idempotency-Key': `carry-over-${amount}` },
      body: JSON.stringify({ kind: 'received', amount, currency: 'ILS', occurredOn: '2026-10-01' }),
    }),
  );
  expect(response.status).toBe(201);
}

/** The old address's records file, holding one amount received. */
async function oldAddressFile(): Promise<Blob> {
  const { page } = await openPage();
  await receive(page, '30.00');
  const file = await page.exportRecords();
  globalThis.indexedDB = new IDBFactory();
  return file;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  Object.defineProperty(globalThis.navigator, 'locks', { value: new FakeLockManager(), configurable: true });
});

describe('the local backend and the carry-over', () => {
  it('the old address\'s records file arrives as is, with its counts and totals, and changes nothing before apply (T-I4)', async () => {
    const file = await oldAddressFile();
    const { page: newAddress, countRecordsOnThisDevice } = await openPage();
    const pending = await newAddress.readRecordsFile(file, true);
    expect(pending.carryOver?.counts).toMatchObject({ payments: 1 });
    expect(pending.carryOver?.totals.ILS).toMatchObject({ paid: '30.00' });
    expect(pending.carryOver?.notCarried).toEqual([]);
    expect(pending.deviceRecordCount).toBe(0);
    expect(await countRecordsOnThisDevice()).toBe(0);
    await pending.apply();
    expect(await countRecordsOnThisDevice()).toBe(1);
  }, PAGE_LOAD_TIMEOUT_MS * 2);

  it('without the carry-over, a records file reads with no summary', async () => {
    const file = await oldAddressFile();
    const { page } = await openPage();
    expect((await page.readRecordsFile(file)).carryOver).toBeUndefined();
  }, PAGE_LOAD_TIMEOUT_MS * 2);

  it('says how many records this device already has, for the D3 warning', async () => {
    const file = await oldAddressFile();
    const { page } = await openPage();
    await (await page.readRecordsFile(file, true)).apply();
    const again = await page.readRecordsFile(file, true);
    expect(again.deviceRecordCount).toBe(1);
  }, PAGE_LOAD_TIMEOUT_MS * 2);

  it('refuses a file that is not a records file, the old web app\'s backup included (MUT-1259)', async () => {
    const { page } = await openPage();
    await expect(page.readRecordsFile(new Blob(['not json']), true)).rejects.toMatchObject({ reason: 'not-a-records-file' });
    const freeAppBackup = new Blob([JSON.stringify({ version: 1, timestamp: '2026-01-01T00:00:00Z', tables: { clients: [], transactions: [] } })], { type: 'application/json' });
    await expect(page.readRecordsFile(freeAppBackup, true)).rejects.toMatchObject({ reason: 'not-a-records-file' });
  }, PAGE_LOAD_TIMEOUT_MS);
});
