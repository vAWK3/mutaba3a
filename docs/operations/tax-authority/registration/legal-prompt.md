# Prompt for Claude (legal): Basel Sader's software registration with the Israel Tax Authority

Paste everything below the line into the legal Claude session. Attach: the Form 511 PDF
(`טופס-נלווה-לבקשה-טופס-511-מונגש-1.pdf`), `form-511-draft.md`, the simulator screens
(`../uniform-file/simulator-report-2026-12-03-*.png`), and the uniform-file README.

---

You are helping **Basel Sader (באסל סאדר, ת.ז. ⚠[id_number], הארון אל-רשיד 10, ירושלים 9591310), as an individual software house,** register the invoicing
and bookkeeping software **MTB3A** with the Israel Tax Authority under הוראות מס הכנסה (ניהול פנקסי חשבונות),
תשל"ג-1973, הוראה 36, נספח ה. Draft the legal documents and answer the legal questions below. Write the documents in formal
Hebrew, ready to sign. Mark anything you can't settle from the facts given with **[לבירור]** and say what is missing.

**Facts.**
- **Ownership:** Basel Sader personally owns the software and its IP (his decision of 2026-12-23, internal MUT-700). He
  wrote the code himself, and a drafted assignment to Barmajiyat Ltd was never signed. Confirm that he holds the rights.
  Basel is also the registered software house and the signer of issued documents (his own name), and signs the Tax
  Authority's SHAAM Open API documents (commitment letter and security appendix) himself.
- **Seller:** Barmajiyat Ltd (UK, company 17082456, 65 London Wall, London), whose sole director is Basel, sells
  subscriptions under a licence from Basel that is still to be written (internal MUT-748).
- **What MTB3A is:** a web service with iOS and Android apps.
  - It issues חשבונית עסקה (code 300), חשבונית מס (305), חשבונית מס/קבלה (320), חשבונית מס/זיכוי (330) and קבלה (400).
  - It requests allocation numbers, signs issued PDFs electronically and sends them by email or link.
  - It keeps double-entry books (being built) and exports the uniform file 1.31.
  - It runs on Google Cloud, region me-west1 (Tel Aviv, Israel): application servers, database, stored files and daily
    backups (ADR-433, from the move MUT-1212). A weekly encrypted copy goes to Amazon Web Services, region il-central-1
    (Tel Aviv, Israel), a different company and a different data centre; the encryption key is held by MTB3A only.
  - Optional AI reading of a receipt (off until the business turns it on, paid plans): the image is processed by Google's
    Vertex AI service in the EU, which keeps nothing. The books themselves stay in Israel.
- **Customers:** businesses in Israel subscribe; they contract with Barmajiyat Ltd, which sells MTB3A to everyone and collects through Stripe (Basel's decision of 2026-12-08: no company split; Narabnd Studio Ltd has no role). There is a free plan (3 documents
  a month, no Tax Authority connection).
- **Simulator:** the uniform-file simulator run on 2026-12-03 (receipt 031220261230) passes every check except A000 field
  1006, the registration number, which is all zeros because no number has been issued yet.

**Documents to draft.**
1. **תוספת 1:** the registration request and the affidavit (תצהיר) for Basel as signatory, an individual, in the form Appendix E requires.
2. **התחייבות יצרן תוכנה בעת בקשה לרישום תוכנה:** Basel's undertaking as the software house.
3. **הצהרה בדבר החלת מודול קבצים במבנה אחיד, גירסה 1.31:** the declaration that the uniform-file module is implemented.
4. **A non-exclusive licence from Basel Sader to Barmajiyat Ltd to sell MTB3A** (internal tickets MUT-700, MUT-748).
   - Barmajiyat may sell subscriptions, collect payment and give commercial service. Basel keeps all rights, the
     registration, the keys and the certificate. Cover the price between them and its tax treatment, and what happens to
     customers, accounts and data if the arrangement ends.
   - The SHAAM commitment letter 5(2) forbids sub-licensing the Tax Authority services, so the licence must exclude SHAAM
     access.
   - Basel signs for both sides: draft the director's resolution that records his interest.
5. **Confidentiality letters** for anyone acting for Basel as the software house with access to the system (SHAAM security appendix 1–3),
   including contractors and Basel himself (Barmajiyat's sole director; it has none in France or Israel).

**Questions to answer.**
1. **Registration timing.** May MTB3A be marketed, or used by its own customers to issue documents, before the
   registration certificate is issued (Appendix E; internal MUT-639)? If not, what is allowed meanwhile?
2. **The simulator report.** Form 511 section ד asks for a "דוח מסכם (תקין)". Will the Tax Authority accept our report,
   whose only error is the zero registration number? If not, what is the usual way to produce it before a number exists?
   Draft the email to the software-registration unit that asks this.
3. **Versions.** MTB3A deploys continuously. What counts as a new version that needs re-registration or notice under
   Appendix E (c)(2)? Can we register a stable "issuing core" version (1.0.0) and change the rest freely?
4. **"תוכנה מגויירת."** The software was written by Basel himself for the Israeli rules, is registered by him personally, and is sold by a UK company (Barmajiyat). Is that "an overseas manufacturer's software converted to Israeli law" (Form 511 section ז), or "no"?
5. **Backups in Israel.** Instruction 25(a) says records are kept at the business's address or at another place in Israel
   or the Area that it notified its assessing officer of in writing. Do the two Israeli places above (Google Cloud
   me-west1, and a weekly copy at AWS il-central-1) meet it? Is a second cloud provider in Tel Aviv a "different place"?
   Draft the notice letter a business sends its assessing officer (template: `notice-letter-he.md`).
6. **Electronic documents (Instruction 18B).** For PDFs sent by email or link and signed with the software house's certificate (whose name it carries is open, MUT-700):
   does the duty to give prior notice and to sign sit with the issuing business or with the software? What must the
   terms of service say?
7. **The bound customer register** (פנקס לקוחות כרוך) that a software house must keep. What must it contain, and is an
   electronic register acceptable?
8. **The stamp.** The SHAAM security appendix's signature block asks for "חותמת + חתימה". Basel signs as an individual, with no company. Is a stamp legally
   required, or is it enough for him to sign with his name?

9. **Receipt reading in the EU (MUT-732 lawyer Q9, MUT-1213).** For a business that turns on AI reading, one receipt image
   is processed by Google's Vertex AI service in the EU, nothing stored there. The books stay in Israel. Is that
   acceptable under Instruction 25 and the transfer regulations, or must AI reading stay off for Israeli businesses?

Give the documents first, then the answers. For each answer, give a recommendation and the source it rests on.
