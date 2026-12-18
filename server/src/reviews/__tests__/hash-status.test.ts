import { describe, expect, it } from 'vitest';
import { contentHash } from '../hash.js';
import type { ReviewDecisionRecord, ReviewItemRecord, ReviewVersionRecord } from '../records.js';
import { latestSentVersion, statusOf } from '../status.js';

const at = (m: number) => new Date(Date.UTC(2026, 11, 18, 9, m));
const item: ReviewItemRecord = { id: 'i', kind: 'content', contentKind: 'help_page', title: { en: 't' }, contextUrl: null, ticketKey: null, options: [], status: 'open', reviewerUserId: 'r', createdVia: 'operator', createdAt: at(0), updatedAt: at(0), closedAt: null };
const v = (n: number, sent = true): ReviewVersionRecord => ({ id: `v${n}`, itemId: 'i', n, body: { en: `b${n}` }, whatChanged: null, files: [], contentHash: contentHash({ en: `b${n}` }, []), sentAt: sent ? at(n) : null, createdAt: at(n) });
const d = (id: string, versionId: string, outcome: ReviewDecisionRecord['outcome'], minute: number, over: Partial<ReviewDecisionRecord> = {}): ReviewDecisionRecord => ({ id, itemId: 'i', versionId, outcome, source: 'reviewer', optionKey: null, text: null, reviewerUserId: 'r', reviewerPublic: null, recordedByUserId: null, saidOn: null, createdAt: at(minute), withdrawnAt: null, ...over });

describe('contentHash (MUT-2257 AC3)', () => {
  it('is SHA-256 over the body and the files, stable in key and file order', () => {
    const a = contentHash({ he: 'א', en: 'a' }, [{ sha256: 'b'.repeat(64) }, { sha256: 'a'.repeat(64) }]);
    const b = contentHash({ en: 'a', he: 'א' }, [{ sha256: 'A'.repeat(64) }, { sha256: 'b'.repeat(64) }]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
  });
  it('changes with any change of text or files', () => {
    const base = contentHash({ en: 'a' }, []);
    expect(contentHash({ en: 'a ' }, [])).not.toBe(base);
    expect(contentHash({ en: 'a', ar: 'a' }, [])).not.toBe(base);
    expect(contentHash({ en: 'a' }, [{ sha256: 'c'.repeat(64) }])).not.toBe(base);
  });
});

describe('statusOf (MUT-2257 AC4)', () => {
  it('open with no decision; the latest live decision on the latest sent version decides', () => {
    expect(statusOf({ item, versions: [v(1)], decisions: [] })).toBe('open');
    expect(statusOf({ item, versions: [v(1)], decisions: [d('a', 'v1', 'changes_asked', 5)] })).toBe('changes_asked');
    expect(statusOf({ item, versions: [v(1)], decisions: [d('a', 'v1', 'approved', 5)] })).toBe('approved');
  });
  it('approving version 1 never approves version 2: a new version reopens', () => {
    expect(statusOf({ item, versions: [v(1), v(2)], decisions: [d('a', 'v1', 'approved', 5)] })).toBe('open');
  });
  it('a draft version does not count until it is sent', () => {
    expect(latestSentVersion([v(1), v(2, false)])?.n).toBe(1);
    expect(statusOf({ item, versions: [v(1), v(2, false)], decisions: [d('a', 'v1', 'approved', 5)] })).toBe('approved');
  });
  it('a meeting answer is to_confirm until the reviewer confirms or corrects it', () => {
    const meeting = d('m', 'v1', 'answered', 5, { source: 'meeting', reviewerUserId: 'r', recordedByUserId: 'op', saidOn: '2026-12-21' });
    expect(statusOf({ item, versions: [v(1)], decisions: [meeting] })).toBe('to_confirm');
    expect(statusOf({ item, versions: [v(1)], decisions: [meeting, d('c', 'v1', 'confirmed', 6)] })).toBe('answered');
    expect(statusOf({ item, versions: [v(1)], decisions: [meeting, d('c', 'v1', 'corrected', 6)] })).toBe('answered');
  });
  it('ignores a withdrawn decision, and closed wins', () => {
    expect(statusOf({ item, versions: [v(1)], decisions: [d('a', 'v1', 'approved', 5, { withdrawnAt: at(6) })] })).toBe('open');
    expect(statusOf({ item: { ...item, closedAt: at(9) }, versions: [v(1)], decisions: [] })).toBe('closed');
  });
});
