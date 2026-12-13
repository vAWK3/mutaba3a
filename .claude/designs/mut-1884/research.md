# MUT-1884 research: Tax Authority approvals (epic planner, 2026-12-13)

Written by epic-ops planner plan-mut-1884. Scope of research: the first approval to build, electronic Form 101 (MUT-1887). Remote signing (MUT-1889) waits for the Tax Authority's remote-signing rules (Basel sends them 2026-12-14); annual reports (MUT-1891) wait for the ledger (MUT-1277, Backlog). The rules checklist and data model are in `../mut-1887-electronic-form-101.md`; this file does not repeat them.

## Usage today

- No PostHog data exists for Form 101: the feature does not exist. Payroll itself (`PAYROLL` flag, MUT-989 In Progress) sends `payroll_*` events; the pilot has one accountant who runs payroll for clients (memory: mtb3a-epic-order). No numbers are claimed here.
- Today the employer or accountant collects paper Form 101s by WhatsApp photo or PDF (the MUT-989 problem statement).

## The person's life

- **Employee:** gets a link from the employer at hiring and every January (and on any change: marriage, a child, a move). Fills it on a phone, often at home in the evening, with the ID card and children's details at hand, photographing certificates with the camera. Arabic or Hebrew reader; the declaration they sign is Hebrew. Has no MTB3A account and never will need one for this.
- **Employer (small business owner):** wants every employee's form in before the first payslip of the year, and wants to know who is missing. Checks attachments, accepts or rejects. Rarely holds a qualified signing certificate (smart card).
- **Accountant:** runs payroll for several client businesses; reviews forms on their behalf and chases the missing ones.

## Similar products (verified pages marked SAW)

| Product | Employee entry | Employer signature | Notes |
|---|---|---|---|
| ovdim.io (SAW, docs "חיתום אלקטרוני") | Dedicated link; one-time code by SMS or e-mail; employee need not be pre-created | **The employer's own approved certificate, usually a smart card:** download the PDF, sign locally (Adobe, Foxit, ComsignTrust), upload; the system checks it is the employee-approved file and carries an approved signature, then notifies the employee. Quote: «המעסיק צריך לחתום את קובץ ה-PDF של הטופס עם חתימה אלקטרונית מאושרת» | Mid-year update forms free; the homepage also claims a "secure signing server" without saying whose certificate |
| TimeWatch (SAW, KB) | Employee's personal interface (since 2023) | A tutorial titled «חתימת המעסיק על טופס 101 - חתימה שאינה אלקטרונית מאושרת»: they offer a non-approved signature path too | Short KB page; details only in video |
| EasyDo (partly SAW) | Invitation or shared link (WhatsApp, site link); phone; camera for attachments; signs with finger or mouse | "approved digital signature", issuer not named | Keeps the data "to ease next year's form" (carry-over) |
| Hilan, Michpal, Synel (payroll houses) | Not verified this pass | Not verified | The large payroll houses run their own employee portals |

Not verified: whether the Tax Authority's approved list (p. 4 of the 2026 rules) includes vendors that sign with the software house's certificate. That is exactly Q1.

## Content

- The words employees know: «טופס 101», «כרטיס עובד», «נקודות זיכוי», «תיאום מס». In Arabic, Israeli Arab employees say «فورم 101» or «نموذج 101»; credit points «نقاط الاستحقاق/نقاط زيكوي» are commonly said in Hebrew. The copy deck (ux.md) keeps «نموذج 101» and gives the Hebrew term beside part names where the Tax Authority's term is what people search.
- Notifications competitors send: "your form was received", "approved", "rejected: <reason>". Minimal copy fits Basel's rule.

## Steal / avoid

1. **Steal (ovdim.io):** the employee needs no account: link + one-time code. Matches our payroll-scoped identity.
2. **Steal (ovdim.io):** an *upload-a-signed-PDF* path for the employer, with the server verifying the signature and that the file is the employee-locked form. We already have PAdES verification (`server/src/issuing/pdf/sign/verify.ts`). This is the proven compliant route if the Tax Authority refuses our certificate signing for the employer (Q1).
3. **Steal (EasyDo):** camera-first attachments on the phone; keep last year's data for carry-over (the rules allow it per part).
4. **Avoid (TimeWatch):** a "non-approved signature" path. It is not what rule ב.2.ח says; we don't offer it.
5. **Avoid:** marketing a system as "approved" before the Tax Authority lists it (register rule; ovdim/EasyDo pages show the ambiguity).

## What this changes in the plan

The employer-signing step gets two adapters behind the `Form101Signer` port: **A** (Narabnd's PAdES certificate on the employer's behalf, needs the Tax Authority's yes) and **U** (the employer uploads the PDF signed with their own approved certificate; server verifies). U changes the review drawer (download, sign elsewhere, upload), so which one ships first is a product question for Basel (inbox). The planner recommends building U first, because it is compliant without waiting on Q1, and A when Q1 is answered.

Sources: https://ovdim.io/ , https://ovdim.io/docs/טפסי-101/חיתום-אלקטרוני/ , https://kb.timewatch.co.il (Form 101 article), https://easydo.co.il/טופס-101-דיגיטלי/ , read 2026-12-13.
