# Release checklist: API 0.32.0 + web 0.16.0

Since api-v0.31.0 / web-v0.15.0 (38 commits on mac-main, 21 migrations). Draft, from before-release.md, production.tfvars and memory of Basel's flag walk-through (2026-12-12). Basel starts the release; nothing here is run by this file.

## Flags
- `production.tfvars` (local, gitignored) already has, all `true`: `welcome_mail_enabled`, `accountant_office`, `accountant_write`, `client_fees`, `supplier_credits`, `payment_lines`, `statement_ai_enabled`, `cheques`, `write_off`. Nothing left to add.
- Stays off (absent): `malafat_firm_issuing`. Turn on with Malafat's next release (comment on MUT-713).
- `statement_ai_enabled` only acts while `receipt_ai_enabled` and `bank_statements_enabled` are on (both are).
- Web build: `VITE_CHEQUES=true` (deploy.sh defaults to false; needed so signed-out mode matches `cheques`). Also confirm `VITE_BUSINESS_DETAILS=true` (business_details is on) and `VITE_HEBREW_UI` default true.

## Before
- Free disk 20 GB or more; Node 22; `mac-main ready`; no merges during the release (freeze).
- MUT-1481 dry run on production: `SELECT count(*) FROM issued_documents WHERE jsonb_typeof("paymentDetails") = 'object';` Expected 3. Note it on MUT-1481.
- MUT-962: `TF_STATE_BUCKET=<bucket> npm run db:run -- scripts/firm-bindings.sh` against production; every row `covered_before = covered_after`; attach to MUT-962.
- MUT-1724: Stripe test and live, product tier `accountant`: two monthly prices of 0 (`accountant_pilot_monthly_ils`, `accountant_pilot_monthly_usd`, tax exclusive). Without them the offer says prices could not load.
- MUT-1725: send the one notice to each client owner with an active grant (their accountant can now record; they can make it read-only), as a product-news notice. Not built as a mail yet. Needed before `accountant_write` goes live.
- MUT-469: client checks of the welcome mail (Gmail web and phone, Outlook, Apple Mail, images off).
- MUT-1722: tell Malafat (MAL) that Malafat profiles now get AI reads and refuse at Firm's caps.
- MUT-892 and MUT-893 (mail DMARC reports, Arabic sender name): Terraform in `frontdoor/`, separate from this release; do them or leave open.
- MUT-1239 support mailbox and MUT-617 privacy wording: Basel's own steps, listed in before-release.md.
- Basel to decide: MUT-1728 was qa-rejected, ships anyway (his call 2026-12-12). Cash limit 6,000 ILS is `[verify on official source]`, warns only.

## Migrations (21, applied by the release's migrate step, in this order)
- 20261211180000_mut959_team_access_for_firm_owners: **data**, inserts `team_access` grants for firm owners.
- 20261211200000_mut960_retire_firm_flag: **data**, clears `firmRequestedAt` on organizations.
- 20261211210000_mut962_firm_person_plan: **data**, clears subscription ties to owned profiles (idempotent). Needs the firm-bindings check above.
- 20261211230000_mut1547_accountant_office: **data**, backfill creates office profiles (may create Business profiles). After it: check the MUT-1547 count query in before-release.md.
- 20261212000000_mut1549_client_managers
- 20261212010000_mut1725_office_writes: `canWrite` default true, so every existing grant writes.
- 20261212010000_mut725_issued_document_project
- 20261212020000_mut1726_client_customer_link
- 20261212020000_mut1738_step_up
- 20261212030000_mut1727_client_fees
- 20261212030000_mut726_integration_return_hosts
- 20261212040000_mut1740_brand_pack
- 20261212120000_mut1799_credit_note_kind: widens a CHECK constraint.
- 20261212130000_mut1800_supplier_credits: replaces three CHECK constraints with wider ones.
- 20261212140000_mut1483_cheque_intake
- 20261212160000_mut1361_statement_ai_suggestions
- 20261212160000_mut1481_payment_method_other: enum value only.
- 20261212160100_mut1481_payment_lines: **data**, backfill into a new table (inserts only, idempotent).
- 20261212180000_mut1825_cheque_bank_name
- 20261212200000_mut1662_receivable_write_off
- 20261212210000_mut1831_receipt_statement_confirm
- Rest are additive columns or tables.

## Order
- API first, then web (MUT-1827, 1799, 1825, 1826, 1662: the portal calls new routes and sends values older API images refuse). `make release server`, then `make release web`.
- Terraform apply with the flags above (plan: expect `STORE_LINK_IOS`, `STORE_LINK_ANDROID`, `WELCOME_MAIL`, `ACCOUNTANT_OFFICE`, `ACCOUNTANT_WRITE`, `CLIENT_FEES`, `SUPPLIER_CREDITS`, `PAYMENT_LINES`, `STATEMENT_AI`, `CHEQUES`, `WRITE_OFF`; nothing destructive).
- Do not bump versions by hand; the release command does.

## After the migrate step
- MUT-1481 check: `SELECT (SELECT count(*) FROM issued_document_payment_lines WHERE index = 0) AS lines, (SELECT count(*) FROM issued_documents d WHERE jsonb_typeof(d."paymentDetails") = 'object' AND d."grossMinor" <> (SELECT coalesce(sum(l."amountMinor"),0) FROM issued_document_payment_lines l WHERE l."documentId" = d.id)) AS mismatched;` Must be `lines` = 3 and `mismatched` = 0. If not, stop, leave `payment_lines` off.
- MUT-1547 count check from before-release.md.

## Verify after
- `/v1/me` features list the new flags; sign in, open Owed (Written off row), Documents (payment lines), Cheques, a bill's credit-note apply.
- Accountant desk: Messages entry, client fees, write in a client's book shows "Added by".
- Send one sign-up to a test address: welcome mail arrives; then one Arabic mail: sender shows «متابعة» (MUT-893).
- Books check run once: R14 finding appears only where an item is written off with a tax invoice (engine 5 re-emits findings once).
- Sentry and PostHog: no new error spike in the first hour.
- After: MUT-1852 one-time mail to earlier accounts (copy on the Review Desk first); phone releases follow for write-off and cheque follow-ups.
