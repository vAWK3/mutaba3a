-- MUT-1881: which partner app a confidential client acts for. Every existing client is Malafat's.
ALTER TABLE "oauth_clients" ADD COLUMN "provider" "IntegrationProvider" NOT NULL DEFAULT 'MALAFAT';
