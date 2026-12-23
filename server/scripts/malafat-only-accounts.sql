-- MUT-2319 (epic MUT-2316): accounts whose only way in is Sign in with Malafat. The new sign-in screen no longer has that
-- button (Basel, 2026-12-20), so these people use the email code (the same address). Read-only: it lists, it changes nothing.
--
--   TF_STATE_BUCKET=<bucket> npm run db:run -- sh -c 'psql "$DATABASE_URL" -f scripts/malafat-only-accounts.sql'
--
-- Only Malafat: no password the person chose (the one Malafat gave is random), no passkey, not made by the phone's emailed
-- code, and at least one completed Malafat sign-in. Run it before the release that turns EMAIL_FIRST_SIGN_IN on and
-- tell each person that the email code works for them.
SELECT u.id,
       u.email,
       u."lastSignInAt",
       (SELECT count(*) FROM malafat_sign_ins m WHERE m."userId" = u.id AND m.outcome = 'signed_in') AS malafat_sign_ins
FROM users u
WHERE u."passwordChosen" = false
  AND u."signedUpVia" IS DISTINCT FROM 'DEVICE_CODE'
  AND NOT EXISTS (SELECT 1 FROM passkeys p WHERE p."userId" = u.id)
  AND EXISTS (SELECT 1 FROM malafat_sign_ins m WHERE m."userId" = u.id AND m.outcome = 'signed_in')
ORDER BY u."lastSignInAt" DESC NULLS LAST;
