import { describe, expect, it } from 'vitest';
import type { ExpenseReceiptRecord } from '../repositories/ports.js';
import { serializeExpenseReceipt } from '../serializers.js';

/** MUT-1075: a receipt tells how it arrived: `email` when it was filed from a forwarded email (MUT-1073), else `upload`. */
const record = (over: Partial<ExpenseReceiptRecord> = {}): ExpenseReceiptRecord =>
  ({
    id: '6c1f7f0e-3f55-4b5d-9a39-0b0f7a1d2c11',
    organizationId: '2f1d6f4e-0a52-4a0e-8d1d-3a2a8c4f9b10',
    expenseId: null,
    filename: 'invoice.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 4096,
    status: 'READY',
    filingStatus: 'TO_REVIEW',
    receivedOn: '2026-12-02',
    storageKey: 'k',
    uploadedByUserId: null,
    suggested: null,
    approved: null,
    approvedAt: null,
    approvedByUserId: null,
    version: 1,
    requestId: null,
    createdAt: new Date('2026-12-02T10:00:00.000Z'),
    completedAt: new Date('2026-12-02T10:00:05.000Z'),
    deletedAt: null,
    ...over,
  }) as ExpenseReceiptRecord;

describe('serializeExpenseReceipt source (MUT-1075)', () => {
  it('says email for a receipt filed from a forwarded email', () => {
    expect(serializeExpenseReceipt(record({ source: 'EMAIL', inboundEmailId: 'a0a0a0a0-0000-4000-8000-000000000001' })).source).toBe('email');
  });
  it('says upload for an upload and for a record that has no source (local mode)', () => {
    expect(serializeExpenseReceipt(record({ source: 'UPLOAD' })).source).toBe('upload');
    expect(serializeExpenseReceipt(record()).source).toBe('upload');
  });
});
