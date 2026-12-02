# Partner program: adviser's written advice (MUT-585)

Rewards are cash, paid by hand against the partner's invoice, amounts set offline (Basel, 2026-11-07). **No cash goes to any partner before this page is filled and MUT-585 is Done.**

Status: OPEN. The answers are Basel's: they come from his adviser. Each answer goes under its question, with the adviser's name, the date and where the written advice is kept (a link or a file in the legal folder). The partner terms (`src/content/legal/partner-terms/`, draft) and the privacy paragraph (`docs/legal/drafts/privacy-partner-attribution.md`) are reviewed against these answers.

## 1. CPA conduct rules (ICPAS)

Rule 12 restricts giving a benefit to obtain accounting work; compensation from a third party is a topic for the ethics committee.

- Does a CPA who takes a referral fee from a software vendor have to tell the client?
- Should the product say "Your accountant is an MTB3A partner"? (Terms section 1 only says partners keep to their profession's rules; the product shows clients nothing.)
- Bookkeepers and tax advisers fall under different rules: what applies to each?

**Answer:** _pending adviser_

## 2. Invoicing and tax

- The partner's tax invoice (חשבונית מס) and VAT.
- Withholding tax (ניכוי במקור), unless the partner holds an exemption.
- Partners in the Palestinian Authority or Jordan.

**Answer:** _pending adviser_

## 3. Which entity pays

Barmajiyat Ltd sells subscriptions on Stripe; Narabnd owns MTB3A (MUT-700).

- Which entity pays the partner, and how the payment is booked.

**Answer:** _pending adviser_

## Where the answers change the product

- Question 1 may add a disclosure line to the partner terms (section 1) or to the product. Either is a new terms version, accepted again by every partner (`CURRENT_PARTNER_TERMS`, `server/src/partners/terms.ts`).
- If the adviser approves the terms as written, the operator makes them final in Operator › Partners, with no deploy (MUT-1065): until then nobody can accept them and the page says draft. If the adviser changes the wording, that is a new version in a normal release (`docs/operations/before-release.md`, MUT-1065), then marked final the same way.
- Questions 2 and 3 change the arrangement made with each partner, outside the product; the terms promise no amount.
