-- contract-after: api@0.45.0
-- The column "issuer" is still in use: this only makes it longer (8 to 32), and every revision since 0.45.0 works with the
-- longer column (release gate, WM-4).
-- Basel approved this line on 2027-01-01.
-- BAR-219 (engine port 0.15.0): a document keeps who it was made out to and the jurisdiction row it was made under, and a payment
-- who its bill is for. All nullable: a server from before writes none, and reading falls back to the account's address.
-- Rollback: the server first, then the columns.
--   ALTER TABLE "suite_payments" DROP COLUMN "billTo";
--   ALTER TABLE "suite_documents" DROP COLUMN "billTo", DROP COLUMN "billToOf", DROP COLUMN "provider", DROP COLUMN "seller", DROP COLUMN "issuedBy";
ALTER TABLE "suite_documents" ALTER COLUMN "issuer" SET DATA TYPE VARCHAR(32),
  ADD COLUMN "billTo" JSONB, ADD COLUMN "billToOf" VARCHAR(128), ADD COLUMN "provider" VARCHAR(32), ADD COLUMN "seller" VARCHAR(200), ADD COLUMN "issuedBy" VARCHAR(16);
ALTER TABLE "suite_payments" ADD COLUMN "billTo" JSONB;

-- What was issued so far was made out to the account's address, and it must not follow a later edit of it.
UPDATE "suite_documents" d SET "billTo" = a."billTo" - 'email', "provider" = 'stripe', "seller" = 'Barmajiyat Ltd',
  "issuedBy" = CASE WHEN d."issuer" = 'mtb3a' THEN 'mtb3a' ELSE 'provider' END
FROM "suite_accounts" a WHERE a."id" = d."accountId";
