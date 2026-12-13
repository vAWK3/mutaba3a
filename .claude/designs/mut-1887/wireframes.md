# MUT-1887 wireframes: note

File: `wireframes.html` (open in a browser; self-contained). Source: `.claude/designs/mut-1887-electronic-form-101.md`, DESIGN.md, COMPONENT_REGISTRY.md, MUT-1887/1429/989. Draft; Basel approves before any build.

## What is drawn (desktop = portal, phone = Flutter app, each screen)

| # | Screen | Surface |
|---|---|---|
| 0 | Three structures for the main flow | choice |
| S1 | Employer's Form 101 invitation | drawer on Payroll |
| S2, S3 | Employee: set passcode, then the code (second step), lockout state | public route / app |
| S4, S5, S6 | Carry-over parts ב, ג, ו, each confirmed before the next | stepper |
| S7, S8, S9 | Parts ד·ה, ח (missing attachment blocks), ט, with mandatory marks per Appendix A | stepper |
| S10 | Declaration (Hebrew as worded, Arabic/English as aids), tick, passcode again, send | stepper |
| S11, S12, S13 | Result: sent, accepted (signed PDF, validation date), rejected (reason) | employee |
| S14, S15, S16 | Employer: review queue, review drawer (accept and sign / reject), version archive | drawers |

## The three structures (recommendation: B)

- **A, one long form:** fewest screens; on a phone "confirm before moving on" is weak.
- **B, stepper, one part per screen (recommended):** the rule's per-part confirmation is the screen itself; phone-first. It is a route, not a drawer: the drawer-first rule covers the owner's screens, this is the employee's own task page (like `/share`). Basel to confirm that reading.
- **C, checklist with a drawer per part:** drawer-first, but back to the list after each part and an easier skip.

## Choices I made (redirect any)

- Seven steps, not eight: part ה (other income) is a conditional block on part ד's screen, since it depends on ד.
- Part ז is not a screen: it is the rule "new form at start, yearly, and on change", i.e. the versions.
- "Needs review" is the row's action button, not a chip. Chips are only for problem states: Missing form, Defective, Rejected, a required attachment missing.
- Part ג is hidden for passport holders; ח is shown to ID holders only; ו only when married (S5, S6, S8 notes).
- The signer is invisible on screen: S15's "accept and sign" calls the `Form101Signer` port. Q1 (whether the software house's certificate may sign for the employer) changes only the adapter, not any screen.
- Sample data is masked (last four digits). Dates use Levantine months and Western digits; times 24-hour. Sample tax year 2027, carried from 2026 (no link to the MUT-1888 filing year decision).
- Part ח's item numbering and the phone/mobile mandatory flags are placeholders until Q4 is checked against the printed Appendix A.

## Reused components

Drawer and `Drawer size="wide"` (S1, S14, S15; the review drawer follows the "review beside an original" pattern), banner slot (`hp-banner-error/info`), `RowButton`-style rows, `InPlaceConfirm` for reject, `CodeReveal`-like digit boxes (S3), `Scene` not used. Icons from the existing set: `LockIcon`, `AlertIcon`, `InfoIcon`.

## Icons needing Claude Design (not drawn)

attach file, download PDF, show/hide passcode, view whole form (document), version-archive list.

## Copy

All Arabic and English is draft: run `arabic-copy-pass` (and `/slopmonster` for English), then Basel's approval. The Hebrew declaration and the "valid only after the employer's signature" line are the Tax Authority's wording and are not edited; the employer's name fills «שם המעסיק» at render. "Defective" in Hebrew (פגום) should be checked against the rules' own term. Arabic part names (الإعفاءات والتخفيضات, etc.) are drafts.

## Analytics (per screen, full table in the HTML section 8)

From the brief: `form101_invited` (S1), `form101_started` (after sign-in), `form101_sent` (S10), `form101_accepted`, `form101_rejected` (S15); properties only `taxYear`, `carryOver`. Proposed, need Basel's yes: `form101_signin_locked`, `form101_part_confirmed {part}`, `form101_pdf_downloaded`, `form101_review_opened`, `form101_defective_seen`. No names, IDs, form content or rejection reasons in any event.

## Not done

No application code. QA scenarios are the brief's 15; this note adds none. Not pushed.
