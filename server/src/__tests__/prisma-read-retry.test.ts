import { Prisma, PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CLOSED_CONNECTION_CODE, READ_OPERATIONS, retryReadOnClosedConnection, withReadRetry } from '../repositories/prisma-read-retry.js';

/** The error Prisma threw in production on 2026-12-09 (MUTABA3A-API-4). */
const closed = () => new Prisma.PrismaClientKnownRequestError('Server has closed the connection.', { code: 'P1017', clientVersion: '6.19.3' });
const otherCode = (code: string) => new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code, clientVersion: '6.19.3' });

const run = (operation: string, query: () => Promise<unknown>, delayMs = 0) =>
  retryReadOnClosedConnection({ operation, args: {}, query }, { delayMs });

describe('retryReadOnClosedConnection (P1017, MUTABA3A-API-4)', () => {
  it('names the closed-connection code', () => {
    expect(CLOSED_CONNECTION_CODE).toBe('P1017');
  });

  it('retries a read once when the server closed the connection, and returns the second answer', async () => {
    const query = vi.fn().mockRejectedValueOnce(closed()).mockResolvedValueOnce({ id: 's1' });
    await expect(run('findUnique', query)).resolves.toEqual({ id: 's1' });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('retries every read operation', async () => {
    for (const operation of READ_OPERATIONS) {
      const query = vi.fn().mockRejectedValueOnce(closed()).mockResolvedValueOnce('ok');
      await expect(run(operation, query)).resolves.toBe('ok');
    }
  });

  it('gives up after one retry and throws the second error', async () => {
    const second = closed();
    const query = vi.fn().mockRejectedValueOnce(closed()).mockRejectedValueOnce(second);
    await expect(run('findMany', query)).rejects.toBe(second);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('never retries a write: the server may have committed it before the connection closed', async () => {
    for (const operation of ['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']) {
      const query = vi.fn().mockRejectedValue(closed());
      await expect(run(operation, query)).rejects.toMatchObject({ code: 'P1017' });
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it('never retries another Prisma error, or an error that is not Prisma at all', async () => {
    const unique = vi.fn().mockRejectedValue(otherCode('P2002'));
    await expect(run('findUnique', unique)).rejects.toMatchObject({ code: 'P2002' });
    expect(unique).toHaveBeenCalledTimes(1);
    const plain = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(run('findUnique', plain)).rejects.toThrow('boom');
    expect(plain).toHaveBeenCalledTimes(1);
  });

  it('passes a successful read through untouched, with one call', async () => {
    const query = vi.fn().mockResolvedValue([1, 2]);
    await expect(run('findMany', query)).resolves.toEqual([1, 2]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('waits the configured delay before the retry, so the pool can drop the dead connection', async () => {
    vi.useFakeTimers();
    try {
      const query = vi.fn().mockRejectedValueOnce(closed()).mockResolvedValueOnce('ok');
      const pending = retryReadOnClosedConnection({ operation: 'findUnique', args: {}, query }, { delayMs: 50 });
      await vi.advanceTimersByTimeAsync(49);
      expect(query).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBe('ok');
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('withReadRetry', () => {
  it('returns a client that still has what the store calls on it', async () => {
    const client = withReadRetry(new PrismaClient({ datasources: { db: { url: 'postgresql://u:p@127.0.0.1:1/none' } } }));
    expect(typeof client.$transaction).toBe('function');
    expect(typeof client.$disconnect).toBe('function');
    expect(typeof client.session.findUnique).toBe('function');
    await client.$disconnect();
  });
});
