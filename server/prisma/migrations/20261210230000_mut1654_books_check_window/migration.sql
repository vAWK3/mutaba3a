-- MUT-1654 (ADR-497 D11): the Books check period a person last chose (MONTH, M3 or M12); NULL = the default, M3.
-- Rollback: ALTER TABLE "users" DROP COLUMN "booksCheckWindow";

ALTER TABLE "users" ADD COLUMN     "booksCheckWindow" VARCHAR(5);
