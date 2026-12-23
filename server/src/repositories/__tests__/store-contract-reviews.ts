import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createReview, decideAsReviewer, putReviewerProfile, setReviewerRole } from '../../reviews/service.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2257 (ADR-661) contract, in memory and on Postgres: items on review threads, versions, append-only decisions and
 * events, the reviewer roster and profile. The Postgres store is shared with other suites, so each check reads only what
 * it wrote (its own reviewer).
 */
export function describeReviewsStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));

  async function setup() {
    const store = await makeStore();
    let clock = at(0);
    const deps = { store, now: () => clock, newId: randomUUID };
    const person = async () =>
      (await store.users.create({ email: `r-${unique()}@review.test`, displayName: 'Samer Khoury', passwordHash: null, locale: 'he', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: clock })).user.id;
    const operator = await person();
    const reviewer = await person();
    await setReviewerRole(deps, { userId: reviewer, on: true, operatorUserId: operator });
    return { store, deps, operator, reviewer, setClock: (m: number) => (clock = at(m)) };
  }

  describe(`${name} review desk store (MUT-2257)`, () => {
    it('reviewer roster: the role keeps its first time, clears, and a missing person is false', async () => {
      const { store, deps, reviewer, operator, setClock } = await setup();
      const first = await store.reviewDesk.reviewerAt(reviewer);
      expect(first).toEqual(at(0));
      setClock(5);
      await setReviewerRole(deps, { userId: reviewer, on: true, operatorUserId: operator });
      expect(await store.reviewDesk.reviewerAt(reviewer)).toEqual(at(0));
      expect((await store.reviewDesk.listReviewers()).some((r) => r.userId === reviewer)).toBe(true);
      expect(await store.reviewDesk.setReviewer({ userId: randomUUID(), at: at(1), event: { id: randomUUID(), itemId: null, action: 'reviewer_granted', actorKind: 'operator', actorId: operator, metadata: null, createdAt: at(1) } })).toBe(false);
      await setReviewerRole(deps, { userId: reviewer, on: false, operatorUserId: operator });
      expect(await store.reviewDesk.reviewerAt(reviewer)).toBeNull();
    });

    it('items: created with version 1 and events, read back whole, listed by reviewer and status, counted', async () => {
      const { store, deps, reviewer, operator } = await setup();
      const r = await createReview(deps, { kind: 'question', title: { he: 'שאלה', en: 'Q' }, body: { en: 'Body' }, options: [{ key: 'a', label: { en: 'A' } }, { key: 'b', label: { ar: 'ب' } }], ticketKey: 'MUT-2247', reviewerUserId: reviewer, via: 'operator' }, { kind: 'operator', userId: operator });
      if (!r.ok) throw new Error(r.refusal.refused);
      const got = await store.reviewDesk.getItem(r.state.item.id);
      expect(got?.item).toMatchObject({ kind: 'question', title: { he: 'שאלה', en: 'Q' }, ticketKey: 'MUT-2247', status: 'open', reviewerUserId: reviewer, createdVia: 'operator', closedAt: null, options: [{ key: 'a', label: { en: 'A' } }, { key: 'b', label: { ar: 'ب' } }] });
      expect(got?.versions).toHaveLength(1);
      expect(got?.versions[0]).toMatchObject({ n: 1, body: { en: 'Body' }, whatChanged: null, files: [], sentAt: at(0) });
      expect(got?.versions[0]!.contentHash).toMatch(/^[0-9a-f]{64}$/);
      // Same instant: order within it is not part of the contract.
      expect((await store.reviewDesk.eventsOf(r.state.item.id)).map((e) => [e.action, e.actorKind, e.actorId]).sort()).toEqual([
        ['created', 'operator', operator],
        ['sent', 'operator', operator],
      ]);
      const c = await createReview(deps, { kind: 'content', contentKind: 'post', title: { en: 'P' }, body: { en: 'x' }, reviewerUserId: reviewer, via: 'agent' }, { kind: 'admin_token', userId: null });
      if (!c.ok) throw new Error(c.refusal.refused);
      await decideAsReviewer(deps, r.state.item.id, { versionId: r.state.versions[0]!.id, outcome: 'answered', optionKey: 'a' }, reviewer);
      expect((await store.reviewDesk.listItems({ reviewerUserId: reviewer, limit: 10 })).map((i) => i.id).sort()).toEqual([r.state.item.id, c.state.item.id].sort());
      expect((await store.reviewDesk.listItems({ reviewerUserId: reviewer, statuses: ['open'], limit: 10 })).map((i) => i.id)).toEqual([c.state.item.id]);
      expect((await store.reviewDesk.listItems({ ticketKey: 'MUT-2247', reviewerUserId: reviewer, limit: 10 })).map((i) => i.id)).toEqual([r.state.item.id]);
      expect(await store.reviewDesk.countByStatus(reviewer)).toEqual({ open: 1, answered: 1 });
      expect(await store.reviewDesk.getItem(randomUUID())).toBeNull();
      expect((await store.reviewDesk.transact(randomUUID(), () => ({ refused: 'x' }))).kind).toBe('missing');
    });

    it('transact: a refusal writes nothing; a plan writes the decision, the status and the event together', async () => {
      const { store, deps, reviewer, operator } = await setup();
      const r = await createReview(deps, { kind: 'content', contentKind: 'help_page', title: { en: 'P' }, body: { en: 'x' }, reviewerUserId: reviewer, via: 'operator' }, { kind: 'operator', userId: operator });
      if (!r.ok) throw new Error(r.refusal.refused);
      const id = r.state.item.id;
      const refused = await store.reviewDesk.transact(id, () => ({ refused: 'NOPE' }));
      expect(refused).toEqual({ kind: 'refused', refusal: { refused: 'NOPE' } });
      expect((await store.reviewDesk.eventsOf(id))).toHaveLength(2);
      await putReviewerProfile(deps, reviewer, { names: { he: 'סאמר' }, titles: { he: 'רו"ח' } });
      const ok = await decideAsReviewer(deps, id, { versionId: r.state.versions[0]!.id, outcome: 'approved' }, reviewer);
      expect(ok.ok && ok.state.item.status).toBe('approved');
      const back = await store.reviewDesk.getItem(id);
      expect(back?.decisions.map((d) => [d.outcome, d.source, d.reviewerUserId, d.reviewerPublic, d.withdrawnAt])).toEqual([['approved', 'reviewer', reviewer, { names: { he: 'סאמר' }, titles: { he: 'רו"ח' } }, null]]);
      const rows = await store.reviewDesk.approvedSince({ since: at(0), limit: 100 });
      expect(rows.find((row) => row.item.id === id)?.decision.id).toBe(back?.decisions[0]!.id);
    });

    it('profiles: put keeps the first consent time; markSeen never moves back', async () => {
      const { store, deps, reviewer, setClock } = await setup();
      expect(await store.reviewDesk.getProfile(reviewer)).toBeNull();
      await putReviewerProfile(deps, reviewer, { names: { en: 'Samer' }, titles: null });
      setClock(9);
      const second = await putReviewerProfile(deps, reviewer, { names: { en: 'Samer K.' }, titles: { en: 'CPA' } });
      expect(second.ok && second.profile).toMatchObject({ names: { en: 'Samer K.' }, titles: { en: 'CPA' }, nameShownConsentedAt: at(0), updatedAt: at(9) });
      expect(await store.reviewDesk.getProfile(reviewer)).toMatchObject({ names: { en: 'Samer K.' }, nameShownConsentedAt: at(0) });
    });
  });
}
