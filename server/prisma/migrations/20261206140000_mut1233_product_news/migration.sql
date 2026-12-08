-- MUT-1233 (epic MUT-1222): the monthly product-news email's issues. Additive: one enum and one table, nothing existing
-- changes. Old code ignores them. The send is operator-triggered and stays dark behind PRODUCT_NEWS_MAIL (default false).
-- Rollback: DROP TABLE "product_news_issues"; DROP TYPE "ProductNewsStatus";

-- CreateEnum
CREATE TYPE "ProductNewsStatus" AS ENUM ('DRAFT', 'APPROVED', 'SENT');

-- CreateTable
CREATE TABLE "product_news_issues" (
    "id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "status" "ProductNewsStatus" NOT NULL DEFAULT 'DRAFT',
    "subjectAr" VARCHAR(200) NOT NULL DEFAULT '',
    "subjectEn" VARCHAR(200) NOT NULL DEFAULT '',
    "subjectHe" VARCHAR(200) NOT NULL DEFAULT '',
    "bodyAr" TEXT NOT NULL DEFAULT '',
    "bodyEn" TEXT NOT NULL DEFAULT '',
    "bodyHe" TEXT NOT NULL DEFAULT '',
    "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "approvedBy" VARCHAR(120),
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "recipients" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_news_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_news_issues_month_key" ON "product_news_issues"("month");

-- CreateIndex
CREATE INDEX "product_news_issues_status_sentAt_idx" ON "product_news_issues"("status", "sentAt");
