# Access register (MUT-710 gap 6)

Who can reach MTB3A's production systems and customer data. The SHAAM security appendix §1–3 asks the software house
(Basel Sader, personally) for need-to-know access, a signed confidentiality letter before anyone gets access to
personal information, and responsibility for third parties.

- **Owner:** Basel Sader.
- **Last read from production:** 2026-12-23 (`mtb3a-production`, IAM and Secret Manager policies).
- **Next review:** 2027-03-23, then every quarter. Remove access the same day it is no longer needed.

## People

| Person | Account | Access | Letter |
|---|---|---|---|
| Basel Sader | `barmajiyatltd@gmail.com` | Owner of `mtb3a-production`: Cloud Run, Cloud SQL, Secret Manager, KMS, logs | Signs the appendix himself; the lawyer says whether he also needs a letter |
| Basel Sader | `bsader@gmail.com` | Reads one secret, `mutaba3a-api-admin-token` (the operator commands) | Same |

No other person holds a role on the project or on any of its secrets. The project has no parent organization or folder,
so nothing is inherited.

**To confirm by Basel:** who else, if anyone, has the operator console, the store accounts, Stripe, Cloudflare, Resend,
Sentry, PostHog, Supabase, GitHub or the Tax Authority portal. These are not readable from the project.

## Services

| Service account | Used by | Access |
|---|---|---|
| `mutaba3a-api` | API | Cloud SQL client; its own secrets, one by one |
| `mutaba3a-scanner`, `receipt-ocr` | Malware scan, receipt reading | No project-level role, no secret |
| `scheduler-invoker`, `receipt-read-invoker`, `receipt-sweep-invoker`, `mthool-scheduler` | Scheduled calls | No project-level role, no secret |
| `mthool-api` | MTHOOL's API, in the same project | Cloud SQL client; the `mthool-*` secrets, no MTB3A secret |
| `393610834023-compute` (Google's default) | Nothing found: no VM, no Cloud Run service or job | **Editor on the whole project** |

No service account checked (`mutaba3a-api`, `mthool-api`, the default one) has a downloadable key.

## To tighten

1. Remove `roles/editor` from the unused default compute account. It breaks need-to-know and a tester will report it.
2. MTHOOL shares the project and the Cloud SQL role. Confirm it uses its own database and user, or move it out.

## Third parties (appendix §3)

Google Cloud, Cloudflare, Upstash, Resend, Sentry, PostHog, Netlify, Stripe, Anthropic. For each, keep the data
processing terms that apply and the date they were accepted. Not collected yet.

## Letters signed

| Date | Person or firm | Role | Where the signed copy is |
|---|---|---|---|
| | | | |
