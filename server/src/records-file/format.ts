/**
 * The records file's format: bumped whenever a field of `LocalSnapshotMaps` (repositories/memory.ts) changes shape. In a
 * module of its own so the portal's Download (`src/hosted/recordsExport/`) reads it without the in-memory store (MUT-2548).
 * 2 (MUT-300): `orgs` gained `firmEnabledAt`, `firmRequestedAt` and `firmRequestedByUserId`; `members` gained `role`.
 * 3 (MUT-255): `expReceipts` gained `filingStatus`, `receivedOn`, `suggested`, `approved`, `approvedAt`,
 *   `approvedByUserId` and `version`, and `expenseId` may be null (a To-review receipt).
 * 4 (MUT-366): `people` gained `emailVerifiedAt`.
 * 5 (MUT-418): `people` gained `trialPrompt`.
 * 6 (MUT-254): new `vendors` and `vendorNames` maps; `exps` gained `vendorId`.
 * 7 (MUT-333): `people` gained `closure`.
 * 8 (MUT-459): `people` gained `operatorAt`.
 * 9 (MUT-478): `recs` gained `number`; `counters` gained `${organizationId}:CHG:${year}` keys.
 * 10 (MUT-480): `credits` gained `reasonCode`; `supps` gained `reasonCode`, `appliedGrossMinor` and `creditedMinor`.
 * 11 (MUT-481): `pays` gained `receiptNumber`.
 * 12 (MUT-479): `props` gained `agreementType` and `draft`.
 * 13 (MUT-443): `pays` gained `reversalReasonCode`.
 * 14 (MUT-302): `exps` gained `vatTreatment`, `vatRateBasisPoints`, `netMinor` and `vatMinor`.
 * 15 (MUT-303): `vendors` gained `lastCurrency`, `lastVatTreatment` and `lastVatRateBasisPoints`.
 * 16 (MUT-557): `exps` gained `allocationNumber`.
 * 17 (MUT-593): `ints` gained `delegationEnabledAt` and `delegationEnabledBy`.
 * 18 (MUT-594): `orgs` gained `memberSyncAt`.
 * 19 (MUT-596): `people` gained `passwordChosen`.
 * 20 (MUT-535): `people` gained `monthlySummaryMail`.
 * 21 (MUT-642): `custs` gained `taxId` and `address`.
 * 22 (MUT-660): `custs` gained `documentsPreference`; `recs` and `pays` gained `notForInvoice`.
 *    MUT-643 (same unreleased version): a new `refunds` map.
 * 23 (ADR-279): `people` gained `offerMail`.
 * 24 (MUT-675): `people` gained `getStartedDismissedAt`.
 * 25 (MUT-788, MUT-787 accountantAt): `orgs` gained `addressLine1`, `city`, `postalCode`, `addressCountry`; `people` gained `businessAt` and `accountantAt`.
 * 26 (MUT-787): `people` gained `privateChosenAt`.
 * 27 (MUT-762): `people` gained `phone`.
 * 30 (MUT-1456, ADR-475): `projs` gained `startOn`, `endOn` and `notes`.
 * 31 (MUT-1472, ADR-482): a new `paymentAccounts` map; `exps` and `pays` gained an optional `paymentAccountId`.
 * 32 (MUT-1606, ADR-488): `paymentAccounts` gained `bankName`, `branchCode`, `accountNumber`, `holderName`, `iban` and
 *    `onDocuments`. (`orgs` gained an optional `customersPayByTransfer`, written only once answered.)
 * 33 (MUT-1621): `custs` gained `kind` and `contactName`.
 * 34 (MUT-1443, ADR-493): a new `cheques` map; `recs` gained an optional `bouncedChequeId`.
 * 35 (MUT-1639, ADR-501): `paymentAccounts` gained `issuer`.
 * 36 (MUT-1654): `people` gained `booksCheckWindow`.
 * 37 (MUT-960, ADR-512): `orgs` lost `firmEnabledAt`, `firmRequestedAt` and `firmRequestedByUserId` (the firm flag and
 *    its request are retired), so a build that still reads them refuses a newer file instead of misreading it.
 * 38 (MUT-1727, ADR-512): `agrs` gained `intervalMonths` (1 on every agreement a device holds) and `officeClientId` (null).
 * 39 (MUT-1825): `cheques` gained `bankName` (null on every cheque a device holds).
 * 41 (MUT-1866): `custs` gained `country` (null on every customer a device holds: the issuer's country).
 * 42 (MUT-2088, ADR-640): `paymentAccounts` gained `statementDay` (null on every account a device holds: learning).
 * 43 (MUT-2136, ADR-648): `expCats` gained `groupKey` (null on every category a device holds: resolved
 *    from the preset entry). (`orgs` gained an optional `categoriesReviewedAt`, written only once set.)
 * 44 (MUT-1899, ADR-662 d7): `orgs` gained `moneyOwnerMtb3aAt` (null on every profile a device holds).
 * 45 (MUT-2057, ADR-670): `cheques` gained `returnedOn`, `returnReasonCode`, `returnReasonNote`, `bankFeeMinor`,
 *    `bankFeeCurrency` and `feeExpenseId` (null on every cheque a device holds).
 * 46 (MUT-1456, ADR-475): a new `groupProjects` map, which project each expense group became (empty until projects are on).
 * 47 (MUT-1515, ADR-743): new `budgets`, `budgetLines`, `budgetLineChanges` and `budgetSettings` maps.
 * 48 (MUT-2456, ADR-750): new `savingsGoals` and `savingsGoalEntries` maps.
 * 49 (MUT-2452, ADR-750): a new `ownWithdrawals` map.
 * 50 (MUT-2458, ADR-750): `savingsGoals` gained `stillSetAsideOn` (null before the first answer), and `savingsGoalEntries` the
 *    kind SKIP, with an amount of 0.
 * 51 (MUT-2462, ADR-777): a new `regularItems` map.
 * 52 (MUT-2612, ADR-793): `projs` gained `isMatter` (absent on an older file = a project).
 * 53 (MUT-2622, ADR-796): a new `regularMonths` map; `pays` and `regularItems` gained money in's fields (absent = null).
 * 54 (MUT-2890): `vendors` gained `country` (null = not said; absent on an older file = null).
 */
export const CURRENT_STORE_SNAPSHOT_VERSION = 54;
