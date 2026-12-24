# MUT-542 Cloud Run rehearsal

The two-step roll, the fast path and the reconcile (`deploy.sh`, `lib/release-gate.sh`, `lib/rollback.sh`, the release gate), tried on one throwaway Cloud Run service before the first gated production release. Jira MUT-542, comment 21369 has the steps; `rehearse.sh` runs them.

| File | What |
| --- | --- |
| `tf/main.tf` | One service shaped like mini-crm's api. The four MUT-542 pieces are copied exactly from `../terraform` (step 2 checks they still match). `.terraform.lock.hcl` pins google 5.45.2, as mini-crm's. |
| `rehearse.sh` | Steps 1–10, a check after each, every output in the run dir, clean-up on every exit. `--dry-run` prints every command. `--stop-after N`, `--resume`, `--cleanup`. |
| `fake/cloudrun-fake.mjs` | A local Cloud Run Admin API (v2 for Terraform, v1 for gcloud), built from the API reference (cited in the file). What the docs leave open answers both ways (`--fake-mode`). |
| `fault-runs.sh` | Every fault and every open behaviour against the fake: what each run must end with, and that nothing is left. |
| `fixtures/` | What the real runs produced (the step-8 `plan.json`). |

Local (no call to Google: HTTPS goes to a dead proxy, gcloud's run API goes to the fake):

```sh
RELEASE_GATE_DIR=~/Work/tools/release-gate ./rehearse.sh --target fake
./fault-runs.sh /tmp/mut-542-faults
```

On Google (Basel's yes, 2026-12-24: one throwaway project on his billing account, deleted after):

```sh
./rehearse.sh --target google --project-id mut542-rehearsal-<mmdd>-<4> --billing-account <id> --dry-run   # read it first
./rehearse.sh --target google --project-id mut542-rehearsal-<mmdd>-<4> --billing-account <id>
```

It uses its own gcloud configuration (`rehearsal-mut-542`); the active one is never changed and every call names the project. It refuses any project id that doesn't start with `mut542-rehearsal-`. It stops after 90 minutes. Clean-up: `terraform destroy`, then `gcloud projects delete` only when the project was created today and holds no Cloud Run service, then it checks the project shows `DELETE_REQUESTED`.
