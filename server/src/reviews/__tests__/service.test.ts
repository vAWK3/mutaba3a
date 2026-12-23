import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { REVIEW_POLICY } from '../../support/kinds/review.js';
import { contextHostsOf, WITHDRAW_WINDOW_MS } from '../rules.js';
import { addNote, addVersion, closeReview, createReview, decideAsReviewer, markSeen, putReviewerProfile, recordMeetingAnswer, sendDraft, setReviewerRole, withdrawDecision } from '../service.js';

/** MUT-2257 AC4-AC8: the review desk's rules over the memory store. */
async function setup() {
  const store = new MemoryLedgerStore();
  let clock = new Date(Date.UTC(2026, 11, 18, 9, 0));
  const deps = { store, now: () => clock, contextHosts: contextHostsOf('https://site.example') };
  const tick = (ms: number) => (clock = new Date(clock.getTime() + ms));
  const person = async (name: string) =>
    (await store.users.create({ email: `${name}-${Math.random().toString(36).slice(2, 8)}@review.test`, displayName: name, passwordHash: null, locale: 'he', personal: { name: 'Personal', slug: `p-${Math.random().toString(36).slice(2, 10)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: clock })).user.id;
  const operator = await person('Basel');
  const reviewer = await person('Samer');
  const other = await person('Rana');
  expect(await setReviewerRole(deps, { userId: reviewer, on: true, operatorUserId: operator })).toBe(true);
  const op = { kind: 'operator' as const, userId: operator };
  const question = async () => {
    const r = await createReview(deps, { kind: 'question', title: { he: 'פיקדון', en: 'Refundable deposit' }, body: { en: 'Is a refundable deposit income?' }, options: [{ key: 'yes', label: { en: 'Yes' } }, { key: 'no', label: { en: 'No' } }], reviewerUserId: reviewer, via: 'operator', ticketKey: 'MUT-2247' }, op);
    if (!r.ok) throw new Error(r.refusal.refused);
    return r.state;
  };
  const page = async () => {
    const r = await createReview(deps, { kind: 'content', contentKind: 'help_page', title: { en: 'Allocation number' }, body: { en: 'v1 text' }, contextUrl: 'https://site.example/help/allocation-number', reviewerUserId: reviewer, via: 'agent' }, { kind: 'admin_token', userId: null });
    if (!r.ok) throw new Error(r.refusal.refused);
    return r.state;
  };
  return { store, deps, tick, operator, reviewer, other, op, question, page };
}

describe('review desk service (MUT-2257)', () => {
  it('grants the role with the review_desk feature, and removes both', async () => {
    const { store, deps, reviewer, operator } = await setup();
    expect(await store.reviewDesk.reviewerAt(reviewer)).not.toBeNull();
    expect(await store.features.activeFor(reviewer)).toContain('review_desk');
    await setReviewerRole(deps, { userId: reviewer, on: false, operatorUserId: operator });
    expect(await store.reviewDesk.reviewerAt(reviewer)).toBeNull();
    expect(await store.features.activeFor(reviewer)).not.toContain('review_desk');
    expect(await setReviewerRole(deps, { userId: '00000000-0000-4000-8000-000000000000', on: true, operatorUserId: operator })).toBe(false);
  });

  it('files an item only for a reviewer, and refuses customer data (409 REVIEW_PERSONAL_DATA) and foreign links', async () => {
    const { deps, other, reviewer, op } = await setup();
    const base = { kind: 'question' as const, title: { en: 'Q' }, body: { en: 'B' }, via: 'operator' as const };
    expect(await createReview(deps, { ...base, reviewerUserId: other }, op)).toEqual({ ok: false, refusal: { refused: 'REVIEWER_NOT_FOUND' } });
    expect(await createReview(deps, { ...base, body: { en: 'Customer 050-1234567' }, reviewerUserId: reviewer }, op)).toEqual({ ok: false, refusal: { refused: 'REVIEW_PERSONAL_DATA', details: { field: 'body.en', kind: 'phone' } } });
    const filed = await createReview(deps, { ...base, files: [{ name: 'id 123456782.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'a'.repeat(64), storageKey: null }], reviewerUserId: reviewer }, op);
    expect(filed.ok ? null : filed.refusal).toEqual({ refused: 'REVIEW_PERSONAL_DATA', details: { field: 'files[0].name', kind: 'israeli_id' } });
    const link = await createReview(deps, { ...base, contextUrl: 'https://evil.example/help', reviewerUserId: reviewer }, op);
    expect(link.ok ? null : link.refusal.refused).toBe('REVIEW_INVALID');
    const one = await createReview(deps, { ...base, options: [{ key: 'a', label: { en: 'A' } }], reviewerUserId: reviewer }, op);
    expect(one.ok ? null : one.refusal.details).toEqual({ field: 'options', reason: 'count' });
  });

  it('answers a question with an offered option, once; the record has who and when', async () => {
    const { deps, reviewer, question, store } = await setup();
    const q = await question();
    const v1 = q.versions[0]!;
    expect(q.item.status).toBe('open');
    const bad = await decideAsReviewer(deps, q.item.id, { versionId: v1.id, outcome: 'answered', optionKey: 'maybe' }, reviewer);
    expect(bad.ok ? null : bad.refusal.details).toEqual({ field: 'optionKey', reason: 'not_offered' });
    const ok = await decideAsReviewer(deps, q.item.id, { versionId: v1.id, outcome: 'answered', optionKey: 'no', text: 'Only when kept' }, reviewer);
    expect(ok.ok && ok.state.item.status).toBe('answered');
    expect(ok.ok && ok.value).toMatchObject({ outcome: 'answered', source: 'reviewer', optionKey: 'no', reviewerUserId: reviewer, recordedByUserId: null });
    const again = await decideAsReviewer(deps, q.item.id, { versionId: v1.id, outcome: 'answered', text: 'x' }, reviewer);
    expect(again.ok ? null : again.refusal.refused).toBe('REVIEW_ALREADY_DECIDED');
    expect((await store.reviewDesk.eventsOf(q.item.id)).map((e) => e.action)).toEqual(['created', 'sent', 'decided']);
  });

  it('approval needs the consented name; it binds to the version; a new version reopens and the old one is stale', async () => {
    const { deps, reviewer, operator, op, page, tick } = await setup();
    const p = await page();
    const v1 = p.versions[0]!;
    const early = await decideAsReviewer(deps, p.item.id, { versionId: v1.id, outcome: 'approved' }, reviewer);
    expect(early.ok ? null : early.refusal.refused).toBe('REVIEWER_NAME_REQUIRED');
    const asked = await decideAsReviewer(deps, p.item.id, { versionId: v1.id, outcome: 'changes_asked', text: 'Say 18%' }, reviewer);
    expect(asked.ok && asked.state.item.status).toBe('changes_asked');
    tick(60_000);
    const v2 = await addVersion(deps, p.item.id, { body: { en: 'v2 text' }, whatChanged: { en: 'VAT rate' } }, op);
    if (!v2.ok) throw new Error(v2.refusal.refused);
    expect(v2.state.item.status).toBe('open');
    expect(v2.value).toMatchObject({ n: 2 });
    expect(v2.value.contentHash).not.toBe(v1.contentHash);
    const stale = await decideAsReviewer(deps, p.item.id, { versionId: v1.id, outcome: 'approved' }, reviewer);
    expect(stale.ok ? null : stale.refusal.refused).toBe('REVIEW_VERSION_STALE');
    const profile = await putReviewerProfile(deps, reviewer, { names: { he: 'סאמר חורי', en: 'Samer Khoury' }, titles: { he: 'רו"ח', en: 'CPA' } });
    expect(profile.ok && profile.profile.nameShownConsentedAt).not.toBeNull();
    const approved = await decideAsReviewer(deps, p.item.id, { versionId: v2.value.id, outcome: 'approved' }, reviewer);
    expect(approved.ok && approved.state.item.status).toBe('approved');
    expect(approved.ok && approved.value.reviewerPublic).toEqual({ names: { he: 'סאמר חורי', en: 'Samer Khoury' }, titles: { he: 'רו"ח', en: 'CPA' } });
    expect(approved.ok && approved.value.versionId).toBe(v2.value.id);
    void operator;
  });

  it('a meeting answer waits for the reviewer: confirm keeps it, correct replaces it, without a meeting answer both are refused', async () => {
    const { deps, reviewer, operator, question } = await setup();
    const q1 = await question();
    const v = q1.versions[0]!.id;
    const none = await decideAsReviewer(deps, q1.item.id, { versionId: v, outcome: 'confirmed' }, reviewer);
    expect(none.ok ? null : none.refusal.refused).toBe('REVIEW_NOT_MEETING');
    const noDay = await recordMeetingAnswer(deps, q1.item.id, { versionId: v, text: 'Yes', saidOn: '' }, operator);
    expect(noDay.ok ? null : noDay.refusal.details).toEqual({ field: 'saidOn', reason: 'required' });
    const rec = await recordMeetingAnswer(deps, q1.item.id, { versionId: v, optionKey: 'yes', text: 'As said', saidOn: '2026-12-21' }, operator);
    expect(rec.ok && rec.state.item.status).toBe('to_confirm');
    expect(rec.ok && rec.value).toMatchObject({ source: 'meeting', recordedByUserId: operator, reviewerUserId: reviewer, saidOn: '2026-12-21' });
    const answerInstead = await decideAsReviewer(deps, q1.item.id, { versionId: v, outcome: 'answered', text: 'x' }, reviewer);
    expect(answerInstead.ok ? null : answerInstead.refusal.refused).toBe('REVIEW_ALREADY_DECIDED');
    const confirmed = await decideAsReviewer(deps, q1.item.id, { versionId: v, outcome: 'confirmed' }, reviewer);
    expect(confirmed.ok && confirmed.value).toMatchObject({ outcome: 'confirmed', source: 'reviewer', optionKey: 'yes', text: 'As said' });
    expect(confirmed.ok && confirmed.state.item.status).toBe('answered');

    const q2 = await question();
    const v2 = q2.versions[0]!.id;
    await recordMeetingAnswer(deps, q2.item.id, { versionId: v2, text: 'Yes', saidOn: '2026-12-21' }, operator);
    const emptyCorrection = await decideAsReviewer(deps, q2.item.id, { versionId: v2, outcome: 'corrected' }, reviewer);
    expect(emptyCorrection.ok ? null : emptyCorrection.refusal.refused).toBe('REVIEW_INVALID');
    const corrected = await decideAsReviewer(deps, q2.item.id, { versionId: v2, outcome: 'corrected', optionKey: 'no', text: 'Only after 12 months' }, reviewer);
    expect(corrected.ok && corrected.state.decisions.map((d) => [d.source, d.outcome, d.text])).toEqual([
      ['meeting', 'answered', 'Yes'],
      ['reviewer', 'corrected', 'Only after 12 months'],
    ]);
  });

  it('withdraws the reviewer’s own decision within 10 seconds only; the decision stays on record', async () => {
    const { deps, reviewer, operator, question, tick, store } = await setup();
    const q = await question();
    const v = q.versions[0]!.id;
    const a = await decideAsReviewer(deps, q.item.id, { versionId: v, outcome: 'answered', optionKey: 'yes' }, reviewer);
    if (!a.ok) throw new Error(a.refusal.refused);
    expect((await withdrawDecision(deps, q.item.id, a.value.id, operator)).ok).toBe(false);
    tick(5_000);
    const w = await withdrawDecision(deps, q.item.id, a.value.id, reviewer);
    expect(w.ok && w.state.item.status).toBe('open');
    expect(w.ok && w.state.decisions).toHaveLength(1);
    expect(w.ok && w.state.decisions[0]!.withdrawnAt).not.toBeNull();
    const b = await decideAsReviewer(deps, q.item.id, { versionId: v, outcome: 'answered', optionKey: 'no' }, reviewer);
    if (!b.ok) throw new Error(b.refusal.refused);
    tick(WITHDRAW_WINDOW_MS + 1);
    const late = await withdrawDecision(deps, q.item.id, b.value.id, reviewer);
    expect(late.ok ? null : late.refusal.refused).toBe('REVIEW_WITHDRAW_EXPIRED');
    expect((await store.reviewDesk.eventsOf(q.item.id)).filter((e) => e.action === 'decision_withdrawn')).toHaveLength(1);
  });

  it('drafts, notes, close: a closed item takes no decision, note or version', async () => {
    const { deps, reviewer, op, store } = await setup();
    const r = await createReview(deps, { kind: 'question', title: { en: 'Q' }, body: { en: 'B' }, reviewerUserId: reviewer, via: 'operator', send: false }, op);
    if (!r.ok) throw new Error(r.refusal.refused);
    const id = r.state.item.id;
    const v = r.state.versions[0]!;
    expect(v.sentAt).toBeNull();
    const early = await decideAsReviewer(deps, id, { versionId: v.id, outcome: 'answered', text: 'x' }, reviewer);
    expect(early.ok ? null : early.refusal.refused).toBe('REVIEW_VERSION_STALE');
    expect((await sendDraft(deps, id, op)).ok).toBe(true);
    expect((await sendDraft(deps, id, op)).ok).toBe(false);
    const note = await addNote(deps, id, { body: 'Which year?', authorKind: 'reviewer', authorName: 'Samer' }, { kind: 'user', userId: reviewer });
    expect(note.ok && note.state.notes.map((n) => n.body)).toEqual(['Which year?']);
    const leak = await addNote(deps, id, { body: 'mail a@b.io', authorKind: 'operator', authorName: null }, op);
    expect(leak.ok ? null : leak.refusal.refused).toBe('REVIEW_PERSONAL_DATA');
    await markSeen(deps, id, reviewer);
    await markSeen(deps, id, reviewer);
    expect((await store.reviewDesk.eventsOf(id)).filter((e) => e.action === 'opened')).toHaveLength(1);
    const closed = await closeReview(deps, id, op);
    expect(closed.ok && closed.state.item.status).toBe('closed');
    expect((await decideAsReviewer(deps, id, { versionId: v.id, outcome: 'answered', text: 'x' }, reviewer)).ok).toBe(false);
    expect((await addNote(deps, id, { body: 'x', authorKind: 'reviewer', authorName: null }, { kind: 'user', userId: reviewer })).ok).toBe(false);
    expect((await addVersion(deps, id, { body: { en: 'x' }, whatChanged: { en: 'y' } }, op)).ok).toBe(false);
    expect((await closeReview(deps, id, op)).ok).toBe(false);
  });

  it('policy: the assigned reviewer while the role is set; everyone else 404; a closed item is read-only', async () => {
    const { deps, store, reviewer, other, operator, question } = await setup();
    const q = await question();
    expect(await REVIEW_POLICY.access(store, q.item, reviewer, new Date())).toEqual({ side: 'accountant', write: 'open' });
    expect(await REVIEW_POLICY.access(store, q.item, other, new Date())).toBeNull();
    expect(await REVIEW_POLICY.access(store, q.item, operator, new Date())).toBeNull();
    expect(await REVIEW_POLICY.access(store, { ...q.item, closedAt: new Date() }, reviewer, new Date())).toEqual({ side: 'accountant', write: 'ended' });
    await setReviewerRole(deps, { userId: reviewer, on: false, operatorUserId: operator });
    expect(await REVIEW_POLICY.access(store, q.item, reviewer, new Date())).toBeNull();
  });

  it('exports approved, not withdrawn, decisions with the consented public name', async () => {
    const { deps, store, reviewer, page, tick } = await setup();
    const since = deps.now();
    await putReviewerProfile(deps, reviewer, { names: { en: 'Samer Khoury' }, titles: null });
    const p1 = await page();
    const p2 = await page();
    const a1 = await decideAsReviewer(deps, p1.item.id, { versionId: p1.versions[0]!.id, outcome: 'approved' }, reviewer);
    const a2 = await decideAsReviewer(deps, p2.item.id, { versionId: p2.versions[0]!.id, outcome: 'approved' }, reviewer);
    if (!a1.ok || !a2.ok) throw new Error('approve');
    tick(1_000);
    await withdrawDecision(deps, p2.item.id, a2.value.id, reviewer);
    const rows = await store.reviewDesk.approvedSince({ since, limit: 10 });
    expect(rows.map((r) => [r.item.id, r.version.contentHash, r.decision.reviewerPublic])).toEqual([[p1.item.id, p1.versions[0]!.contentHash, { names: { en: 'Samer Khoury' }, titles: {} }]]);
  });
});
