-- MUT-2773: the currencies a business works with, besides its default. Empty = never asked (all are offered).
ALTER TABLE "organizations" ADD COLUMN "currencies" VARCHAR(3)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(3)[];
