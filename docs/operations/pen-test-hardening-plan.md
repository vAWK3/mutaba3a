# Pen-test hardening plan (epic MUT-2232)

Set by Basel on 2026-12-18. First work after the next release, ahead of every other epic (standing order `top_priority`, Jira rank above MUT-566). Start Sunday 2026-12-20 or Monday 2026-12-21 and finish completely. Every child ticket is High.

## Why

Infoguard's proposal (16 December 2026, for Sader Law) is a Gray-Box test of the web app and API, ₪17,500 + VAT:

- OWASP Top 10, OWASP API Security Top 10 and the WSTG checklist (appendix 1).
- LLM Top 10 only on the LLM components named in the agreed scope.
- MCP checks if MCP is in scope (authentication, role and organization isolation, tool access boundaries, data exposed, auditability).
- A Black-Box scan of exposed components.
- Rules: no DoS, no phishing, no more than 1,000 requests a second. Retests are unlimited; the final report and certificate close it.

The firm window of 2027-01-11 no longer holds: the test starts at 10 active paying clients in a month (ADR-804). The report arrives about two weeks later and High/Critical findings must be fixed within 30 business days.

Readiness audit on 2026-12-18 (code read of auth, access control, MCP, uploads, LLM, SSRF, infrastructure, plus live header checks): no critical or high issue and no cross-tenant path. The tickets below close what a tester would still find.

## Tickets

| Ticket | Work | Build days | Needs Basel |
|---|---|---|---|
| MUT-2233 | Close `/admin`, `/jobs`, `/openapi.json` at the edge | 0.5 | no |
| MUT-2234 | Phone sign-up bot check + per-domain mail cap | 1 | phone build floor |
| MUT-2235 | MCP: audit every tool call | 1.5 | no |
| MUT-2236 | MCP writes: daily cap + pending review | 2 | wireframe pick, Arabic copy |
| MUT-2237 | MCP consent: read-only, unverified warning, Origin check | 2 | wireframe pick, Arabic copy |
| MUT-2238 | Bump `sharp`, re-audit | 0.5 | no |
| MUT-2239 | Uploads: magic-byte check | 1 | no |
| MUT-2240 | Receipt AI: data-not-instructions + tag escape | 0.5 | no |
| MUT-2241 | Global JSON body-size cap | 0.5 | no |
| MUT-2242 | Document send: per-person / per-account daily cap | 1 | no |
| MUT-2243 | `PORTAL_ORIGIN` required in production | 0.25 | no |
| MUT-2244 | Sign-in notes: breached passwords, shared lockout, HSTS, security.txt, CSV guard | 1.5 | decision on optional 2FA |
| MUT-2245 | Test accounts, scope answers, runbook, retest handling | 1 | scope answers, signing items |
| | **Total** | **13.75** | |

QA is part of each ticket (a catalog entry and a passing recorded flow where the change is user-visible; for server-only items a test is enough and the flow stays untouched, with one line saying why). Re-run only the flows a change can affect.

## Estimate

- **Effort:** 13.75 build days. QA specs, docs and merges add about 15 percent, so about 16 days of effort.
- **Calendar:** 5 working days (Sunday to Thursday) of parallel agents, with the last two days for the single full-suite run, release QA and release prep. The two UI tickets (2236, 2237) are the critical path: wireframes first, then Basel's pick, then build.
- **Done and released:** about Tuesday 2026-12-29, leaving about 13 days of slack before 2027-01-11.
- **After the report:** a retest round is about 0.5 day each. Fixing findings is unknown until the report; for a clean product like this a typical report holds 3 to 10 findings, so reserve 3 to 6 days inside the 30 business days.

## Schedule

Dates assume work starts Sunday 2026-12-20, the next release already shipped.

**Day 1 (Sun 12-20)**
- Disk gate and `mac-main ready` first; worktree from `origin/mac-main` (one worktree for the epic).
- Wave 1, server-only and independent (Sonnet builders): 2233, 2238, 2240, 2241, 2243.
- Wireframe sets for 2236 and 2237 (Opus UX): desktop and phone, three alternatives each; they go to the Review Desk.
- 2245 starts: script for the test accounts, draft of the scope answers.

**Day 2 (Mon 12-21)**
- Basel picks the wireframes (the one blocking decision).
- Wave 2 (Sonnet): 2235, 2239, 2242, 2244, and the server half of 2234.
- Arabic copy for 2236 and 2237 through `arabic-copy-pass`, sent for approval.

**Day 3 and 4 (Tue 12-22, Wed 12-23)**
- 2236 and 2237 built on the picked wireframes (Opus, at most two Opus builders at once).
- 2234 phone half once the build floor allows; scope answers and accounts sent to Infoguard.

**Day 5 (Thu 12-24)**
- Merge everything to local `main` under the Mutaba3a merge lock (targeted checks per merge), release-QA specs and `release-qa lint` clean.

**Day 6 (Sun 12-27)**
- One full suite (root and server, Node 22) through the heavy queue; QA of the flows the changes can affect; before-release notes written (migrations, env, flags, `device_signup_captcha`, edge rule).

**Day 7 (Mon-Tue 12-28/29)**
- Release on Basel's command: edge rule and API first, web, then phone. Then the 2234 captcha flag after the floor is met.

## Dependencies and risks

- Basel's picks and approvals: two wireframes, Arabic copy, the optional-2FA decision, MCP in or out of scope (recommended in), release commands.
- Phone captcha needs the min-build floor to exclude phone builds that cannot solve it.
- The edge block must not stop Cloud Scheduler jobs, Stripe, Tax Authority, inbound mail or Malafat webhooks; the WAF ticket MUT-2096 and the run.app ticket MUT-2097 share this rule set and the direct run.app host must be covered.
- Infoguard's traffic must not trip the WAF or our rate limiters (allow their source IPs for the window).
- Still open from the readiness list and outside this epic: MUT-902 (broad GCP roles, Basel runs the removal), confidentiality letters, company stamp, incident deputy.
- Pinning (MUT-2095) and the WAF (MUT-2096) are not in this epic but should land before the window; they are not blockers for it.
- Machine rules apply: 20 GB free disk, heavy jobs through the queue, no QA on the shared simulator while another session uses it.
