# ADR draft: Electronic Form 101 (MUT-1887, epic MUT-1884)

Draft from the epic-ops planner, 2026-12-13. The MUT-1901 builder copies it into `.claude/DECISIONS.md` with the next free ADR number at merge (numbers move fast; don't reserve one here).

**Context.** The Tax Authority's rules for electronic Form 101 (12 Jan 2026, ref 2026-000058) let an employer collect Form 101 electronically only through a registered system. Brief: `.claude/designs/mut-1887-electronic-form-101.md`. Basel picked flow B (stepper) on 2026-12-13.

**Decisions.**
1. One Form 101 model: a version row per form (`Form101Version`), all versions kept, current = latest ACCEPTED (derived). MUT-1429's light form is not built separately (pending Basel's yes in the inbox; recommended).
2. Appendix A is a data table (`server/src/payroll/form101/fields.ts`) driving a pure rules engine shared by server (authoritative) and portal (instant feedback, via the ESLint allowlist). The system spec document is generated from the same table.
3. Employee identity is payroll-scoped: invitation link (HMAC digest, 14 days) + personal passcode + 6-digit code by SMS or e-mail; passcode re-entered before lock. Not a Barmajiyat Identity user (ADR-541/543); folds into employee accounts if MUT-1001 brings them.
4. Employer signing sits behind a `Form101Signer` port. **U** (default): the employer signs the locked PDF with their own approved certificate and uploads it; the server verifies the incremental update, the signature and the chain against configured Israeli licensed CA anchors. **A**: Narabnd's PAdES certificate on the employer's behalf, off until the Tax Authority confirms (accountant question 6). Which is on first: Basel's inbox decision.
5. Sensitive fields sealed with the payroll PII key; never in logs, Sentry, analytics, audit payloads (ADR-396). Retention with the employee.
6. ADR-395 amendment: an accountant's payroll grant includes Form 101 review, audited under the accountant's id (pending Basel's yes; built as yes).
7. Flags: `FORM_101` (under `PAYROLL`, off until the registration is approved and the data-protection review is done), `FORM_101_SIGNER`, `FORM_101_SIGNER_A`.

**Consequences.** Marketing may not name the system as approved until the Tax Authority lists it. A rules update is a table diff + a new spec version + a register row.
