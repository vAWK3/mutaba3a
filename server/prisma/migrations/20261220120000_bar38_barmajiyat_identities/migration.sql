-- BAR-38 (ADR-711 d5, epic BAR-37): the link between an MTB3A person and their Barmajiyat Identity uid. Additive: one table.
CREATE TABLE "barmajiyat_identities" (
    "id" UUID NOT NULL,
    "uid" VARCHAR(128) NOT NULL,
    "userId" UUID NOT NULL,
    "proof" VARCHAR(16) NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "barmajiyat_identities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "barmajiyat_identities_proof" CHECK ("proof" IN ('PASSWORD', 'EMAIL', 'OPERATOR'))
);

CREATE UNIQUE INDEX "barmajiyat_identities_uid_key" ON "barmajiyat_identities"("uid");
CREATE UNIQUE INDEX "barmajiyat_identities_userId_key" ON "barmajiyat_identities"("userId");

ALTER TABLE "barmajiyat_identities" ADD CONSTRAINT "barmajiyat_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
