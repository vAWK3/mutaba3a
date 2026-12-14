# Partner program: Basel's answers (MUT-585)

Rewards are cash, paid by hand against the partner's invoice, amounts set offline (Basel, 2026-11-07). **No cash goes to any partner before this page is filled and MUT-585 is Done.**

Status: ANSWERED. Basel decided all three questions himself on 2026-12-08, with no adviser's written advice; the source is Basel in the epic-builder session. If an adviser's written advice arrives later, it goes under the question with the adviser's name, the date and where it is kept. The partner terms (`src/content/legal/partner-terms/`, draft) and the privacy paragraph (`docs/legal/drafts/privacy-partner-attribution.md`) are reviewed against these answers.

## 1. CPA conduct rules (ICPAS)

Rule 12 restricts giving a benefit to obtain accounting work; compensation from a third party is a topic for the ethics committee.

- Does a CPA who takes a referral fee from a software vendor have to tell the client?
- Should the product say "Your accountant is an MTB3A partner"? (Terms section 1 only says partners keep to their profession's rules; the product shows clients nothing.)
- Bookkeepers and tax advisers fall under different rules: what applies to each?

**Answer (Basel, 2026-12-08; his own decision, no adviser's written advice; source: Basel in the epic-builder session):**

- a. Disclosing the referral fee to the client is the professional's own concern. MTB3A does not require it.
- b. Yes: the product says "Your accountant is an MTB3A partner", also for marketing. MTB3A becomes a trust mark for accountants (ticket in epic MUT-579).
- c. Each professional applies their own profession's standards. MTB3A is software and does not police them; our liability is limited to the software and technology we provide.

## 2. Invoicing and tax

- The partner's tax invoice (חשבונית מס) and VAT.
- Withholding tax (ניכוי במקור), unless the partner holds an exemption.
- Partners in the Palestinian Authority or Jordan.

**Answer (Basel, 2026-12-08; his own decision, no adviser's written advice; source: Basel in the epic-builder session):**

- a. Yes: partners invoice us with VAT for Israeli partners and without VAT for foreign ones.
- b. Yes: we ask for a withholding exemption certificate; without one we withhold 10%.
- c. Nothing changes for PA or Jordan partners. We do not manage their legal responsibility; each partner bears their own risk, and selling software and paying partners is fine for us.

## 3. Which entity pays

Barmajiyat Ltd sells subscriptions on Stripe and owns MTB3A; Basel Sader personally is the Tax Authority software house (MUT-700).

- Which entity pays the partner, and how the payment is booked.

**Answer (Basel, 2026-12-08):** Barmajiyat Ltd pays the partners. The terms name no payer ("the company that operates MTB3A"), so the text is unchanged.

## Approval

Basel approved the partner terms version 2026-12-08 as written, on 2026-12-08, and wants them final. The operator marks them final in Operator › Partners (MUT-1065) after this release deploys; it can only be set once this version is live.

## Where the answers change the product

- Questions 1 and 2 are in the partner terms version 2026-12-08 (DRAFT until the operator marks it final): own-profession standards (section 1), VAT and the 10% withholding (section 4), consent to "Your accountant is an MTB3A partner" (section 6), liability limited to the software and technology (section 7). Every partner accepts it again (`CURRENT_PARTNER_TERMS`, `server/src/partners/terms.ts`).
- If the adviser approves the terms as written, the operator makes them final in Operator › Partners, with no deploy (MUT-1065): until then nobody can accept them and the page says draft. If the adviser changes the wording, that is a new version in a normal release (`docs/operations/before-release.md`, MUT-1065), then marked final the same way.
- Questions 2 and 3 change the arrangement made with each partner, outside the product; the terms promise no amount.
