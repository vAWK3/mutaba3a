-- MUT-1825 (epic MUT-1401): a cheque may carry the bank's name as typed, for a bank outside the Israeli list. Additive, nullable.
ALTER TABLE "cheques" ADD COLUMN "bankName" VARCHAR(60);
