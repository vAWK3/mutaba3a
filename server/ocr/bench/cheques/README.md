# Cheque set (MUT-1478 AC 5)

The accountant's real cheque photos go here **locally** (never committed: they carry account numbers). Read them
through the OCR sidecar (`run_local.sh`, then `POST /v1/read` with `X-Capture-Hint: photo`), save each answer's
`{ lines }` with what the cheque says, and score:

    cd server && npx tsx src/scripts/cheque-bench.ts reads.json

`reads.json`: `[{ "id": "c1", "result": { "lines": [...] }, "expected": { "number": "00001234", "bankCode": "12",
"branch": "345", "account": "123456789", "amount": "1250.00", "date": "2027-01-15" } }]`.

The bar before `CHEQUES` goes on in production: at least 95% on number, bank, branch and account, at least 90% on
amount and date. The direction thresholds (`DIRECTION_THRESHOLDS`) and the CMC-7 field order (`CMC7_LAYOUT`) are set
from this run and written into the ADR.
