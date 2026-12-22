-- MUT-2341 (epic MUT-2321): Home items a person put away until tomorrow. Additive: one new empty table; the older
-- revision never reads it. Rollback: DROP TABLE "home_dismissals";

CREATE TABLE "home_dismissals" (
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "item" VARCHAR(40) NOT NULL,
    "until" VARCHAR(10) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "home_dismissals_pkey" PRIMARY KEY ("organizationId","userId","item")
);

CREATE INDEX "home_dismissals_userId_idx" ON "home_dismissals"("userId");

ALTER TABLE "home_dismissals" ADD CONSTRAINT "home_dismissals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "home_dismissals" ADD CONSTRAINT "home_dismissals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
