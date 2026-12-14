# Rate-limit store: Upstash Redis (sub-processor record, MUT-872)

For the SHAAM security appendix, the pen-test scope (MUT-710) and the privacy policy's sub-processor list. The privacy policy and the
SHAAM appendix are written elsewhere (MUT-1885, MUT-1887, MUT-732); this is the fact sheet they take the line from.

| | |
|---|---|
| Who | Upstash, Inc. (Redis over REST). Database "MTB3A", free tier. |
| What it does for us | Counts requests per budget so the API's rate limits hold across Cloud Run instances. |
| What it holds | Counters only: keys are an HMAC-SHA256 of the budget name and the key, cut to 128 bits, with the server's session pepper as the secret. No address, person id, API key id, e-mail address, amount or record content is ever sent. |
| How long | Every key expires `2 × window + 1 s` after its last request (the library's own expiry): about 2 minutes for the per-minute budgets, 2 hours and 2 days for the hourly and daily ones. Nothing is kept beyond that. |
| Personal data | None in the clear: the data held is hashed rate-limit counters only, no raw IP address or ID (checked live against the database, 2026-12-13). A hashed key of an IP address is pseudonymous at most; Upstash cannot reverse it without the pepper. |
| Where | AWS Frankfurt, Germany (`eu-central-1`), chosen by Basel, 2026-12-13. Requests go over TLS to the database's REST URL. Outside Israel, inside the EU. |
| Access | One REST token, in Secret Manager (`mutaba3a-api-upstash-redis-rest-token`, read only by the API's service account). Rotate: new token in Upstash, new secret version, redeploy. |
| If it is down | The API does not refuse requests: each instance counts in its own memory (the budget the service ran on before), logs `shared rate limit store unreachable` (at most one a minute) and counts the fallbacks. |
| Telemetry | The library's analytics and the Redis client's SDK telemetry header are off. Nothing but the counters reaches Upstash. |
| Code | `server/src/rate-limit-shared.ts`, `server/src/rate-limit-upstash.ts`; Terraform `server/infrastructure/terraform/upstash.tf`. |

Where it is recorded: the privacy policy source (`src/lib/i18n/translations/{en,ar}/landing.json`: the "Who else handles your data" and "Information stored outside Israel" sections, both variants; Basel approved the text 2026-12-13, Arabic through `arabic-copy-pass`, there is no Hebrew policy in the repo; policy date 13 December 2026). **Live only with the web release, which comes before the server release (MUT-732 order).** The SHAAM security appendix and the MUT-710 pen-test scope take their line from this table (those documents are on the MUT-1885/1887 and MUT-710 branches, not on this base).
