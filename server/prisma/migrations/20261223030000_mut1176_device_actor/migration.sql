-- MUT-1176: what a partner app's paired device did is audited as DEVICE (actorId = the device id). Alone, because a new
-- enum value is only usable after this transaction commits; it cannot be rolled back, and nothing writes it while
-- ISSUING_DEVICES is off.
ALTER TYPE "AuditActorType" ADD VALUE IF NOT EXISTS 'DEVICE';
