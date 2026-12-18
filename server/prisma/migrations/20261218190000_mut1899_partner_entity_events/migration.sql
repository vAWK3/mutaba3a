-- MUT-1899 (ADR-649 d5): entity events on the partner feed. Additive.
ALTER TABLE "partner_events" ADD COLUMN IF NOT EXISTS "entityId" UUID;
