-- MUT-2339 (epic MUT-2321): one collections push per person per day. Additive: one new empty table; the older revision
-- never reads it. Rollback: DROP TABLE "collection_push_log";

CREATE TABLE "collection_push_log" (
    "userId" UUID NOT NULL,
    "sentOn" VARCHAR(10) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_push_log_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "collection_push_log" ADD CONSTRAINT "collection_push_log_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
