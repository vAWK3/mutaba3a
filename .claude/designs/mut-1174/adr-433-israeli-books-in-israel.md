# ADR-433 (draft): Production Moves to me-west1 Now; the Per-Customer Region Split Follows When International Accounts Need It (MUT-1174; amends ADR-232's MUT-523 amendment and ADR-024's residency line; sequences MUT-1117's "ADR-yyy (data region)")

**Status:** Amended by ADR-808 (Basel, 2026-12-29): only Israeli businesses move to Tel Aviv, everyone else stays in europe-west1; option A's all-at-once move is not to be run (MUT-2739). As recorded before: Accepted: Basel picked **A** on 2026-12-04 (Barmajiyat opens and owns the cloud accounts). Proposed by the epic-ops planner the same day. MUT-1119 built the stack's code; nothing is applied until MUT-1212.

Research and sources: `research.md` in this folder. Tickets and technical plans: `plan.md`.

## Context

- §25(א) of the bookkeeping instructions: an Israeli business keeps its books in Israel or the Area at a place it notified in writing. §25(ו): a quarterly backup at a notified place **different from where the books are**, also in Israel. A copy in Israel while the books stay abroad is weak (MUT-1118).
- Production is `mtb3a-production` in **europe-west1** since 2026-10-30 (MUT-487, MUT-523), moved there from me-west1 for cost. Every Israeli business's books and backups are in Belgium today.
- The Tax Authority registration (MUT-567) describes the system, and Basel's legal review (2026-12-03) found the location must be right before filing. MUT-1174 is Highest.
- MUT-1117 (Basel, 2026-12-03) set the long-term shape: Israeli businesses in me-west1, others outside Israel, two stacks, a global directory, an account in one region. That epic has 7 tickets (MUT-1118…1124), several of them large (directory and routing, sign-up choice with wireframes, cross-region accountant access, per-account moves, a phone release).
- Everything in the stack already follows `var.region`; me-west1 ran MTB3A until five weeks ago; the move tooling (`project-move.sh`) was built for a project-to-project, cross-region move and was used for exactly that.

## Options

| | A. Israel first: move all of production to me-west1 now; split later | B. Split now (MUT-1117 in full) before registering | C. Everything in me-west1 for good; drop the split |
|---|---|---|---|
| What | A new project `mtb3a-production-il` in me-west1 (the Israeli stack MUT-1119 names) receives the whole production by the MUT-487 cutover. `mtb3a-production` (europe-west1) is emptied after a 14-day overlap and kept as the future international stack | Two live stacks, global directory, routing in portal/phone/MCP/Malafat/webhooks, region choice at sign-up, cross-region accountant desk, per-account moves | As A, and MUT-1117 closes |
| Time to compliant | about 1–2 weeks of agent work, then one cutover | weeks to months (7 tickets, a phone release with a new floor, wireframes) | as A |
| Downtime | one write freeze, about 45–75 min (MUT-487 measured about 50 min at pilot size; cross-region restore adds a little) | per-account read-only windows, plus the same freeze for the first batch | as A |
| Cost a month | about the same as today: one stack, me-west1 prices roughly 10–25% above Belgium on SQL and storage (unverified; Cloud Run same tier) ≈ +₪5–10; Israeli second backup < $2; double for the 14-day overlap | two stacks: about +₪40–60, plus the second backup | as A |
| Latency | better for Israeli and Area users (Tel Aviv vs Belgium, about 50–60 ms less per round trip); worse for users in Europe by about the same | each user near their region | as A |
| Foreign customers | in Israel until phase 2 (told before the move) | stay in the EU | in Israel for good |
| Wasted work | none: phase 1 builds the Israeli stack the split needs; phase 2 reopens the EU project and moves foreign accounts out with MUT-1123's per-account move | none | drops MUT-1117 |
| Risk | one more cutover with proven tooling | many moving parts before registration; every release to two stacks from day one | marketing to customers abroad who don't want Israel |

**Recommendation: A.** It gets Israeli books and backups compliant on the shortest path with tooling that has already done this move, it costs about what production costs today, and every piece of it is phase 1 of MUT-1117 rather than a detour. The split stays the plan for international accounts; its trigger becomes "the first paying international customer, or before marketing abroad", or Basel's call.

## Decision (if A)

1. **One project, one region, again.** `mtb3a-production-il` in **me-west1** becomes `production` in `config/gcp.json`. ADR-232's rule stands. The Cloud SQL instance stays `db-f1-micro` `ZONAL` (ADR-233); MUT-512's triggers still decide HA. Backups and PITR stay as today, pinned to me-west1 (`backup_configuration.location = var.region`).
2. **New project, not a region change in place.** A region change in place means recreating every regional resource inside the live project with no clean rollback. A second project keeps europe-west1 untouched as the rollback target for 14 days (`project-move.sh` with `--from`/`--to` swapped) and later as the international stack (phase 2). The cost is the MUT-487 secret carry-over, which the tooling already does (state mv for generated secrets; values for the rest; the session pepper and OAuth key carried so nobody is signed out).
3. **The second Israeli location for backups: another provider in Israel.** Recommended: **AWS S3 in il-central-1 (Tel Aviv)**, with Object Lock.
   - A Cloud Run job in me-west1 runs **weekly**: a `pg_dump` of the database and a sync of the stored files (receipts, issued-document originals, attachments), each encrypted before it leaves GCP with an `age` public key. The private key is not in GCP or AWS; Basel keeps it (password manager plus a printed sealed copy), so neither provider alone can read a backup.
   - The job authenticates to AWS by web identity (the GCP service account's OIDC token → an AWS role that can only `PutObject` into that bucket). No long-lived AWS key.
   - Retention: the first-week-of-quarter export is kept 7 years (Object Lock, compliance mode); the weekly ones 5 weeks.
   - A quarterly restore drill restores the latest export into a throwaway Cloud SQL instance in me-west1 and checks counts and checksums; the result goes in `INFRA.md`.
   - Rejected for this role: another me-west1 zone (we can't name it as a different place in a notice); Oracle Jerusalem and Azure (a new vendor nobody runs, for no gain over AWS). The account owner (Narabnd or Barmajiyat) is Basel's.
4. **Processing that leaves Israel, kept and declared.**
   - **Receipt AI stays on Vertex `eu`**: Claude isn't offered in me-west1, and Google publishes no in-region processing guarantee there even for Gemini. It's a request and an answer about one receipt image, nothing stored there (Vertex request-response logging stays off; the plan's Terraform test asserts that no logging config is created). §25 is about where the books are kept, and they stay in me-west1. This is declared in the privacy policy and asked of the lawyer with MUT-732; if the answer is no, `receipt_ai_enabled` goes false for production and OCR-only (self-hosted, in me-west1) remains.
   - Transit (the Cloudflare front door, Resend for mails that carry documents) and telemetry without books (Sentry EU, PostHog EU) are unchanged and listed.
5. **The signing key is new.** KMS keys can't move. Terraform creates the HSM key in me-west1; `npm run signing:interim-cert` issues a new interim certificate for it at the cutover. PDFs already issued keep their embedded signature and chain and still verify. **The certifying authority's certificate is bought for the me-west1 key**, so that purchase waits for the move.
6. **The cutover reuses MUT-487's runbook** (DEPLOYMENT.md §6d, C1–C5) with `--from mtb3a-production --to mtb3a-production-il`: build the stack beside the old one, rehearse (login-only, measures the freeze), freeze writes, copy (Cloud SQL backup restored across regions; buckets copied with object paths unchanged; secrets carried), verify (row counts and per-table checksums; every stored object present and downloadable by signed URL), open, and turn the europe-west1 service into a forwarder. The Cloudflare front door's upstream moves to the new run.app host, so the phone and the portal need no release. Malafat's API-URL secret is repointed afterwards. Users get one email before the move with the date and the window.
7. **Rollback:** within 14 days, the same script reversed (another freeze and copy back). After 14 days the europe-west1 copy is deleted (Basel's yes), and rollback becomes "restore the latest backup into europe-west1".
8. **What the Tax Authority forms and the policy say after the move:** books in Google Cloud me-west1 (Tel Aviv, Israel); backups in Google Cloud me-west1 and a weekly encrypted copy in AWS il-central-1 (Tel Aviv, Israel); the receipt-reading service in the EU processes images without keeping them. The business's notice letter (decision 8 of the region-split draft) names the same two places.

## Consequences

- **Phase 2 (MUT-1117) changes order, not shape.** The Israeli stack exists first; the international stack is the old project reopened. The directory, routing and per-account moves are built when phase 2 starts. MUT-1119's scope is delivered by this plan.
- **Foreign accounts** (count unknown: PostHog has no GeoIP) are in Israel from the cutover until phase 2. They're told in the pre-move email, and the policy says it. Under B they are never moved.
- **Release tooling** goes on deploying one stack. `config/gcp.json` must carry two previous projects for a while (`malafat-production`'s forwarder until MUT-521, `mtb3a-production` until its overlap ends), so `legacyProject` becomes a list.
- **CMEK stays dropped** (ADR-230). The rule is about location, not keys; the cross-provider backup is encrypted by us anyway.
- **Cost** about +₪5–15 a month, plus a month of doubled stack during the overlap (about ₪30–50 once).
- **Registration:** MUT-567's form and MUT-732's policy name me-west1 and AWS il-central-1. MUT-1174 blocks MUT-567.

## Alternatives rejected

- **B (split now)**: right end state, wrong order. It puts a phone release, sign-up wireframes and cross-region access in front of registration for customers who are, as far as anyone knows, mostly Israeli or in the Area.
- **C (Israel for good)**: closes a door Basel opened on 2026-12-03 for no saving: A costs the same until phase 2 starts.
- **Copy-only (primary stays in Belgium, a replica in me-west1)**: §25(א) is about where the books are kept.
- **A relief (הקלה) per business**: each customer would have to file and keep it.
- **Region change in the same project**: no clean rollback; see decision 2.

## Overrides (log)

- ADR-232's MUT-523 amendment: "`mtb3a-production` is in europe-west1" becomes "production is `mtb3a-production-il` in me-west1; `mtb3a-production` is the emptied international stack".
- ADR-024's residency line: "in the project's one named region (europe-west1)" becomes "me-west1 (Tel Aviv), with a second backup copy at AWS il-central-1".
- ADR-232's MUT-523 reason (cost) no longer outweighs §25; the measured cost difference is small (MUT-511 measured me-west1 at about ₪26 a month for the database).
