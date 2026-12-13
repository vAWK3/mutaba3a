# Rate-limit store: Upstash Redis (sub-processor record, MUT-872)

For the SHAAM security appendix, the pen-test scope (MUT-710) and the privacy policy's sub-processor list. The privacy policy and the
SHAAM appendix are written elsewhere (MUT-1885, MUT-1887, MUT-732); this is the fact sheet they take the line from.

| | |
|---|---|
| Who | Upstash, Inc. (Redis over REST). Database "MTB3A", free tier. |
| What it does for us | Counts requests per budget so the API's rate limits hold across Cloud Run instances. |
| What it holds | Counters only: keys are an HMAC-SHA256 of the budget name and the key, cut to 128 bits, with the server's session pepper as the secret. No address, person id, API key id, e-mail address, amount or record content is ever sent. |
| How long | Every key expires with its window: 60 seconds for the per-minute budgets, one hour or 24 hours for the hourly and daily ones. Nothing is kept beyond that. |
| Personal data | None in the clear. A hashed key of an IP address is pseudonymous at most; Upstash cannot reverse it without the pepper. |
| Where | The Upstash region chosen for the database (write it here when Basel confirms it: ____). Requests go over TLS to the database's REST URL. |
| Access | One REST token, in Secret Manager (`mutaba3a-api-upstash-redis-rest-token`, read only by the API's service account). Rotate: new token in Upstash, new secret version, redeploy. |
| If it is down | The API does not refuse requests: each instance counts in its own memory (the budget the service ran on before), logs `shared rate limit store unreachable` (at most one a minute) and counts the fallbacks. |
| Telemetry | The library's analytics is off. Nothing but the counters reaches Upstash. |
| Code | `server/src/rate-limit-shared.ts`, `server/src/rate-limit-upstash.ts`; Terraform `server/infrastructure/terraform/upstash.tf`. |

To add where the lists live: the privacy policy's sub-processors (MUT-732), the SHAAM security appendix (MUT-1885/1887 branches) and the MUT-710 pen-test scope.
