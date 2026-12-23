import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ADMIN, get, harness, json, operator, passwordSignIn, person, post, read, stepUp, withSession, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-2258 (epic MUT-2250, ADR-661): the review desk's routes. The reviewer's are 404 unless `review_desk` is on for him
 * (here: his grant, given with the role) and the item is his; the operator's sit behind operatorGate (writes step up);
 * the agents' behind the admin token. The reviewer never sees the ticket key.
 */
const admin = (h: Harness, path: string, body?: unknown, method = 'POST') => h.app.request(path, body === undefined ? { headers: ADMIN } : json(body, ADMIN, method));
const del = (h: Harness, path: string, token: string) => h.app.request(path, { method: 'DELETE', headers: withSession(token) });
const put = (h: Harness, path: string, token: string, body: unknown = {}) => h.app.request(path, json(body, withSession(token), 'PUT'));

async function setup() {
  const h = harness({ websiteOrigin: 'https://site.example' });
  const op = await operator(h);
  expect((await stepUp(h, op.token, op.auth)).status).toBe(200);
  const rev = await person(h);
  const revToken = await passwordSignIn(h, rev.email, rev.password);
  const stranger = await person(h);
  const strangerToken = await passwordSignIn(h, stranger.email, stranger.password);
  return { h, op, rev, revToken, stranger, strangerToken };
}

const QUESTION = { kind: 'question', title: { he: 'פיקדון', en: 'Refundable deposit' }, body: { en: 'Is a refundable deposit income?' }, options: [{ key: 'yes', label: { en: 'Yes' } }, { key: 'no', label: { en: 'No' } }], ticketKey: 'MUT-2247', contextUrl: 'https://site.example/help/deposits' };

describe('review desk routes (MUT-2258)', () => {
  it('is 404 for everyone until the operator makes a reviewer; then /v1/me names his open count', async () => {
    const { h, op, rev, revToken, strangerToken } = await setup();
    expect((await get(h, '/v1/reviews', revToken)).status).toBe(404);
    expect((await get(h, '/v1/operator/reviews', strangerToken)).status).toBe(404);
    expect((await admin(h, '/admin/v1/reviews', QUESTION)).status).toBe(409);
    expect((await put(h, `/v1/operator/reviewers/${rev.id}`, op.token)).status).toBe(204);
    expect((await put(h, `/v1/operator/reviewers/${randomUUID()}`, op.token)).status).toBe(404);
    expect((await read(await get(h, '/v1/me', revToken))).reviewer).toEqual({ open: 0 });
    expect((await read(await get(h, '/v1/me', strangerToken))).reviewer).toBeUndefined();
    const created = await admin(h, '/admin/v1/reviews', QUESTION);
    expect(created.status).toBe(201);
    expect((await read(await get(h, '/v1/me', revToken))).reviewer).toEqual({ open: 1 });
    const roster = await read(await get(h, '/v1/operator/reviewers', op.token));
    expect(roster.reviewers).toEqual([expect.objectContaining({ userId: rev.id, open: 1, profile: null })]);
  });

  it('the reviewer answers his item; the ticket key never reaches him; a stranger gets 404', async () => {
    const { h, op, rev, revToken, strangerToken } = await setup();
    await put(h, `/v1/operator/reviewers/${rev.id}`, op.token);
    const item = await read(await post(h, '/v1/operator/reviews', op.token, QUESTION));
    expect(item).toMatchObject({ ticketKey: 'MUT-2247', status: 'open', reviewerUserId: rev.id, createdVia: 'operator' });
    const list = await read(await get(h, '/v1/reviews', revToken));
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([item.id]);
    const detail = await read(await get(h, `/v1/reviews/${item.id}`, revToken));
    expect(JSON.stringify(detail)).not.toContain('MUT-2247');
    expect(detail).not.toHaveProperty('ticketKey');
    expect((await get(h, `/v1/reviews/${item.id}`, strangerToken)).status).toBe(404);
    const versionId = detail.versions[0].id;
    const answered = await post(h, `/v1/reviews/${item.id}/decisions`, revToken, { versionId, outcome: 'answered', optionKey: 'no', text: 'Only when kept' });
    expect(answered.status).toBe(201);
    const body = await read(answered);
    expect(body.decision).toMatchObject({ outcome: 'answered', source: 'reviewer', optionKey: 'no', versionN: 1, withdrawn: false });
    expect(body.item.status).toBe('answered');
    const again = await post(h, `/v1/reviews/${item.id}/decisions`, revToken, { versionId, outcome: 'answered', text: 'x' });
    expect((await read(again)).error.code).toBe('REVIEW_ALREADY_DECIDED');
    expect((await read(await get(h, '/v1/reviews?status=done', revToken))).items).toHaveLength(1);
    const undo = await del(h, `/v1/reviews/${item.id}/decisions/${body.decision.id}`, revToken);
    expect(undo.status).toBe(200);
    expect((await read(undo)).status).toBe('open');
    expect((await post(h, `/v1/reviews/${item.id}/seen`, revToken)).status).toBe(204);
    const note = await post(h, `/v1/reviews/${item.id}/notes`, revToken, { body: 'Which year?' });
    expect((await read(note))).toMatchObject({ from: 'reviewer', mine: true, body: 'Which year?' });
  });

  it('refuses customer data and foreign links; approval needs his name; a new version makes the old one stale', async () => {
    const { h, op, rev, revToken } = await setup();
    await put(h, `/v1/operator/reviewers/${rev.id}`, op.token);
    const leak = await read(await admin(h, '/admin/v1/reviews', { ...QUESTION, body: { en: 'Call 050-1234567' } }));
    expect(leak.error).toMatchObject({ code: 'REVIEW_PERSONAL_DATA', details: { field: 'body.en', kind: 'phone' } });
    expect((await admin(h, '/admin/v1/reviews', { ...QUESTION, contextUrl: 'https://example.com/x' })).status).toBe(422);
    const page = await read(await admin(h, '/admin/v1/reviews', { kind: 'content', contentKind: 'help_page', title: { en: 'Allocation number' }, body: { en: 'v1' }, contextUrl: 'https://www.site.example/help/allocation-number' }));
    expect(page.createdVia).toBe('agent');
    const v1 = page.versions[0].id;
    expect((await read(await post(h, `/v1/reviews/${page.id}/decisions`, revToken, { versionId: v1, outcome: 'approved' }))).error.code).toBe('REVIEWER_NAME_REQUIRED');
    expect((await post(h, `/v1/reviews/${page.id}/decisions`, revToken, { versionId: v1, outcome: 'changes_asked', text: 'Say 18%' })).status).toBe(201);
    const v2 = await read(await admin(h, `/admin/v1/reviews/${page.id}/versions`, { body: { en: 'v2' }, whatChanged: { en: 'VAT' } }));
    expect(v2.status).toBe('open');
    expect((await read(await post(h, `/v1/reviews/${page.id}/decisions`, revToken, { versionId: v1, outcome: 'approved' }))).error.code).toBe('REVIEW_VERSION_STALE');
    const profile = await put(h, '/v1/reviews/me/profile', revToken, { names: { he: 'סאמר חורי', en: 'Samer Khoury' }, titles: { en: 'CPA' } });
    expect((await read(profile)).profile).toMatchObject({ names: { en: 'Samer Khoury' }, titles: { en: 'CPA' } });
    const approved = await read(await post(h, `/v1/reviews/${page.id}/decisions`, revToken, { versionId: v2.versions[1].id, outcome: 'approved' }));
    expect(approved.decision.reviewer).toEqual({ names: { he: 'סאמר חורי', en: 'Samer Khoury' }, titles: { en: 'CPA' } });
    const exported = await read(await admin(h, `/admin/v1/reviews/approved?since=${encodeURIComponent('2000-01-01T00:00:00.000Z')}`));
    expect(exported.items).toEqual([expect.objectContaining({ itemId: page.id, versionN: 2, versionHash: v2.versions[1].contentHash, decisionId: approved.decision.id, reviewer: approved.decision.reviewer })]);
  });

  it('a meeting answer waits for Confirm; operator writes need the step-up; removing the role hides his items', async () => {
    const { h, op, rev, revToken } = await setup();
    await put(h, `/v1/operator/reviewers/${rev.id}`, op.token);
    const item = await read(await post(h, '/v1/operator/reviews', op.token, QUESTION));
    const versionId = item.versions[0].id;
    const meeting = await read(await post(h, `/v1/operator/reviews/${item.id}/meeting-answer`, op.token, { versionId, optionKey: 'yes', text: 'As said', saidOn: '2026-12-21' }));
    expect(meeting.status).toBe('to_confirm');
    expect((await read(await get(h, '/v1/reviews', revToken))).items[0].status).toBe('to_confirm');
    const confirmed = await read(await post(h, `/v1/reviews/${item.id}/decisions`, revToken, { versionId, outcome: 'confirmed' }));
    expect(confirmed.decision).toMatchObject({ outcome: 'confirmed', optionKey: 'yes', text: 'As said' });
    // An operator signed in with the password only (no passkey step-up): every write is refused (operatorGate), reads are not.
    const other = await operator(h);
    const fresh = { token: await passwordSignIn(h, other.email, other.password) };
    expect((await get(h, '/v1/operator/reviews', fresh.token)).status).toBe(200);
    expect(await read(await get(h, '/v1/operator/reviews', fresh.token))).toMatchObject({ stepUpUntil: null });
    for (const res of [
      await post(h, '/v1/operator/reviews', fresh.token, QUESTION),
      await post(h, `/v1/operator/reviews/${item.id}/versions`, fresh.token, { body: { he: 'v2' }, whatChanged: { he: 'x' } }),
      await post(h, `/v1/operator/reviews/${item.id}/meeting-answer`, fresh.token, { versionId, optionKey: 'yes', saidOn: '2026-12-21' }),
      await post(h, `/v1/operator/reviews/${item.id}/close`, fresh.token),
      await post(h, `/v1/operator/reviews/${item.id}/notes`, fresh.token, { body: 'A note' }),
      await put(h, `/v1/operator/reviewers/${rev.id}`, fresh.token),
    ]) {
      expect(res.status).toBe(403);
      expect(await read(res)).toMatchObject({ error: { code: 'RECENT_SIGN_IN_REQUIRED' } });
    }
    expect(await read(await get(h, '/v1/operator/reviewers', op.token))).toMatchObject({ stepUpUntil: expect.any(String) });
    expect((await post(h, `/v1/operator/reviews/${item.id}/close`, op.token)).status).toBe(200);
    expect((await read(await post(h, `/v1/reviews/${item.id}/notes`, revToken, { body: 'x' }))).error.code).toBe('REVIEW_CLOSED');
    expect((await del(h, `/v1/operator/reviewers/${rev.id}`, op.token)).status).toBe(204);
    expect((await get(h, `/v1/reviews/${item.id}`, revToken)).status).toBe(404);
  });
});
