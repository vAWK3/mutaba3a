-- MUT-2583: OPEN_BUSINESS_DETAILS (R9, 21 characters) and REVIEW_EXPENSE_STATEMENT (24) didn't fit, so storing the run's
-- findings failed and the Books check answered 500. Additive: a longer limit on the same type changes the catalog only,
-- with no table rewrite. The older revision reads and writes it as before.
ALTER TABLE "books_check_findings" ALTER COLUMN "action" SET DATA TYPE VARCHAR(40);
