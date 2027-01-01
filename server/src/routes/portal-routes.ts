import { matterRoutes } from './matters.js';
import { ownWithdrawalRoutes } from './own-withdrawals.js';
import { savingsGoalRoutes } from './savings-goals.js';
import { regularItemRoutes } from './regular-items.js';
import { yearOutlookRoutes } from './year-outlook.js';
/** The goals' routes name no profile, so the signed-out app lists them beside the other person-level ones. */
export { SAVINGS_GOAL_ENDPOINTS } from '../savings-goals/access.js';
import { budgetRoutes, type BudgetRouteDeps } from './budgets.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { issuedDocumentNoteRoutes } from './issued-document-notes.js';
import { issuedPaperRoutes } from './issued-papers.js';
import { paperLinkRoutes } from './paper-links.js';
import type { OcrClient } from '../receipts/ocr-client.js';
import type { TaxAuthorityDeps, UniformFileHouse } from '../jurisdictions/index.js';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { LedgerClose } from '../general-ledger/close-gate.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { RateLimiter } from '../rate-limit.js';
import type { CachedFxRates } from '../fx-rates.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { attachmentRoutes } from './attachments.js';
import { conversionRoutes } from './conversions.js';
import { issuingRoutes, type DocumentSendDeps, type IssuedPdf, type StoredBooksOf } from './issuing.js';
import { loggedIssuingEvents } from '../issuing/issuing-events.js';
import { expenseCategoryRoutes } from './expense-categories.js';
import { expenseGroupRoutes } from './expense-groups.js';
import { expenseRoutes } from './expenses.js';
import { fxRateRoutes } from './fx-rates.js';
import { incomeRoutes } from './income.js';
import type { CurrentTerms } from '../legal.js';
import { meRoutes } from './me.js';
import { customerRoutes } from './customers.js';
import { paymentRoutes } from './payments.js';
import { profileRoutes } from './profiles.js';
import type { RegisterBusinessTeam } from '../identity/team-register.js';
import type { TeamRoster } from '../identity/team-roster.js';
import { memberRoutes } from './members.js';
import { monthCloseRoutes } from './month-close.js';
import { reviewRoutes, type ReviewRouteOptions } from './review.js';
import { projectEntryRoutes } from './project-entries.js';
import { projectRoutes } from './projects.js';
import { receivableRoutes } from './receivables.js';
import { summaryRoutes } from './summaries.js';
import { paymentAccountRoutes } from './payment-accounts.js';
import { chequeIntakeRoutes } from './cheque-intake.js';
import { chequeRoutes } from './cheques.js';
import { vendorRoutes } from './vendors.js';
import { supplierRoutes } from './suppliers.js';

/**
 * Everything the hosted portal (`src/hosted/api/client.ts`) calls, as one
 * canonical list (MUT-286). `createApp()` registers it over the full Node
 * stack (real attachment storage, real FX cache); the portal's upcoming
 * local-mode backend (MUT-286 Phase B) registers the same list over an
 * in-page `MemoryLedgerStore`, with `attachments: null` (no bucket locally —
 * same "null = 503 ATTACHMENTS_NOT_CONFIGURED" contract an unconfigured
 * hosted deployment already gets) and no cached FX rates. One list means one
 * seam to keep in sync with the client, enforced by
 * `__tests__/portal-routes-coverage.test.ts`.
 */
export interface PortalRouteDependencies {
  store: LedgerStore;
  /** MUT-1893: who is on a business's Barmajiyat team (GET /v1/members?include=team); null or absent = memberships alone. */
  teamRoster?: TeamRoster | null;
  /** MUT-640: the issued-document PDF renderer; the hosted server's only (the signed-out portal has none). */
  issuedPdf?: IssuedPdf | null;
  /** MUT-571/572: the Tax Authority, hosted only and only where configured; the portal origin its callback returns to. */
  taxAuthority?: TaxAuthorityDeps | null;
  portalOrigin?: string | null;
  /** MUT-571: this server serves the portal (PORTAL_DIST_DIR); the Tax Authority callback may return to its pages. */
  servesPortal?: boolean;
  /** MUT-711: where an allocation number is requested by hand (null = the default). */
  manualAllocationUrl?: string | null;
  /** MUT-736: a paid plan can be bought on this server (Checkout configured): PLAN_LIMIT's `canUpgrade`. Absent = false. */
  planCheckout?: boolean;
  /** MUT-2630: puts a business made to be bought on its own bill page in the Team service (identity/team-register.ts). */
  registerBusinessTeam?: RegisterBusinessTeam | null;
  /** MUT-647: the reader that fills an invoice issued elsewhere (the receipts OCR); hosted only, where configured. */
  ocr?: OcrClient | null;
  /** MUT-569: the uniform file's software fields (config); absent = the placeholders. */
  uniformFileSoftware?: UniformFileHouse | null;
  /** MUT-818: the per-person budget for starting a receipt upload on an expense; absent signed out (the device has no server to budget). */
  receiptUploadLimiter?: RateLimiter;
  attachments: { storage: AttachmentStorage | null; urlTtlSeconds: number; /** MUT-56: false only in the signed-out portal (no scanner; files never leave the device). */ scanning?: boolean };
  fxRates: CachedFxRates | null;
  /** MUT-324: the terms /v1/me reports; null where none apply (the portal's signed-out mode). */
  terms: CurrentTerms | null;
  /** MUT-358: whether /v1/me reports billing; false in the portal's signed-out mode, which has none. */
  billing: boolean;
  /**
   * MUT-255 (decision P1): whether this app has the receipts library. Deleting an expense then sends its READY
   * receipts back to the library instead of deleting them; false in the portal's signed-out mode, which has none, and
   * on the hosted server unless RECEIPTS_LIBRARY is on (MUT-389).
   */
  /** MUT-1285: the general ledger's part in a month close. Absent (local mode, GENERAL_LEDGER off): none. */
  ledgerClose?: LedgerClose | null;
  /** MUT-1289: the profile's stored books for the uniform file. Absent likewise. */
  storedBooks?: StoredBooksOf | null;
  receiptsLibrary: boolean;
  /** MUT-735 (ADR-281): issued documents and finished scans are metered; absent (off) in the portal's signed-out mode. */
  metering?: boolean;
  /** MUT-483: where a route writes its operational line (`summaries.period`); absent in the portal's signed-out mode. */
  logger?: Logger;
  /**
   * MUT-507 (ADR-448 decision 1): MUT-647's list, file and remove also pass where the invoice inbox's gate does, so a
   * business that issues elsewhere sees what its approvals linked. Hosted only, set where the inbox is mounted.
   */
  issuedElsewhereLinks?: boolean;
  /** MUT-1176: the routes a partner app's paired device issues through; never in the signed-out portal. */
  issuingDevices?: boolean;
  /** MUT-1435: sending an issued document by email (hosted only; the signed-out portal has no mailer). */
  documentSend?: DocumentSendDeps | null;
  /** MUT-1489: which intake sources To review can reach. Absent = none (the signed-out portal: an empty list, zero counts). */
  review?: ReviewRouteOptions;
  /** MUT-667 (ADR-544): where official exchange rates are read (BOI_RATES_URL). Absent = the stored rates only. */
  representativeRates?: { url: string; timeoutMs: number } | null;
  /** MUT-1962 (ADR-554): opens the profile's sealed ID number where the issuer copy needs it (hosted; absent signed out, where ONE_BUSINESS_IDENTITY is off). */
  identityVault?: SealedIdVault | null;
  /** MUT-2322: the API's own events (archiving a customer ends its collections). Absent signed out, which has no collections. */
  serverEvents?: ServerEvents;
  /** MUT-1515: the owners' bell when someone else prepared a budget. Absent signed out. */
  budgetReady?: BudgetRouteDeps['budgetReady'];
  budgetOfficeName?: BudgetRouteDeps['officeName'];
}

export const PORTAL_ROUTES: ReadonlyArray<(deps: PortalRouteDependencies) => OpenAPIHono<AppEnv>> = [
  (deps) => customerRoutes(deps.store, deps.serverEvents),
  (deps) => projectRoutes(deps.store),
  // MUT-2612 (ADR-793): Malafat's matters, apart from projects.
  (deps) => matterRoutes(deps.store),
  // MUT-1456 (ADR-475): put entries on a project, or take them off.
  (deps) => projectEntryRoutes(deps.store),
  (deps) => receivableRoutes(deps.store),
  (deps) => paymentRoutes(deps.store),
  (deps) => summaryRoutes(deps.store, deps.fxRates, deps.logger ?? null),
  (deps) => attachmentRoutes(deps.store, deps.attachments),
  (deps) => expenseRoutes(deps.store, { ...deps.attachments, receiptsLibrary: deps.receiptsLibrary, metering: deps.metering ?? false, ...(deps.receiptUploadLimiter ? { uploadLimiter: deps.receiptUploadLimiter } : {}) }),
  (deps) => expenseCategoryRoutes(deps.store),
  (deps) => vendorRoutes(deps.store),
  // MUT-1990: the Suppliers list (vendors with their expense counts).
  (deps) => supplierRoutes(deps.store),
  // MUT-1472 (ADR-482): the profile's cards and bank accounts, and a vendor's last payment.
  (deps) => paymentAccountRoutes(deps.store),
  // MUT-1443 (ADR-493): cheques; CHEQUES off answers 404 (the dark-launch table on the server, the route's own check signed out).
  // MUT-1483: emailed cheques waiting To confirm; before chequeRoutes, whose `/v1/cheques/{chequeId}` would take `to-confirm`.
  (deps) => chequeIntakeRoutes(deps.store),
  (deps) => chequeRoutes(deps.store),
  (deps) => incomeRoutes(deps.store),
  (deps) => expenseGroupRoutes(deps.store),
  (deps) => conversionRoutes(deps.store),
  // MUT-568 (ADR-260): issued documents.
  (deps) =>
    issuingRoutes(deps.store, deps.issuedPdf ?? null, { deps: deps.taxAuthority ?? null, portalOrigin: deps.portalOrigin ?? null, servesPortal: deps.servesPortal ?? false, manualAllocationUrl: deps.manualAllocationUrl ?? null, canUpgrade: deps.planCheckout ?? false }, { storage: deps.attachments.storage, ocr: deps.ocr ?? null, urlTtlSeconds: deps.attachments.urlTtlSeconds, scanning: deps.attachments.scanning !== false, issuedElsewhereLinks: deps.issuedElsewhereLinks ?? false }, deps.uniformFileSoftware ?? undefined, deps.metering ?? false, deps.documentSend ?? null, deps.logger ? loggedIssuingEvents(deps.logger) : undefined, deps.representativeRates ? { ...deps.representativeRates, ...(deps.logger ? { logger: deps.logger } : {}) } : null, deps.identityVault ?? null, deps.issuingDevices ?? false, deps.storedBooks ?? null),
  // MUT-1599 (epic MUT-1586): internal notes on issued documents, beside them.
  (deps) => issuedDocumentNoteRoutes(deps.store),
  // MUT-2176 (epic MUT-2175, ADR-643): outside papers on issued documents, behind LINKED_PAPERS.
  (deps) => issuedPaperRoutes(deps.store, deps.attachments),
  // MUT-2178: a To-review file onto an issued document, and the Link to… picker's read.
  (deps) => paperLinkRoutes(deps.store, deps.attachments, deps.receiptsLibrary),
  (deps) => fxRateRoutes(deps.fxRates),
  // MUT-1515 (epic MUT-1513, ADR-743): budgets, behind BUDGET.
  (deps) => budgetRoutes(deps.store, { fxRates: deps.fxRates, budgetReady: deps.budgetReady, officeName: deps.budgetOfficeName }),
  // MUT-2456 (epic MUT-2446, ADR-750): a person's goals, behind SAVINGS_GOALS.
  (deps) => savingsGoalRoutes(deps.store, { fxRates: deps.fxRates }),
  (deps) => regularItemRoutes(deps.store),
  (deps) => yearOutlookRoutes(deps.store, { fxRates: deps.fxRates }),
  // MUT-2452 (epic MUT-2445, ADR-750): Pay yourself, behind OWN_WITHDRAWALS.
  (deps) => ownWithdrawalRoutes(deps.store),
  (deps) => profileRoutes(deps.store, { registerTeam: deps.registerBusinessTeam ?? null }),
  // MUT-596: who is on the profile, read-only (a Malafat firm's seats).
  (deps) => memberRoutes(deps.store, deps.teamRoster ?? null),
  // MUT-312: a firm's month close.
  (deps) => monthCloseRoutes(deps.store, deps.ledgerClose ?? null),
  // MUT-1489 (epic MUT-1402): To review, one read model over every intake source; empty and zero signed out.
  (deps) => reviewRoutes(deps.store, deps.review ?? {}),
  (deps) => meRoutes(deps.store, deps.terms, deps.billing),
];
