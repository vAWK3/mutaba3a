# MUT-1068 spike: incoming mail for receipts@mtb3a.com and sender authentication

epic-ops builder (opus), 2026-12-02. Inputs: research.md §5, plan.md D1 to D3, code-today.md, Cloudflare, Resend and SES docs, RFC 6376, 7489, 8463, 8617.

**Verdict: GO** with Cloudflare Email Routing and an Email Worker.

- Manual forwards: GO.
- Gmail automatic forwards: GO on the rule below, pending one live sample.
- Outlook: rules set to **Forward** are manual forwards and file. **Redirect** rules are out of v1.
- iCloud automatic forwards: out of v1.

Prototype: `spike-1068/`. It is dependency-free node, and `node spike-1068/run.mjs` gives 31/31 passing. It checks the RFC 8463 DKIM vectors, the attribution rules over 22 synthetic fixtures, the Worker envelope signature, and the cost on our side at 25 MiB.

**What is proven and what isn't:**
- **Proven on paper and in code:** everything in the prototype.
- **Not proven live:** nothing has touched a real mailbox, the zone or a deploy (dispatch rule: no live mail accounts, no DNS, no install).
- **Still to prove:** the live test in §7 (Basel's inbox: `mut-1068-1202221741`). It closes AC2, AC8 and AC9 with real samples.

## 1. Acceptance criteria

| AC | Status | Where |
|---|---|---|
| 1. Provider and route picked, DNS change written (not applied) | Done | §2, §3 |
| 2. Proven on a test address: webhook carries raw email, attachments, auth results | **Paper + prototype; live pending §7.** Cloudflare's Worker gets raw MIME (`message.raw`), the envelope (`message.from` / `to`), and a first `Authentication-Results` with authserv-id `mx.cloudflare.net` [cf-handler]. | §2, §4 |
| 3. Size limits measured | Provider limit from the docs. Our side measured on synthetic 1, 14 and 25 MiB messages. | §5 |
| 4. Cost per 1,000; monthly at 100 and 1,000 paying users | Done | §6 |
| 5. Short ADR: provider, region, retention, forged From | Done, below. It goes into DECISIONS.md with MUT-1073 under the next free number; the latest is ADR-379. | §8 |
| 6. Candidates tried in order (Cloudflare, Resend, SES on paper) | On paper from the docs. Cloudflare and Resend were not tried live. | §2 |
| 7. Our DKIM / DMARC / ARC check agrees with the provider on every fixture | Prototype agrees on all 22 synthetic fixtures. Its DKIM also passes RFC 8463's independent ed25519 and RSA vectors. Production uses mailauth (D2); the rule is "both must say pass". | §4 |
| 8. Auto-forward rule proven or rejected, Gmail and Outlook | **Gmail: accepted (rule in §4.2), pending a live sample. Outlook redirect: rejected for v1. Outlook "Forward" rule: covered by the manual rule.** | §4 |
| 9. Anonymised .eml fixtures under `server/test/fixtures/inbound/` | **Synthetic only** (`spike-1068/fixtures/`, keys made per run). They are not in `server/test/fixtures/inbound/`: that folder is for real anonymised samples from §7, and synthetic ones must not pass for real. | §7 |
| 10. No production DNS change | Held. Nothing was applied. | §3 |

## 2. Provider

| | Cloudflare Email Routing + Worker | Resend Receiving | SES `eu-west-1` (paper) |
|---|---|---|---|
| What we get | Raw MIME stream, envelope MAIL FROM and RCPT TO, headers, `rawSize` | Metadata webhook. Then an API call for the content and a signed URL for the raw file. `authentication: {spf, dkim, dmarc}` [resend-get] | Raw to S3, SPF/DKIM/DMARC verdicts |
| Envelope MAIL FROM (needed for Gmail auto-forwards) | Yes, `message.from` | Only via the `return-path` header | Yes |
| ARC | Raw MIME, so we verify it ourselves | Raw file, so we verify it ourselves | Raw, so we verify it ourselves |
| SMTP-time policy | Refuses mail that fails both SPF and DKIM, or fails the sender's DMARC policy; refuses RBL-listed senders [cf-postmaster] | Unknown | Configurable |
| Size | 25 MiB per message, rejected above [cf-limits] | Not documented | 40 MB |
| Spam to a public address costs us | Nothing (free; rejected at SMTP or dropped in the Worker) | **Every received mail counts against the Resend quota we share with Malafat's sending** [resend-quota] | Per message |
| Footprint | The zone is already on Cloudflare (frontdoor stack, provider v5) | Already our sender | No AWS footprint |

**Pick: Cloudflare.** Reasons:
- It is the only candidate that hands the Worker the envelope sender directly. Gmail's forwarder identity lives there.
- It gives raw MIME with no second fetch.
- It refuses the worst mail at SMTP for free.
- It keeps public-address spam off the Resend quota that our password and recovery mail depends on.

**Resend is the fallback.** Its `authentication` object plus the raw download would work. What rules it out is the quota sharing.

**Region.** Cloudflare processes the mail in flight in its global network and stores nothing: the Worker streams it straight to Cloud Run. The raw .eml is stored only in our attachments bucket, in the API's region (D5). Cloudflare becomes a sub-processor for inbound mail, which goes in the privacy text (MUT-1079).

## 3. Route and DNS (written down, NOT applied)

`receipts@` stays on the apex, as D1 says. Sending stays on `notify.mtb3a.com`, so nothing outbound changes. The apex has no MX today.

| Name | Type | Value | Note |
|---|---|---|---|
| `mtb3a.com` | MX | `route1.mx.cloudflare.net` / `route2.` / `route3.` | Cloudflare sets the priorities when Email Routing is enabled. Use the dashboard's values. |
| `mtb3a.com` | TXT | `v=spf1 include:_spf.mx.cloudflare.net ~all` | Email Routing adds it. Nothing sends from the apex. If an apex SPF exists by then, merge the include into it, never add a second one. |
| `_dmarc.mtb3a.com` | TXT | unchanged (`p=none`) | Receiving doesn't depend on it. |

- **Terraform** goes in `server/infrastructure/frontdoor/`, beside `email.tf`, behind a new `inbound_mail_enabled` variable (default false). It holds:
  - Email Routing settings and DNS for the zone;
  - one literal rule `receipts@mtb3a.com` → Worker `mtb3a-inbound`;
  - a catch-all rule → **drop**;
  - the Worker script, with `API_URL` and the secret binding `INBOUND_HMAC_SECRET`.

  Resource names are to be confirmed against provider v5 at build time (`cloudflare_email_routing_settings`, `_dns`, `_rule`, `_catch_all`, `cloudflare_workers_script`).
- **Secret:** GCP Secret Manager `mutaba3a-api-inbound-hmac-secret`, created empty the same way as the Resend secrets.
- **Test route for §7** (needs Basel's yes):
  - `in-test.mtb3a.com`: MX to Cloudflare plus Email Routing's SPF;
  - rule `receipts@in-test.mtb3a.com` → a spike Worker that writes raw mail to an R2 bucket with a 7-day lifecycle;
  - all removed after the test.

## 4. Who sent it (D3, as built in `spike-1068/attribute.mjs`)

The Worker sends the API the raw MIME plus a signed envelope (§4.4). The API then works through these steps in order:

0. **Cloudflare's verdict.** Read only the **first** `Authentication-Results`, and only if its authserv-id is `mx.cloudflare.net`. If it is missing or different, the mail is refused. Cloudflare's own docs say so, and a forged A-R further down is ignored (fixture `forged-cf-verdict-below`).
   - **SPF** can only be checked by the MX, so we take Cloudflare's SPF verdict.
   - **DKIM, DMARC and ARC** we recompute over the raw MIME.
   - **DMARC pass** requires both our result and Cloudflare's. A disagreement refuses the mail and is logged.

### 4.1 Manual forward. All four conditions must hold:
- exactly one From, with one address (a second From is refused: `two-from-headers`);
- DMARC **pass**, aligned. "Not rejected" is not enough: gmail.com, outlook.com and hotmail.com publish `p=none`, so Cloudflare lets a forged gmail From through and only our pass rule stops it (`forged-from-no-dkim`);
- the From, normalised, is a VERIFIED sender. Normalising lowercases every address; for Gmail it also drops dots and any `+tag`, and maps googlemail.com to gmail.com;
- **new:** the aligned DKIM signature covers `To` or `Cc`, and that header names `receipts@mtb3a.com`. Without this, anyone who ever got a signed mail from a verified sender could re-send ("bounce") it into that person's books (`replayed-dkim-mail-from-alice`). Gmail, Outlook and iCloud all sign To.
  - Cost: a forward sent to us only as **Bcc** won't file. That is acceptable, and the help page says "To".

An **Outlook rule set to "Forward to"** sends a new `FW:` message From the person, so it files on this rule. Live check in §7.

### 4.2 Gmail automatic forward (filter, or "forward a copy of incoming mail"). All of these must hold:
- The envelope MAIL FROM matches `<user>+caf_=receipts=mtb3a.com@<domain>`, and the decoded target is our address.
- Cloudflare's SPF is **pass** for exactly that `<domain>`. A forged `+caf_` envelope from anywhere else fails SPF (`gmail-caf-from-non-google-ip`).
- The ARC chain is valid and its latest seal is `d=google.com`. Content changed after Gmail sealed it fails (`gmail-forward-tampered-after-seal`).
- `<user>@<domain>`, normalised, is a VERIFIED sender. For a Workspace custom domain, the SPF pass plus the google.com seal is what ties it to Google.

**Identity comes from the envelope only, never from `X-Forwarded-For`.** Someone sending through their own Gmail with a hand-written `X-Forwarded-For: alice@…` is attributed to themselves and dropped (`gmail-forged-x-forwarded-for`, `gmail-mallory-own-forward`).

**Why it holds:** Gmail only lets an authenticated account use its own address, or a verified alias, as MAIL FROM. So the only way a `alice+caf_…@gmail.com` envelope that passes SPF can exist is if Gmail sent it on Alice's behalf.

**Live check (§7):**
- the exact `+caf_` envelope format;
- that Gmail seals forwards with `d=google.com`.

The format matches our recollection of real headers, but Google doesn't document it. If the live sample differs, only `gmailForwarder()` changes.

### 4.3 Outlook "Redirect" rules and other automatic forwards: dropped in v1
- Microsoft rewrites the envelope with SRS (`bounces+SRS=…=<original domain>=<original local>@<forwarding domain>`) [ms-srs]. That names the shop, not the person.
- The only per-user signal is `X-MS-Exchange-Inbox-Rules-Loop: <user>` [ms-loop]. Nothing we can check signs it, and Microsoft doesn't document stripping a hand-written one. An outlook.com sender could therefore claim to be anyone.
- Result: dropped and counted as `auto_unattributable`, so the arrivals history can say "use Forward, not Redirect".

The same applies to iCloud "forward my email" and any other forwarder without a signed identity. It can be revisited if the §7 live test shows Exchange strips a forged loop header.

### 4.4 Worker to API
- **What the HMAC signs:** the Worker signs `ts`, envelope from and to, `rawSize` and a Message-ID hash with `INBOUND_HMAC_SECRET`. It does not sign the body: hashing 25 MiB would bust the Free plan's 10 ms CPU budget.
- **What the API checks:**
  - the signature, compared in constant time;
  - `|now − ts| ≤ 5 min`;
  - that the bytes it read equal the signed size.

  It checks all of this before parsing anything.
- **Integrity and replays:** TLS covers the body's integrity. Message-ID idempotency (MUT-1073) covers replays inside the window. Fixtures are in `run.mjs` § "Worker envelope signature".

### 4.5 Gmail forwarding confirmation (MUT-1088)

Recognition, all of which must hold:
- From is `forwarding-noreply@google.com`;
- DKIM pass `d=google.com`;
- DMARC pass (google.com is `p=reject`, so Cloudflare already refuses a forged one at SMTP).

Parsing uses language-independent signals only:
- the `(#<digits>)` code and the trailing address in the Subject;
- the `https://mail-settings.google.com/mail/vf-…` link in the body.

If the requester, normalised, is a VERIFIED sender, the confirmation is stored. Otherwise it is dropped (`gmail-confirmation-unknown`, `-forged`).

**New finding:** Gmail also accepts the **confirmation code** typed into Settings → Forwarding → Verify. Showing the code next to the link spares the person a link they may distrust. Both are shown; the link stays one tap.

Not yet confirmed: the ar and he subject wording (the ar fixture is a guess). The parser doesn't depend on it; §7 collects real samples.

## 5. Size limits

- **Provider:** 25 MiB per message, rejected at SMTP above that [cf-limits]. Base64 adds a third, so an email can carry about **18.5 MB** of attachments.
- **Ours (proposed for MUT-1073):**
  - each attachment ≤ 10 MB, the existing `MAX_ATTACHMENT_BYTES`;
  - at most **10 qualifying attachments** per email, with the rest counted as `ignored`;
  - the webhook body limit is 25 MiB, which is under Cloud Run's 32 MiB HTTP/1 request limit.
- **Measured on our side** (prototype `attribute()`: split, DKIM body hash, ARC, DMARC, over a synthetic single-attachment message; node 22, this Mac):

| Raw size | Time | RSS growth |
|---|---|---|
| 1.4 MiB | 10 ms | +7 MiB |
| 13.7 MiB | 99 ms | +61 MiB |
| 25.3 MiB | 179 ms | +125 MiB |

  Memory is about 5× the raw size while the message is held as a string.
  - The webhook should store the raw bytes to GCS first, then process them in the Cloud Task (MUT-1073 already plans 200-fast plus a Cloud Task).
  - With mailparser and attachment decoding on top, budget **~300 MiB per in-flight 25 MiB message**.
  - Keep the task handler's concurrency low, or the instance memory ≥ 1 GiB.

## 6. Cost

- **Cloudflare Email Routing:** free.
- **Workers Free:** 100k requests/day, 10 ms CPU per invocation. The Worker streams the body and hashes only the Message-ID, so it fits.
- **Workers Paid:** $5/month for 10M requests and 30M CPU-ms; overage is $0.30 per million requests [cf-workers-pricing]. Recommended for headroom: it removes the 10 ms ceiling.

| | Per 1,000 emails | 100 paying users | 1,000 paying users |
|---|---|---|---|
| Volume assumed | | 3,000/month (30 each) | 30,000/month |
| Cloudflare Routing + Worker | $0 (Free) or $0.0003 marginal on Paid | $0, or $5 flat | $0, or $5 flat |
| Cloud Run (≈0.3 vCPU-s + 300 MiB-s per mail) | ≈ $0.01 | ≈ $0.03 | ≈ $0.30 |
| GCS raw .eml (≈0.2 MB avg, kept while a receipt points to it) | ≈ $0.005 per month kept | ≈ $0.01/month, growing | ≈ $0.15/month, growing |
| **Total, excluding reading** | **≈ $0.02** | **≈ $0.05, or $5 on Paid** | **≈ $0.50, or $5.50 on Paid** |
| For comparison: Resend Receiving | ≈ $0.90 over quota, shared with Malafat | | |
| For comparison: SES | ≈ $0.19 ($0.10 + one 256 KB chunk) | | |

- **Even at the caps** (if every user hit Firm's 2,000/month), 1,000 users stay inside Workers Paid's included 10M requests.
- **Reading is the real cost.** OCR and the AI reader are metered and capped elsewhere (SCAN / AI_READS / the new EMAIL_RECEIPTS meter).

## 7. Live test (pending Basel, inbox `mut-1068-1202221741`)

Once approved, it takes about one hour.

**Setup:**
- the §3 test route on `in-test.mtb3a.com`;
- a spike Worker that writes `{envelope, raw}` to R2 with a 7-day lifecycle.

**Basel sends these 12, from his phone or desktop:**
1. Gmail app, manual forward.
2. Gmail web, manual forward.
3. Outlook.com, manual forward.
4. iCloud, manual forward.
5. Workspace custom domain, manual forward.
6. The Gmail forwarding setup (the confirmation mail arrives).
7. One mail through a Gmail filter forward, after he confirms with the code.
8. Outlook rule: Forward to.
9. Outlook rule: Redirect to.
10. A forged From through an open SMTP tool.
11. An oversize message of 26 MiB.
12. A Bcc-only forward.

**Then:**
- run each through `attribute.mjs` and check that our verdict agrees with Cloudflare's;
- anonymise each (addresses → `alice@…`; bodies cut to the forward block; DKIM fixtures re-signed with test keys);
- save them to `server/test/fixtures/inbound/`;
- record the ar and he confirmation subjects;
- note which SMTP code an uncaught Worker exception produces;
- remove the route, the Worker and R2.

**What would change the verdict:**
- **Gmail no longer uses `+caf_`, or doesn't ARC-seal forwards:** Gmail auto-forward moves out of v1, like Outlook redirect. Manual forwards are unaffected.
- **Cloudflare's A-R lacks `dmarc=`:** we still compute DMARC ourselves, and only the "both say pass" rule drops to "ours says pass".

## 8. ADR draft: Receipts by email arrive through Cloudflare Email Routing; a forward files only when DMARC proves the person sent it or Gmail's signed envelope does (MUT-1068, epic MUT-1067)

**Context.** MTB3A only sends mail (Resend, `notify.mtb3a.com`). Receipts by email needs one public address, `receipts@mtb3a.com`, that must never become a channel for spam or fraud.

**Decision.**
1. **Provider:** Cloudflare Email Routing with an Email Worker on the mtb3a.com zone. Apex MX; one literal rule; catch-all drop.
   - The Worker streams raw MIME to `POST /v1/email/inbound` with an HMAC over the envelope (§4.4). It stores nothing.
   - Fallback: Resend Receiving. It isn't the primary because received mail shares Malafat's send quota.
2. **Region and retention:**
   - Cloudflare processes the mail in flight only.
   - The raw .eml is kept in the API region's attachments bucket while any receipt points to it, and for 30 days on outcome-only rows (D5).
   - Unknown, spoofed and unattributable mail is never stored; it becomes a count in logs and metrics only.
   - We never reply to or bounce mail we accepted.
3. **Who sent it:**
   - Our DMARC and Cloudflare's first `mx.cloudflare.net` verdict must both pass.
   - **Manual:** an aligned DMARC pass on the single From, a verified sender, and a signed To/Cc naming our address.
   - **Gmail auto-forward:** a `+caf_` envelope, an SPF pass for that domain, a valid ARC chain sealed by google.com, and a verified sender.
   - **Outlook redirect and other unsigned forwarders:** dropped in v1.
   - **Gmail's forwarding confirmation:** surfaced (code and link) only to a verified requester.
4. **Forged From:** a From that fails aligned DMARC, or is DMARC `none`, files nothing, whatever the provider's policy did. gmail.com and outlook.com are `p=none`, so this rule, not Cloudflare, is what stops the forgery.
5. **Limits:** 25 MiB per message (provider), 10 MB per attachment, 10 attachments per email.

**Consequences.**
- Cloudflare becomes a sub-processor; the privacy text must say so (MUT-1079).
- The help copy should say "Forward to" for Outlook rules and "To", not Bcc (MUT-1069).
- The live samples from the spike's §7 replace the synthetic fixtures before MUT-1073 merges.

## 9. Changes to the Planned tickets

- **MUT-1072:**
  - the sender email is normalised as in §4.1 (Gmail dots, `+tag`, googlemail → gmail) before the uniqueness index;
  - "one address belongs to one account" applies to the normalised form.
- **MUT-1073:**
  - The webhook is the Worker's raw POST with an envelope HMAC (§4.4), not Svix. The Worker's 5xx handling decides when Cloudflare should tell the sending server to retry.
  - The body limit is 25 MiB; caps of 10 MB per attachment and 10 attachments per email.
  - Write the raw bytes to GCS before the 202, then parse in the Cloud Task. Memory budget per §5.
  - D3 as §4.1, including the new signed-To rule; SPF from Cloudflare's first A-R.
  - Fixtures: the live §7 samples. Until they exist, the synthetic set (`spike-1068/fixtures`, regenerated by `run.mjs --write-fixtures`).
  - `auth.ts` ports `spike-1068/attribute.mjs` onto mailauth (its PSL replaces the prototype's short list).
- **MUT-1088:**
  - Gmail per §4.2 (envelope, never `X-Forwarded-For`).
  - Outlook redirect and iCloud are out of v1, with outcome `AUTO_UNATTRIBUTABLE` counted.
  - The confirmation shows the code plus the link (§4.5).
  - Go-live waits for §7 sample 7.
- **MUT-1079:** Cloudflare is named as the inbound mail processor.
- **MUT-1069:** a help line for Outlook rules: "Forward to", not "Redirect to". Forward with us in To, not Bcc.
- **MUT-1080:**
  - the §3 DNS, the Worker and the secret go in `before-release.md`;
  - Workers Paid ($5/month) is recommended before stage 3.

## Sources

- [cf-limits] https://developers.cloudflare.com/email-routing/limits/
- [cf-handler] https://developers.cloudflare.com/email-service/api/route-emails/email-handler/ (Authentication results; ForwardableEmailMessage)
- [cf-postmaster] https://developers.cloudflare.com/email-routing/postmaster/
- [cf-workers-pricing] https://developers.cloudflare.com/workers/platform/pricing/
- [resend-get] https://resend.com/docs/api-reference/emails/retrieve-received-email
- [resend-quota] https://resend.com/docs/knowledge-base/account-quotas-and-limits
- [ms-srs] https://learn.microsoft.com/en-us/exchange/reference/sender-rewriting-scheme
- [ms-loop] https://techcommunity.microsoft.com/blog/exchange/loop-prevention-in-exchange-online-demystified/2312258
- RFC 6376 (DKIM), 7489 (DMARC), 8463 (Ed25519 DKIM, test vectors in A.3), 8617 (ARC)
