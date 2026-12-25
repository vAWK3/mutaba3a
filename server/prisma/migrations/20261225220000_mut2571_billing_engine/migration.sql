-- MUT-2571: the tables of Barmajiyat's billing engine (src/billing/engine). New tables only: nothing that exists is read,
-- changed or locked, and nothing is written to them until BILLING_ENGINE is on. No foreign key to organizations or users:
-- `orgId` is the Team service's organization and `uid` the Barmajiyat Identity uid, and neither has to exist here.
--
-- "suite_charges" has the rule in its primary key: one organization, line and month is charged once, whoever pays.
--
-- Rollback: DROP TABLE "suite_events", "suite_answers", "suite_payments", "suite_charges", "suite_documents", "suite_payer_requests",
-- "suite_orgs", "suite_people", "suite_manager_invites", "suite_accounts"; only while the engine has never been on.

-- CreateTable
CREATE TABLE "suite_accounts" (
    "id" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "billTo" JSONB NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "ownerUid" VARCHAR(128) NOT NULL,
    "managers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "paymentMethod" JSONB,
    "stripeCustomerId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "suite_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suite_manager_invites" (
    "id" VARCHAR(64) NOT NULL,
    "accountId" VARCHAR(64) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "expiresOn" VARCHAR(10) NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "suite_manager_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suite_people" (
    "uid" VARCHAR(128) NOT NULL,
    "email" VARCHAR(320) NOT NULL,

    CONSTRAINT "suite_people_pkey" PRIMARY KEY ("uid")
);

-- CreateTable
CREATE TABLE "suite_orgs" (
    "orgId" UUID NOT NULL,
    "day" VARCHAR(10) NOT NULL,
    "state" JSONB NOT NULL,
    "accountIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "counted" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suite_orgs_pkey" PRIMARY KEY ("orgId")
);

-- CreateTable
CREATE TABLE "suite_payer_requests" (
    "id" VARCHAR(64) NOT NULL,
    "orgId" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "lines" JSONB NOT NULL,
    "askedBy" VARCHAR(128) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "seq" SERIAL NOT NULL,

    CONSTRAINT "suite_payer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suite_charges" (
    "orgId" UUID NOT NULL,
    "line" VARCHAR(80) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "accountId" VARCHAR(64),
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "quantity" INTEGER,
    "unitMinor" INTEGER,
    "fromDay" VARCHAR(10),
    "toDay" VARCHAR(10),
    "through" VARCHAR(10),
    "status" VARCHAR(8) NOT NULL,
    "invoiceId" VARCHAR(64),

    CONSTRAINT "suite_charges_pkey" PRIMARY KEY ("orgId","line","month")
);

-- CreateTable
CREATE TABLE "suite_documents" (
    "id" VARCHAR(64) NOT NULL,
    "accountId" VARCHAR(64) NOT NULL,
    "group" VARCHAR(128),
    "period" VARCHAR(7) NOT NULL,
    "issuedOn" VARCHAR(10) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "issuer" VARCHAR(8) NOT NULL,
    "lines" JSONB NOT NULL,
    "paymentId" VARCHAR(64),
    "tryOn" VARCHAR(10),
    "stripeInvoiceId" VARCHAR(64),

    CONSTRAINT "suite_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suite_payments" (
    "id" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "accountId" VARCHAR(64) NOT NULL,
    "orgIds" TEXT[],
    "documentId" VARCHAR(64),
    "command" JSONB,
    "currency" VARCHAR(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "status" VARCHAR(8) NOT NULL,
    "stripeInvoiceId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "suite_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suite_answers" (
    "key" VARCHAR(255) NOT NULL,
    "hash" VARCHAR(64) NOT NULL,
    "status" INTEGER NOT NULL,
    "body" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suite_answers_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "suite_events" (
    "id" VARCHAR(64) NOT NULL,
    "orgId" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "nextAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suite_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suite_accounts_stripeCustomerId_key" ON "suite_accounts"("stripeCustomerId");

-- CreateIndex
CREATE INDEX "suite_accounts_ownerUid_idx" ON "suite_accounts"("ownerUid");

-- CreateIndex
CREATE INDEX "suite_manager_invites_accountId_idx" ON "suite_manager_invites"("accountId");

-- CreateIndex
CREATE INDEX "suite_manager_invites_email_idx" ON "suite_manager_invites"("email");

-- CreateIndex
CREATE UNIQUE INDEX "suite_people_email_key" ON "suite_people"("email");

-- CreateIndex
CREATE INDEX "suite_orgs_day_idx" ON "suite_orgs"("day");

-- CreateIndex
CREATE INDEX "suite_orgs_accountIds_idx" ON "suite_orgs" USING GIN ("accountIds");

-- CreateIndex
CREATE INDEX "suite_payer_requests_orgId_idx" ON "suite_payer_requests"("orgId");

-- CreateIndex
CREATE INDEX "suite_payer_requests_email_idx" ON "suite_payer_requests"("email");

-- CreateIndex
CREATE INDEX "suite_charges_invoiceId_idx" ON "suite_charges"("invoiceId");

-- CreateIndex
CREATE INDEX "suite_charges_accountId_status_idx" ON "suite_charges"("accountId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "suite_documents_stripeInvoiceId_key" ON "suite_documents"("stripeInvoiceId");

-- CreateIndex
CREATE INDEX "suite_documents_accountId_period_idx" ON "suite_documents"("accountId", "period");

-- CreateIndex
CREATE INDEX "suite_documents_status_idx" ON "suite_documents"("status");

-- CreateIndex
CREATE INDEX "suite_payments_status_idx" ON "suite_payments"("status");

-- CreateIndex
CREATE INDEX "suite_answers_createdAt_idx" ON "suite_answers"("createdAt");

-- CreateIndex
CREATE INDEX "suite_events_sentAt_nextAt_idx" ON "suite_events"("sentAt", "nextAt");

-- AddForeignKey
ALTER TABLE "suite_manager_invites" ADD CONSTRAINT "suite_manager_invites_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "suite_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suite_documents" ADD CONSTRAINT "suite_documents_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "suite_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "suite_charges" ADD CONSTRAINT "suite_charges_status_check" CHECK ("status" IN ('due', 'open', 'paid'));
ALTER TABLE "suite_charges" ADD CONSTRAINT "suite_charges_total_check" CHECK ("amountMinor" >= 0 AND "taxMinor" >= 0 AND "totalMinor" = "amountMinor" + "taxMinor");
ALTER TABLE "suite_documents" ADD CONSTRAINT "suite_documents_status_check" CHECK ("status" IN ('due', 'open', 'paid', 'void'));
ALTER TABLE "suite_documents" ADD CONSTRAINT "suite_documents_total_check" CHECK ("totalMinor" = "amountMinor" + "taxMinor");
ALTER TABLE "suite_payments" ADD CONSTRAINT "suite_payments_status_check" CHECK ("status" IN ('pending', 'paid', 'declined', 'held') AND "kind" IN ('step', 'document'));
