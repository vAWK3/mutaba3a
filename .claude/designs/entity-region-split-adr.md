# ADR drafts: who sells to Israeli clients, and an Israeli data region (2026-12-03)

**Not yet in DECISIONS.md.** Two provisional ADRs. They get numbers when merged; ADR-380 and above are claimed by several open branches. Basel's statements are recorded as he gave them. The accountant's and lawyer's confirmations are listed as open points.

Origin: on 2026-12-03 Basel planned **Sondok** (صندوق), a new Barmajiyat ordering/POS product for restaurants and dry cleaners that runs on MTB3A for tax documents. That planning surfaced both decisions; they apply to MTB3A as a whole, not only to Sondok. Background research: `~/Work/Barmajiyat/pos-research/cash-register-research.md` (outside this repo).

Tickets: entity split under MUT-700; data region in its own epic (see "Tickets" at the end).

---

## ADR-xxx (entity split): Narabnd Studio Ltd Sells to Israeli Clients on Barmajiyat's Behalf; Barmajiyat Ltd Sells to Everyone Else (MUT-700; amends ADR-286 decisions 1–3 and ADR-288's seller)

**Status:** Proposed (Basel's direction, 2026-12-03). Accept after the accountant and the lawyer answer the open points.

**Context:**
- Under ADR-286, **Barmajiyat Ltd (UK)** owns the IP and is the seller of record for every subscription, Israel included, on Stripe. **Narabnd Studio Ltd (IL, ח.פ. 517108775)** is the Tax Authority software house, the Open API/SHAAM organization and the signer.
- Under ADR-288, subscriptions record `seller` (default `barmajiyat`), and an Israeli billing address adds 18% VAT. That made Barmajiyat need an Israeli VAT file (MUT-749).
- Basel, 2026-12-03: **Narabnd Studio Ltd sells to Israeli clients, acting on behalf of Barmajiyat UK; Barmajiyat UK sells to international clients.** The same split follows the data region (ADR-yyy below): Israeli businesses, Israeli company, Israeli data.
- **History.** MUT-700's structure memo of 2026-11-22 (comment 13472) recommended almost this split: Narabnd sells to Israeli customers with 18% VAT through an Israeli processor (Cardcom, Tranzila, Grow or similar), and Barmajiyat is the licensed distributor abroad on Stripe. In that memo Narabnd also owned the IP. ADR-286 (2026-11-26) replaced it with Barmajiyat selling everywhere. This ADR goes back to the split for selling and keeps ADR-286's ownership: Barmajiyat keeps the IP.
- **Terms drafts already exist for the split:** branch `claude/mut-700-narabnd-terms-984b10` (local, not pushed; commits `d39bff3d`, `1322f410`, `7ad100c3`) has a new §1 "Who you contract with" (Israel → Narabnd, abroad → Barmajiyat, chosen by the country given at sign-up), per-seller §4 Fees and §13 Law, and a matching privacy draft. Its wording that "Narabnd owns MTB3A and licenses Barmajiyat" must flip to Barmajiyat owning it.

**Decision:**
1. **Seller by the customer's country.** Israeli customers (an Israeli billing address, the same test ADR-288 uses for VAT) buy from **Narabnd Studio Ltd**. Everyone else buys from **Barmajiyat Ltd**. The seller is chosen when the subscription starts and recorded in `seller` (`narabnd` | `barmajiyat`). A customer who moves keeps the subscription's seller until it is renewed or changed. Whether a move also changes the seller is an open point.
2. **IP and roles otherwise unchanged.** Barmajiyat Ltd keeps the IP and code. Narabnd stays the software house, the Open API organization and the signer (ADR-286 decisions 1 and 4). The companies hold these roles, not Basel personally; but he is Barmajiyat's sole director (none in France or Israel), Narabnd's named signatory on the Tax Authority forms, the agreement and the confidentiality list, and the only person with access to the SHAAM secrets (legal review 2026-12-03). Whether he is Narabnd's sole director is not confirmed.
3. **"On behalf of".** Narabnd sells to Israeli clients under its licence from Barmajiyat. Whether that makes Narabnd a **reseller** (principal: it invoices the client and pays Barmajiyat a fee) or an **agent** (Barmajiyat stays the principal and Narabnd collects for it) is the accountant's answer. It decides who issues the Israeli tax document to the subscriber, who charges the VAT, and how the cost + 5% licence of ADR-286 decision 5 changes.
4. **Israeli tax documents to subscribers.** The seller of record issues an Israeli tax invoice-receipt through MTB3A for each payment, with an allocation number where the threshold applies. If Narabnd is the reseller, that is Narabnd. A payment provider's own invoice is never the tax document (unchanged from ADR-286 decision 3).
5. **Collecting Israeli payments: open.** Stripe does not onboard Israeli companies (ADR-286, still to verify). Two ways:
   - (a) Narabnd collects through an Israeli payment provider, behind ADR-288's provider-neutral port: a second `BillingProvider`, chosen by seller.
   - (b) Barmajiyat's Stripe collects as agent for Narabnd, if the accountant accepts it.
   The ADR stays Proposed until one is picked. ADR-286 rejected the Narabnd-as-seller version partly because it needs an Israeli provider; this ADR accepts that cost if (b) is not allowed.
6. **Configuration, not code.** Each seller's legal name, number, address, VAT status and provider are configuration, keyed by seller, like ADR-286 decision 7. Billing code reads the seller; it never names a company.
7. **Terms.** Israeli customers' contract party is Narabnd Studio Ltd, everyone else's Barmajiyat Ltd. Start from the MUT-700 terms branch (see History), with ownership flipped to Barmajiyat. The lawyer settles one text with two parties or two texts. Sign-up asks no country today (the only stored country is the Stripe billing address), so choosing the party needs a country before checkout. ADR-288's billing address may be enough.

**Consequences:**
- **MUT-749** (Barmajiyat's Israeli VAT file) is **on hold**: if Barmajiyat no longer sells in Israel, it may not need one. The accountant decides.
- **MUT-750 / ADR-290** (Israeli VAT at checkout) moves to the Narabnd seller. The VAT rate stays one configuration value.
- **ADR-288:** `seller` gains `narabnd`. Plan checkout for an Israeli address uses the Narabnd seller and, under 5(a), the Israeli provider.
- **Sondok** sells under the same split: a Barmajiyat product, sold in Israel by Narabnd.
- Transfer pricing and the licence (MUT-748) are re-done for a reselling Narabnd.

**Open points (accountant or lawyer):**
- Reseller or agent; who issues the subscriber's tax document; VAT between the companies.
- Whether Barmajiyat Ltd still needs an Israeli VAT file once it sells only abroad, given ADR-286's view that it is an Israeli tax resident.
- Whether Barmajiyat's Stripe may collect for Narabnd (5b).
- Whether a customer who moves country changes seller at renewal.
- One set of terms or two; Narabnd's role in the privacy notice (controller or processor for issued documents).

**Alternatives rejected:**
- Keep ADR-286 (Barmajiyat sells everywhere): Basel's direction is that Israeli clients buy from the Israeli company.
- Narabnd sells everywhere: puts international customers on an Israeli company with no reason to.

**Overrides (log):** ADR-286 decision 1 (seller of record for Israel), decision 3 (who issues subscribers' Israeli documents), consequence on MUT-749; ADR-288 decision 1's `seller` default for Israeli addresses.

---

## ADR-yyy (data region): Israeli Businesses Can Keep Their Data in Israel (GCP me-west1); Everyone Else Stays in europe-west1 (new epic; amends ADR-232's MUT-523 amendment and ADR-024's residency line)

**Status:** Proposed (Basel's decision, 2026-12-03). Accept after the compliance check in "Open points" answers whether the Israeli rule needs a region or only a copy.

**Context:**
- MTB3A moved from me-west1 to **europe-west1** (Belgium) on 2026-10-30 for cost (MUT-487, MUT-523, ADR-232 amendment). Residency means "in the project's one named region", recorded in `config/gcp.json`. The privacy policy names Belgium.
- Israeli bookkeeping rules may require books to be kept in Israel unless the Tax Authority grants a relief (הקלה). The Sondok research flagged this on 2026-12-03 as a launch gate for issuing Israeli documents; MTB3A's legal drafts already carry a TODO on it. MUT-700's 2026-11-22 structure memo already proposed "keep a copy in Israel (Google Cloud Tel Aviv) for Instruction 25(f)" (not checked against the source here).
- Basel, 2026-12-03: **Israeli businesses can choose to keep their data in Israel, on GCP me-west1 (Tel Aviv). Other customers stay outside Israel.**
- **What the rules say** (Sondok research, 2026-12-03, `~/Work/Barmajiyat/pos-research/cash-register-research.md` §1.4 and §2.6; read on Nevo, a copy of the official text, so the accountant must confirm):
  - הוראות מס הכנסה (ניהול פנקסי חשבונות) **§25(א):** a business with Israeli income keeps its books at its address or at any other place **in Israel** (or the Area) that it notified its assessing officer of in writing.
  - **§25(ו):** a backup in the first week of every quarter, kept at a notified place **different from where the books are held**, and also only in Israel or the Area.
  - So europe-west1 needs a relief per business (§3, or possibly Ordinance §130(א)(2), unverified). **me-west1 plus each business's written notice should meet §25(א) with no relief.**
  - A copy in Israel alone does not meet §25(א), because the books themselves would still be abroad. That weakens the copy-only alternative.
  - The rules say nothing about administering from abroad. Nothing found forbids it, as long as the books can be printed and shown on demand (§25(ו)(3)).
- **me-west1 availability, confirmed on Google's location pages:** Cloud SQL for PostgreSQL, Cloud Run and Cloud KMS (with HSM). Assured Workloads' "Israel Data Boundary" also lists Cloud Storage, Secret Manager, Artifact Registry, Cloud Scheduler and Cloud Tasks; their own location pages were not checked.

**Decision:**
1. **Two regions, two stacks.**
   - The international stack stays `mtb3a-production` in europe-west1.
   - A new Israeli stack runs in me-west1 in its own project (working name `mtb3a-production-il`), keeping ADR-232's rule of one project, one named region.
   - Each stack has its own Cloud Run API, Cloud SQL, storage buckets, backups and point-in-time recovery, and Secret Manager. Backups never leave their region.
   - **Israeli backups meet §25(ו):** a quarterly (or more frequent) backup of documents and data at a second place in Israel, different from the database. Whether another zone of me-west1 counts as a "different place" is untested. If the accountant says no, use a second provider in Israel (AWS il-central-1, not yet checked) or a copy the business keeps itself.
   - Issued-document PDFs, the uniform file and backups stay in the Israeli stack. Sentry, Resend, Stripe and PostHog stay where they are: they hold no books.
   - `config/gcp.json` gains a map of regions; deploy and release tooling deploy each stack from it. `guard_region_release` checks each one.
2. **An account lives in one region.** v1: a person's account and all its profiles live in one region, chosen at sign-up. A person who needs one Israeli and one foreign business uses two accounts until per-profile regions are worth building (open point).
3. **Choosing.** At sign-up, an account whose first business is Israeli (an Israeli dealer type or an Israeli address) defaults to Israel; anyone can choose either region. If the compliance check finds the rule applies, Israeli issuing (305/320/330/400 with an Israeli issuer) is offered only in the Israeli region, and the choice stops being free for Israeli issuers. The sign-up screen and its copy are UX: wireframes go to Basel for approval.
4. **Global directory, regional data.** A small global directory maps sign-in identity to account id and region, and holds nothing financial. The portal, the phone app and MCP/OAuth clients sign in globally, then call their region's API host (working name `api.il.mtb3a.com` next to today's host).
5. **Across regions, calls, never copies.**
   - An accountant's desk (client books), Malafat delegation, partner referrals and the operator console reach another region by server-to-server calls. No financial record is copied between regions.
   - Stripe and other inbound webhooks are routed to the account's region through the directory.
6. **Telemetry and providers.** Sentry, PostHog, Resend and Vertex AI (EU) keep their current settings and are listed per region in the privacy notices. Whether any of them must change for Israeli data is part of the compliance check.
7. **Existing Israeli accounts** in europe-west1 can be moved to Israel by a per-account, restore-style move with a short read-only window. Offered, not forced, unless the compliance check says otherwise.
8. **The business's notice.** §25 makes the business, not Barmajiyat, notify its assessing officer where its books and backup are kept. An account in the Israeli region gets a ready-to-sign notice letter naming the system location and the backup location. An Israeli issuer that stays in europe-west1 is told it needs a relief.

**Consequences:**
- **Cost:** a second ZONAL `db-f1-micro` Cloud SQL measured about ₪26 a month in me-west1 (MUT-511, `INFRA.md`), plus a second Cloud Run, buckets and backups. The £25 budget is set per project.
- **Release and QA:** every API release goes to both stacks. Release-QA runs against one stack, the other gets a smoke check. The migrations must stay compatible across both.
- **Legal pages:** the privacy policy and terms name each region (ADR-xxx's two sellers line up with the two regions).
- **Sondok** inherits the region of the business's MTB3A account.

**Open points:**
- **Compliance check (MUT-1118, gates acceptance):** the research answers most of it (see Context); what's left is the accountant's confirmation (sheet question 5):
  - me-west1 plus the business's notice meets §25(א);
  - whether another zone in the same region is a "different place" for the §25(ו) backup;
  - remote administration from abroad;
  - which relief an Israeli issuer staying in europe-west1 needs (§3 or Ordinance §130), and who files it.
- Availability in me-west1 of the services not yet confirmed on their own location pages: Cloud Storage, Secret Manager, Cloud Scheduler, and the Vertex AI endpoint (or keep receipt AI on the EU endpoint if it holds no books).
- Per-account or per-profile regions.
- Does an accountant reading an Israeli client's books from the EU stack count as the books leaving Israel?

**Alternatives considered:**
- **Everything back to me-west1:** simplest, but undoes the 2026-10-30 cost decision and puts international customers' data in Israel.
- **Everything in europe-west1 with a Tax Authority relief:** no build, but depends on getting and keeping the relief.
- **A copy in me-west1 only:** weakened by the research. §25(א) is about where the books are kept, and a copy leaves them abroad. Kept only in case the accountant reads it differently.

**Overrides (log):** ADR-232's MUT-523 amendment ("`mtb3a-production` is in europe-west1" becomes "the international stack is"); ADR-024's residency line ("in the project's one named region" becomes "in the account's region").

---

## Tickets

Created 2026-12-03:
- **Entity split:** decision comment on MUT-700 (accountant questions, sheet v4). MUT-1125 covers collecting Israeli payments for Narabnd (epic MUT-566).
- **Data region:** epic **MUT-1117**:
  - MUT-1118, compliance check (gates the rest)
  - MUT-1119, the Israeli stack in me-west1
  - MUT-1120, directory and routing
  - MUT-1121, region choice at sign-up (UX, wireframes to Basel)
  - MUT-1122, across regions
  - MUT-1123, moving an account between regions
  - MUT-1124, privacy policy and terms per region and seller
