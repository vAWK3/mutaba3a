# MUT-2041: the server and portal today (mini-crm origin/mac-main 9277971ac)

`S` = `server/src`.

## Routes, permissions
- Route files `S/routes/*.ts` export `xRoutes(store)` (`OpenAPIHono<AppEnv>`, `createRoute`), mounted in `S/app.ts`. Profile-in-path routes join a `*_ORGANIZATION_INDEPENDENT_ROUTES` set (merged at app.ts ~800).
- Closest precedent: `S/routes/period-status.ts` (MUT-603) `GET /v1/profiles/{profileId}/period-status`: `ownedProfileOf(store, user.id, profileId)` (`S/personal-profile.ts`, owners + co-owners; 404 unknown, 403 NOT_OWNER), `SESSION_ONLY` security, `Promise.all` over `store.reminders.*`, `store.vatPeriods.*`.
- Header-profile routes: `X-Mutaba3a-Profile`, `requireScope`, `resolveProfileAccess` (middleware.ts ~743); firm submitter refused via `roleNotPermitted` (see `S/routes/needs-receipt.ts`). `canIssueOn` for issuing.
- Profile type: `Organization.profileType` PERSONAL/BUSINESS; firm = `isMalafatFirm(org)` or team-enabled business (`S/firm.ts`: `profileTypeOf`, `isBusinessProfile`, `teamFeaturesOn`).
- OpenAPI: `npm --prefix server run openapi:generate|openapi:check` → `server/openapi/openapi.yaml`; web types `npm run hosted:types` → `src/hosted/api/schema.d.ts`.

## Card sources (no server aggregate exists)
| Card | Source | Cost |
|---|---|---|
| To issue | `toIssueListOf(store, org)` `S/issuing/issuer-pack.ts`; `S/routes/documents-due.ts` (`dueBackingsOf`), `S/issuing/derive-states.ts` (ADR-619); gate `invoicingOn` | moderate |
| Needs receipt | `store.expenses.needsReceiptCounts`, `store.payments.statementIncomeWithoutInvoiceCounts` | cheap |
| Receipts waiting / VAT missing receipts | `store.reminders.periodCounts`, `store.expenseReceipts.countByFilingStatus` | cheap |
| Overdue owed | `store.reminders.overdueCustomerCount`; list via `GET /v1/receivables`; portal `src/hosted/data/homeTodo.ts` (OVERDUE_SHOWN = 3) | count cheap, list moderate |
| Books check | `store.booksCheck.latest(orgId)` (`S/routes/books-check.ts`) | cheap |
| Cheques to clear | `S/cheques/service.ts`, `states.ts`; CHEQUE_REMINDER_DAYS = 60 in period-status | moderate; needs a "due" query |
| Bills due | `GET /v1/bills?dueOnOrBefore=` (`S/routes/bills.ts`), `S/bills/aging.ts` | moderate |
| Business details missing | `setupMissing` / `detailsGaps` in `S/routes/issuing.ts` (~330); `taxIdentityGaps` under TAX_DETAILS_REQUIRED | cheap |
| VAT period due | `currentPeriod`, `recordsDueDate` (`S/reminders/periods.ts`), `vatPeriods.*`, logic inside the period-status handler (lift it into a shared function) | cheap |
| Accountant unread | `unreadFromThreads(store, userId)` (`S/accountant-messages/received-from-threads.ts`), `/v1/me.accountantUnread` behind `accountantThreadsOn` | cheap |
| Document inquiries | `SupportThread.kind = document_inquiry`; needs a per-profile unread count query (unreadByProfile reads the `accountant` kind) | new query |
| Accountant requests | `GET /v1/me/accountant-requests` (person-level) | cheap |
| Nudges | `S/get-started/facts.ts` `getStartedFactsOf` (business, hasClient, hasExpense, scanned, accountantInvited), person-level | moderate |

## Portal to-dos builder (reuse its rules, don't re-derive)
`src/hosted/pages/home/HomeTodo.tsx` (MUT-657 "Two lanes") composes client hooks: `useDocumentsDueCount`, `useNeedsReceipt`, `useBillsDue`/`homeBillsDue`, `useBooksCheckCount`, `usePeriodStatus`, `useCurrentVatPeriod`, `useReviewCounts`, `AccountantRequestCards`, `GetStartedCard`, `OverdueGroup` (`data/homeTodo.ts`), `billRules`, `periodCardRules.ts`. The server Home route must use the same thresholds; move shared pure rules into `src/lib/**` or `server/src/**` shared modules as the code allows (the portal may not import server code; a pure rules module under `src/lib` imported by both, or server-side duplication guarded by a parity test).

## Flags
Env flag pattern (`SECTION_TOOLS` precedent): `S/config.ts`, `S/index.ts` → `createApp`, `S/app.ts` deps, `S/app-shell.ts` (`c.set`), `S/auth/middleware.ts` `AppEnv`, `S/routes/me.ts` (push `business_home` into `features`), terraform `variables.tf` + `main.tf`, `server/.env.example`, `server/.env.next-release-flags` (with a `# MUT-… ` comment), and an entry in `docs/operations/before-release.md`.

## Signed-out local mode
`src/hosted/local/createLocalApp.ts` mounts `PORTAL_ROUTES` (`S/routes/portal-routes.ts`) only. Signed-out keeps the keypad (ADR-601), so the Home route is not added there; the phone never calls it signed out.

## Analytics
`docs/analytics/events.json` (2.171.0): `{emitters, description, properties}`; each surface drops unlisted events, so the contract lands first and the phone copy re-syncs (sha in the phone README).

## Unread / notifications
No notifications table. `SupportThread` (kind support/accountant/document_inquiry/access_request) + `SupportThreadRead (threadId, userId, seenAt)` per person; `AccountantMessage*Delivery`; `AccountantClientRequest`; `PushDevice`; `EventPush.send` (ADR-531 events receipts_ready, accountant_accepted, receipts_asked, period_ready); reminders in `store.reminders`.

## QA
Portal QA in `qa/features/portal/` (and `portal-live`); phone QA lives in the Flutter repo.
