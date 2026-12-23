-- MUT-2052 (epic MUT-2048, ADR-745): which campaign mail reached whom, which of its links they opened, and whether they
-- then used the feature. No address, IP or user agent. Rows are pruned after 13 months and go with the person. Additive:
-- two new empty tables the older revision never reads. Rollback: DROP TABLE "mail_clicks"; DROP TABLE "mail_sends";

CREATE TABLE "mail_sends" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "mail" VARCHAR(40) NOT NULL,
    "campaign" VARCHAR(60) NOT NULL,
    "feature" VARCHAR(40),
    "locale" VARCHAR(5) NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "convertedAt" TIMESTAMP(3),
    "conversionClosedAt" TIMESTAMP(3),

    CONSTRAINT "mail_sends_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "mail_clicks" (
    "sendId" UUID NOT NULL,
    "linkId" VARCHAR(20) NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL,
    "prefetch" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "mail_clicks_pkey" PRIMARY KEY ("sendId","linkId")
);

CREATE INDEX "mail_sends_mail_campaign_idx" ON "mail_sends"("mail", "campaign");
CREATE INDEX "mail_sends_userId_mail_idx" ON "mail_sends"("userId", "mail");
CREATE INDEX "mail_sends_conversionClosedAt_sentAt_idx" ON "mail_sends"("conversionClosedAt", "sentAt");

ALTER TABLE "mail_sends" ADD CONSTRAINT "mail_sends_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mail_clicks" ADD CONSTRAINT "mail_clicks_sendId_fkey" FOREIGN KEY ("sendId") REFERENCES "mail_sends"("id") ON DELETE CASCADE ON UPDATE CASCADE;
