-- MUT-1784: the verified address of the connected Barmajiyat account, as last seen at a sign-in. Additive, nullable.
ALTER TABLE "barmajiyat_identities" ADD COLUMN "email" VARCHAR(320);
