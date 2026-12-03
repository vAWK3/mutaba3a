-- MUT-980 (epic MUT-977): accountant message templates. Additive: three new tables. Old code ignores them.
-- Rollback: DROP TABLE "accountant_message_template_bodies"; DROP TABLE "accountant_message_templates"; DROP TABLE "accountant_message_settings";

-- CreateTable
CREATE TABLE "accountant_message_templates" (
    "id" UUID NOT NULL,
    "accountantUserId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "currentVersion" INTEGER NOT NULL,
    "copiedFromStarter" VARCHAR(40),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_message_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "accountant_message_templates_version_check" CHECK ("currentVersion" >= 1)
);

-- CreateTable
CREATE TABLE "accountant_message_template_bodies" (
    "templateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_message_template_bodies_pkey" PRIMARY KEY ("templateId", "version", "locale"),
    CONSTRAINT "accountant_message_template_bodies_locale_check" CHECK ("locale" IN ('ar', 'en', 'he'))
);

-- CreateTable
CREATE TABLE "accountant_message_settings" (
    "accountantUserId" UUID NOT NULL,
    "officeName" VARCHAR(80),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_message_settings_pkey" PRIMARY KEY ("accountantUserId")
);

-- CreateIndex
CREATE INDEX "accountant_message_templates_accountantUserId_archivedAt_idx" ON "accountant_message_templates"("accountantUserId", "archivedAt");

-- AddForeignKey
ALTER TABLE "accountant_message_templates" ADD CONSTRAINT "accountant_message_templates_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_message_template_bodies" ADD CONSTRAINT "accountant_message_template_bodies_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "accountant_message_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accountant_message_settings" ADD CONSTRAINT "accountant_message_settings_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
