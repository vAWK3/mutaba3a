# MUT-2291 and MUT-2244: copy for review

Draft, 2026-12-19. Nothing here is approved: Hebrew and Arabic wait for Basel or a native reviewer.

## MUT-2291: Hebrew glossary guard

`npm run i18n:glossary` already exits 0 on mac-main ce16333d0 (0 failing, 1621 reported; 194 of them in `src/hosted/i18n/he.json`). Reported hits are words of rows whose sweep ticket has not listed the surface in `FAIL_SURFACES` yet, and personal-profile words that stay on purpose (MUT-2031, ADR-644). Nothing was rewritten and the guard was not touched. `--fail` (every hit fails) reports 323 problems across he, ar, en and mail copy: that is the sweep backlog, not this ticket.

No Hebrew string was changed for the guard. The Hebrew strings changed in this branch:

| Key | Old | New | Why |
|---|---|---|---|
| `hosted.pageLayout.pages.one` | (missing) | עמוד אחד | he.json missed Hebrew plural forms; `parity.test.ts` failed on mac-main |
| `hosted.pageLayout.pages.two` | (missing) | שני עמודים | same |

The same parity test also failed for `ar` (`hosted.pageLayout.pages` lacked `zero` and `one`): added `zero` «{count} صفحة» and `one` «صفحة واحدة». The Latin-only check in `parity.test.ts` now lets the page-size names and unit `A4`, `Letter`, `pt` stay Latin (they were already Latin in ar).

## Needs approval: common password refused (MUT-2244, ADR-697)

Key `hosted.setup.common`, shown under the new-password field on `/setup` (set, reset, sign-up) and in the Change password drawer when the server answers 422 `VALIDATION_FAILED` with `details.reason` `PASSWORD_COMMON`.

| Language | Draft |
|---|---|
| ar | اختر كلمة مرور أقل شيوعًا. |
| en | Choose a less common password. |
| he | יש לבחור סיסמה פחות נפוצה. |

Words: كلمة المرور / סיסמה / Password are the glossary row `password`. No new term. Hebrew uses the plural-imperative-free "יש לבחור" form (D15, no pronoun). Arabic: MSA, common word شائع; one line, no explanation (UI copy rule).
