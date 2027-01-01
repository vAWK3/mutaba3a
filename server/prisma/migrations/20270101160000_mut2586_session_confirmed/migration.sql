-- MUT-2586: when this session last confirmed the person on the Barmajiyat page. Additive, nullable.
ALTER TABLE "sessions" ADD COLUMN "confirmedAt" TIMESTAMP(3);
