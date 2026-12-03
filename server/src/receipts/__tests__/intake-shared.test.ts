import { describe, expect, it, vi } from 'vitest';
import type { ExpenseReceiptRecord } from '../../repositories/ports.js';
import { afterReceiptReady, decideRead } from '../intake.js';

/** MUT-1136: the parts of the filing path every channel shares (upload /complete and the email intake). */

const receipt = { id: 'r1', uploadedByUserId: 'u1', suggested: null } as ExpenseReceiptRecord;
const at = new Date('2026-12-03T10:00:00Z');

describe('decideRead', () => {
  it('is null where no reader runs, else the reader decides', async () => {
    expect(await decideRead(null, receipt)).toBeNull();
    expect(await decideRead(undefined, receipt)).toBeNull();
    const reading = { decide: vi.fn(async () => 'PENDING' as const), requested: vi.fn(async () => undefined) };
    expect(await decideRead(reading, receipt)).toBe('PENDING');
    expect(reading.decide).toHaveBeenCalledWith(receipt);
  });
});

describe('afterReceiptReady', () => {
  it('audits, then asks for the read', async () => {
    const order: string[] = [];
    const reading = { decide: vi.fn(), requested: vi.fn(async () => void order.push('read')) };
    await afterReceiptReady({ reading }, receipt, at, async () => void order.push('audit'));
    expect(order).toEqual(['audit', 'read']);
    expect(reading.requested).toHaveBeenCalledWith(receipt, at);
  });

  it('lets a failure surface when the caller is a request (no reportError)', async () => {
    await expect(afterReceiptReady({}, receipt, at, async () => Promise.reject(new Error('audit down')))).rejects.toThrow('audit down');
  });

  it('never throws for a job (reportError), and still asks for the read after a failed audit', async () => {
    const reportError = vi.fn();
    const reading = { decide: vi.fn(), requested: vi.fn(async () => Promise.reject(new Error('queue down'))) };
    await afterReceiptReady({ reading, reportError }, receipt, at, async () => Promise.reject(new Error('audit down')));
    expect(reportError).toHaveBeenCalledTimes(2);
    expect(reading.requested).toHaveBeenCalledOnce();
  });
});
