import { withOpenInquiries } from './inquiries.js';
import { picturesThatFit, UnreadablePicture } from '../pdf/readable-images.js';
import { grantedAllocator } from '../issuing/allocation-grant.js';
import { assertWithholdingAvailable, withholdingAllowedOn, withholdingFields, withholdingFromBody, withholdingInvalid, type Withholding } from '../issuing/withholding.js';
import { featureOn, requireFeature } from '../feature-grants.js';
import { requestUsage } from '../usage/request.js';
import { readShortLinkToken } from '../issuing/sms-text.js';
import type { SmsTransport } from '../sms/ports.js';
import { giftDetail, nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { resetsOn, usageMonthOf } from '../usage/month.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createHash } from 'node:crypto';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { requireTwoFactor } from '../auth/two-factor-flow.js';
import { roleCell } from '../auth/firm-roles.js';
import { DELEGATED_AUDIT_VIA } from '../auth/delegation.js';
import { delegatedIssuingStepUp } from '../auth/malafat-step-up-gate.js';
import { brandedIssuer, lockedItems, missingItems, withFixUrls, type MissingItem } from '../issuing/malafat-brand.js';
import { assertBrandUnchanged, assertUnchanged, BRAND_DEFAULT_FIELDS, brandImportPending, brandingInMtb3a, issuerFieldSources, managedByOf, managedInMalafat, type ManagedBy, printedIsLocked } from '../issuing/managed-by.js';
import { countIssuingRefusals, logIssuingRefusals, SILENT_ISSUING_EVENTS, surfaceOf, type IssuingEvents, type SetupChangeField } from '../issuing/issuing-events.js';
import { PDFDocument } from 'pdf-lib';
import { copyFactsOf, originalNumberOf, renderIssuedCopy } from './issued-copy.js';
import { afterIssueOf } from '../issuing/after-issue.js';
import { afterIssueFactsOf, registerAfterIssueRoutes } from './after-issue.js';
import { copyKindOf } from '../issuing/copies.js';
import type { CopyMark } from '../issuing/pdf/model.js';
import { familyOf } from '../business-brand/page-layout.js';
import { ISSUER_LOGO_MAX_BYTES, logoTypeOf, saveBusinessLogo } from '../business-brand/logo.js';
import { removeSignImage, saveSignImage, signImageTooLarge } from '../business-brand/sign-image.js';
import { billsDeliveryNote } from '../issuing/delivery-note-invoice.js';
import { ApiError, signingFailureCause } from '../errors.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { assertLive, isLive, liveCountries } from '../issuing/jurisdictions.js';
import { assertOwnRates, ownTaxOf, phoneTooOld, taxColumnsOf, type OwnTax } from '../issuing/own-tax.js';
import { taxAuthorityPlanOf } from '../issuing/tax-authority-plan.js';
import { suggestDue } from '../issuing/due-suggestion.js';
import { suggestType } from '../issuing/type-suggestion.js';
import { resolveTransfer } from '../issuing/transfer.js';
import { type UniformFileLedger, confirmedCountryOf, countryRules, hasPack, issuedUnderCore, organizationRules, rulesOf, UNIFORM_FILE_HOUSE_PLACEHOLDER, UNIFORM_FILE_MIME, WALK_IN_NAME, type JurisdictionPack, type StatutoryFileBuild, type TaxAuthorityDeps, type UniformFileHouse } from '../jurisdictions/index.js';
import { collectBytes } from '../http/collect-bytes.js';
import { pullStream } from '../http/pull-stream.js';
import { uniformFileBooksOf } from '../issuing/uniform-file-books.js';
import { EARLIEST_ISSUING_DATE, storeUniformFileSource } from '../issuing/uniform-file-source.js';
import { ABANDONED_AFTER_MS, claimKeyFor, idempotent } from '../idempotency.js';
import { pastMoneyDate } from '../income/compose.js';
import { composeDocument, parseQuantity, type ComposeInput } from '../issuing/compose.js';
import { docTypeName, documentNumberLabel } from '../issuing/labels.js';
import { amendmentOf, convertRefusal, convertStartOf, defaultValidUntil, QUOTE_VALIDITY_MAX_DAYS, quoteFacts, shareOf, validUntilRefusal, type ConvertStart, type QuoteFacts, type ShareChoice } from '../issuing/quote.js';
import { positionOf, type RoundRefusal } from '../issuing/quote-rounds.js';
import { sampleDocument } from '../issuing/sample.js';
import { DEFAULT_DOCUMENT_STYLE, DOCUMENT_STYLES, ISSUED_DOC_TYPES, ORDER_REF_TYPES, issueAccent, isNoMoneyDocType, SIGN_IMAGE_SLOT, type DealerType, type IssuedDocType, type SignImageKind } from '../issuing/types.js';
import { documentTypeSettings, isTypeOn, type DocumentTypeSetting } from '../issuing/document-switches.js';
import { DEFAULT_DOCUMENTS_PREFERENCE } from '../issuing/documents-due.js';
import { customerSkipAllowed } from '../issuing/next-step.js';
import { documentsWithState, issuedListItems } from './issued-list-items.js';
import { readsIssuedDocuments } from '../issuing-profile.js';
import { MAX_ISSUED_PAPERS, serializePaper } from '../linked/issued-papers.js';
import { resolveIssuedFilter } from '../issuing/selection.js';
import { classifyBatch, inPool, SEND_BATCH_CONCURRENCY, SEND_BATCH_MAX, type BatchSkip } from '../issuing/send-batch.js';
import { recordSendCopy, sendConsentKey, sendIssuedDocument, type SendActionContext } from '../issuing/send-action.js';
import { checkDocumentLink, checkDocumentViewLink, documentLinkPath, documentViewLinkPath, viewLinkExpiryOf } from '../issuing/send.js';
import type { Mailer } from '../email/ports.js';
import type { RateLimiter } from '../rate-limit.js';
import { assertIssuablePaymentMethod } from '../issuing/payment-method.js';
import { assertChequesOn, issuedChequeOf } from '../cheques/service.js';
import { cashLimitWarning, lineInputsOf, mirrorOf, paymentLineRows, type CashLimitWarning } from '../issuing/payment-lines.js';
import { bundleLines, checkedPaymentLines } from './issuing-payment-lines.js';
import { formatMoney, isSupportedCurrency, type Currency } from '../money.js';
import type { Logger } from '../logger.js';
import { creditCap } from '../issuing/credit-split.js';
import { registerDocumentsDueRoutes } from './documents-due.js';
import { registerRecordedMoneyRoutes } from './recorded-money.js';
import { consentInputOf, contactOf, registerDocumentConsentRoutes } from './document-consents.js';
import { rulesFor } from '../issuing/rules.js';
import { fxColumnsOf, legalAmountsOfComposed, lineBaseOf } from '../issuing/legal-amounts.js';
import { foreignCurrencyOn, withIssuingCurrencies } from '../issuing/foreign-currency.js';
import { isForeignCustomer, resolveVatTreatment, type DocumentVatTreatment } from '../issuing/export.js';
import { allocationSkippedOf } from '../issuing/allocation-skipped.js';
import { canonicalRate, farFromProposed, ISSUER_RATE_SOURCE, parseOverrideRate, type FxRateChoice } from '../issuing/fx.js';
import type { RepresentativeRateDeps } from '../jurisdictions/il/representative-rate.js';
import { issuerPackOf } from '../issuing/issuer-pack.js';
import { ISSUING_CORE_VERSION } from '../issuing/version.js';
import { decodeSortedCursor, encodeSortedCursor } from '../pagination.js';
import { authorityMessageOf, holdIsFor } from '../issuing/allocation-hold.js';
import { OPEN_ALLOCATION_HOLD_STATUSES, type AllocationHoldEntry } from '../repositories/ports.js';
import { canIssueOn, isBusinessProfile, isMalafatFirm, notOwner, ownsProfile } from '../personal-profile.js';
import { customerTaxIdRequiredToIssue, issuingFactsOf, taxIdentityGaps, type TaxIdentityField } from '../tax-identity/required.js';
import { issuerCopyOf } from '../business-identity/compose.js';
import { identityBlockOf as sharedIdentityBlockOf } from '../business-identity/read.js';
import { addressFromIssuer, asIssuerFieldError, identityPatchFromIssuer } from '../business-identity/write-through.js';
import { openIdNumber, writeTaxIdentity } from '../tax-identity/service.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { AllocationOutcome, CreditPaidPart, CustomerRecord, FromQuoteView, QuoteConversionInput, QuoteConversionView, IssueDocumentInput, IssuedDocumentFilter, IssuedDocumentRecord, IssuedPaymentLineInput, PaymentRecord, IssuerDetailsInput, IssuerDetailsRecord, IssuingSetupRecord, JsonObject, LedgerStore, OriginalRefusal, MembershipRole, Organization, BrandPackRecord } from '../repositories/ports.js';
import {
  CancelPaymentRequestSchema,
  ErrorEnvelopeSchema,
  IssueDocumentRequestSchema,
  LetterheadPreviewRequestSchema,
  IssuedCopyRequestSchema,
  SendBatchDryRunSchema,
  SendBatchRequestSchema,
  SendBatchResultSchema,
  SendIssuedDocumentRequestSchema,
  SentIssuedDocumentSchema,
  IssuedDocTypeParamSchema,
  IssuedDocumentIdParamSchema,
  SetNotForInvoiceRequestSchema,
  QuoteConvertStartQuerySchema,
  QuoteConvertStartResponseSchema,
  IssuedDocumentViewLinkSchema,
  IssuedDocumentPageSchema,
  IssuedDocumentPreviewSchema,
  IssuedDocumentSchema,
  IssuerDefaultsRequestSchema,
  IssuerDetailsRequestSchema,
  type IssuerDetailsRequest,
  IssuerDetailsSchema,
  IssuingCounterSchema,
  IssuingGapsSchema,
  IssuingNumberingRequestSchema,
  IssuingRulesQuerySchema,
  IssuingRulesSchema,
  IssuingSetupSchema,
  IssuingSetupQuerySchema,
  IssuingStylesSchema,
  IssuingSettingsSchema,
  IssuingSettingsPatchSchema,
  DueSuggestionQuerySchema,
  OrderRefSuggestionQuerySchema,
  OrderRefSuggestionSchema,
  TypeSuggestionQuerySchema,
  TypeSuggestionSchema,
  DueSuggestionSchema,
  IssuedDocumentCountsQuerySchema,
  IssuedDocumentCountsSchema,
  IssuedDocumentEventsSchema,
  ListIssuedDocumentsQuerySchema,
  StartingNumberRequestSchema,
  IssueRequestOutcomeSchema,
  OperationKeyParamSchema,
} from '../schemas.js';
import { actorNamesOf } from '../issuing/actor-names.js';
import { withAcceptedEvent } from '../issuing/quote-accept.js';
import { afterRepeatIssue, assertRepeatIssue, registerRepeatRoutes } from './repeat-schedules.js';
import { registerDayCloseRoutes, type DayCloseRouteDeps } from './day-closes.js';
import { percentOfBasisPoints, serializeComposedTotals, serializeDocumentEvent, serializeFx, serializeIssuer, customersPayByTransferOf } from '../serializers.js';
import { z } from '@hono/zod-openapi';
import { amountRangeOf, cappedCount } from '../search/list-search.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { registerExternalInvoiceRoutes } from './external-invoices.js';
import { registerTaxAuthorityRoutes, reportDecision } from './tax-authority.js';
import { registerAllocationCheckRoutes } from './allocation-check.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { OcrClient } from '../receipts/ocr-client.js';
import type { ComposedDocument } from '../issuing/compose.js';
import { assertDeviceScope, deviceOf } from '../platform/devices/auth.js';
import { DEVICE_ONLY } from './security.js';
import { DeviceIssueDocumentRequestSchema } from '../schemas.js';
import { creditableMinorOf, hasNoOwnOwed, invoicesEarlierDocument, unpaidShareMinor } from '../issuing/receipt-invoice.js';

/**
 * MUT-741 (ADR-287, AC4): the rules a document was issued under: the issuing core's version, the issuer's country and that
 * jurisdiction pack's version. MUT-742 put the same two on the document itself (`jurisdiction`, `jurisdictionPackVersion`);
 * the audit entry keeps carrying them, so the log alone says what a document was issued under.
 */
/** MUT-1607: how many of the newest invoices the due suggestion looks through for one that said an offset. */
const DUE_HISTORY_LIMIT = 20;
/** MUT-2151: how many of the newest opening documents the type suggestion reads (the first allowed one answers). */
const TYPE_HISTORY_LIMIT = 20;

const versionStamp = (pack: JurisdictionPack): JsonObject => ({ coreVersion: ISSUING_CORE_VERSION, jurisdiction: pack.country, packVersion: pack.version });

/** MUT-642: the customer printed on a document (name, VAT/company number, address), frozen on it at issue. */
/** MUT-1866: with the client's country when it has one (absent = the issuer's), written at insert. */
const customerSnapshot = (customer: CustomerRecord | null): JsonObject =>
  customer
    ? {
        name: customer.name,
        ...(customer.taxId ? { taxId: customer.taxId } : {}),
        ...(customer.address ? { address: customer.address } : {}),
        ...(customer.contactName ? { contactName: customer.contactName } : {}),
        ...(customer.country ? { country: customer.country } : {}),
      }
    : {};

/**
 * The business details printed on a document, frozen on it at issue (MUT-646: with the logo it prints, by id). MUT-1633
 * (ADR-495): with its accent (always, resolved), its signature and stamp images (by id), the signer's name and the
 * sign-by-hand line. A document from before has none of these keys; its accent follows its ink (`accentOf`).
 */
const issuerSnapshot = (issuer: IssuerDetailsRecord, setup: Pick<IssuingSetupRecord, 'logoId' | 'signatureId' | 'stampId'> | null, transfer: JsonObject | null = null, pageLayout: JsonObject | null = null, ownTax: OwnTax | null = null): JsonObject => ({
  legalName: issuer.legalName,
  vatId: issuer.vatId,
  // MUT-742: the country and the tax ID's scheme, frozen with it (a snapshot from before reads as IL and IL_TAX_ID).
  country: issuer.country,
  vatIdScheme: issuer.vatIdScheme,
  dealerType: issuer.dealerType,
  // MUT-2419: the tax's name as the business gave it; its rates are on the lines.
  ...(ownTax ? { taxName: ownTax.name } : {}),
  address: issuer.address,
  city: issuer.city,
  phone: issuer.phone,
  email: issuer.email,
  website: issuer.website,
  // MUT-1607: the legacy free-text `bankDetails` is no longer copied (documents before keep theirs); the account is the
  // transfer the person chose for this document, frozen whole.
  ...(transfer ? { transfer } : {}),
  ...(issuer.footerNote ? { footerNote: issuer.footerNote } : {}),
  ...(setup?.logoId ? { logoId: setup.logoId } : {}),
  accent: issueAccent(issuer.accent, issuer.ink, issuer.documentStyle),
  signLine: issuer.signLine,
  ...(setup?.signatureId ? { signatureId: setup.signatureId } : {}),
  ...(setup?.signatureId && issuer.signerName ? { signerName: issuer.signerName } : {}),
  ...(setup?.stampId ? { stampId: setup.stampId } : {}),
  // MUT-2106 (ADR-700 d5): the customised page layout it prints in; absent = the style's own.
  ...(pageLayout ? { pageLayout } : {}),
});

/**
 * MUT-2106 (ADR-700 d1, d5): the profile's page layout to freeze on a document, with its families resolved: only while
 * PAGE_LAYOUT is on and an owner customised it; else null (the style's own layout).
 */
export async function pageLayoutSnapshot(store: Pick<LedgerStore, 'businessBrand'>, organizationId: string, on: boolean): Promise<JsonObject | null> {
  if (!on) return null;
  const brand = await store.businessBrand.get(organizationId);
  if (!brand?.pageLayoutCustomised) return null;
  return { ...brand.pageLayout, bodyFamily: familyOf(brand.pageLayout.bodyFont), headingFamily: familyOf(brand.pageLayout.headingFont) };
}

/**
 * MUT-646: a document always prints. The logo is the one its snapshot names (else, a draft, none); a logo the PDF engine
 * can't read (it passed the upload's checks but is broken inside) costs the logo, never the copy the customer is owed.
 * MUT-644: also the operator's archive of a closed profile (routes/issuing-retention.ts).
 */
export async function renderIssuedWithLogo(store: LedgerStore, issuedPdf: IssuedPdf | null, render: IssuedPdfRenderer, doc: IssuedDocumentRecord, options: Omit<Parameters<IssuedPdfRenderer>[1], 'logo' | 'signatureImage' | 'stampImage'>): Promise<Uint8Array> {
  const logoId = doc.issuer.logoId;
  const logo = typeof logoId === 'string' ? ((await store.issuing.getLogo(doc.organizationId, logoId))?.bytes ?? null) : null;
  // MUT-1618: the signature and stamp the snapshot names, never the profile's current ones.
  const signImage = async (kind: 'signature' | 'stamp', id: unknown) => (typeof id === 'string' ? ((await store.issuing.getSignImage(doc.organizationId, kind, id))?.bytes ?? null) : null);
  const signatureImage = await signImage('signature', doc.issuer.signatureId);
  const stampImage = await signImage('stamp', doc.issuer.stampId);
  if (!logo && !signatureImage && !stampImage) return render(doc, { ...options, logo: null, signatureImage: null, stampImage: null });
  try {
    return await render(doc, { ...options, logo, signatureImage, stampImage });
  } catch (error) {
    issuedPdf?.logoFailed?.({ organizationId: doc.organizationId, documentId: doc.id, error });
    if (error instanceof UnreadablePicture) {
      // MUT-2838: only what can't be read, or no longer fits beside the others, is left out.
      const [sign, stamp, mark] = picturesThatFit([signatureImage, stampImage, logo]);
      if (sign || stamp || mark) {
        try {
          return await render(doc, { ...options, logo: mark ?? null, signatureImage: sign ?? null, stampImage: stamp ?? null });
        } catch (again) {
          issuedPdf?.logoFailed?.({ organizationId: doc.organizationId, documentId: doc.id, error: again });
        }
      }
    }
    return render(doc, { ...options, logo: null, signatureImage: null, stampImage: null });
  }
}

/** MUT-569: a credit note's tax invoice, which may be dated before the range: id → type and number (the uniform file). */
export async function creditedOriginalsOf(store: LedgerStore, organizationId: string, documents: readonly IssuedDocumentRecord[]): Promise<Map<string, { docType: IssuedDocType; number: number }>> {
  const inFile = new Map(documents.map((d) => [d.id, d]));
  const ids = [...new Set(documents.flatMap((d) => (d.docType === 'CREDIT_NOTE' && d.originalId ? [d.originalId] : [])))];
  const found = await Promise.all(ids.map(async (id) => inFile.get(id) ?? (await store.issuing.getById(organizationId, id))));
  return new Map(found.flatMap((d) => (d ? [[d.id, { docType: d.docType, number: d.number }] as const] : [])));
}

/** MUT-1975: the PDF's «per quote» row of a document issued from a quote. */
export const fromQuoteMeta = (f: FromQuoteView) => ({ number: documentNumberLabel('QUOTE', f.quoteNumber), percent: percentOfBasisPoints(f.conversion.percentBasisPoints) });
/** MUT-1975: a quantity in milli as the request types it ("1", "1.5"). */
const quantityText = (milli: bigint) => {
  const whole = milli / 1000n;
  const fraction = (milli % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
};

/** MUT-1289: a profile's stored books for the file, or null when they don't answer for the range (general-ledger/reader.ts). */
export type StoredBooksOf = (organizationId: string, range: { from: string; to: string }) => Promise<UniformFileLedger | null>;

/**
 * MUT-569: the uniform file for the documents of a range. MUT-644: also the operator's archive of a closed profile.
 * MUT-741: built by the issuer's jurisdiction pack (Israel's uniform file); a country without one has nothing to download.
 * MUT-1156: with `books` (the download), the file also carries the double-entry journal; the archive is documents only.
 * MUT-875: the documents are read a page at a time, first to check and count, then as the zip (or BKMVDATA) is pulled.
 */
export async function uniformFileOf(
  store: LedgerStore,
  house: UniformFileHouse,
  input: { organizationId: string; issuer: IssuerDetailsRecord; range: { from: string; to: string }; now: Date; lang: 'ar' | 'en' | 'he'; books?: boolean; ledger?: StoredBooksOf | null },
): Promise<StatutoryFileBuild> {
  const { organizationId, issuer, range, now, lang } = input;
  const { statutoryFile } = countryRules(issuer.country);
  if (!statutoryFile) throw new ApiError('NOT_FOUND', 'This country has no uniform file');
  // MUT-1289: a profile that keeps books exports them; any other, the journal derived from its records, as before.
  const ledger = input.books && input.ledger ? await input.ledger(organizationId, range) : null;
  const books = input.books && !ledger ? await uniformFileBooksOf(store, organizationId, range) : null;
  return statutoryFile.build({ house, coreVersion: ISSUING_CORE_VERSION, issuer, source: storeUniformFileSource(store, organizationId, range), range, now, lang, books, ledger });
}

/** A real calendar day (the regex lets 2026-02-31 through). */
const isCalendarDay = (iso: string) => {
  const day = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === iso;
};

/** MUT-569/MUT-1321: a range of real days, none before the issuing core, `to` no later than today (the download's and the send's rule). */
function assertUniformRange(organization: Organization, now: Date, from: string, to: string): void {
  for (const [field, day] of [['from', from], ['to', to]] as const) {
    if (!isCalendarDay(day) || day < EARLIEST_ISSUING_DATE) throw new ApiError('VALIDATION_FAILED', `${field} is not a date MTB3A could have issued on`, { reason: 'PERIOD_RANGE', field });
  }
  if (from > to) throw new ApiError('VALIDATION_FAILED', 'to comes before from', { reason: 'PERIOD_RANGE', field: 'to' });
  if (to > todayFor(organization, now)) throw new ApiError('VALIDATION_FAILED', 'A range can’t reach past today', { reason: 'PERIOD_RANGE', field: 'to' });
}

const UniformFileQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'from is a date, YYYY-MM-DD').openapi({ example: '2025-01-01' }),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'to is a date, YYYY-MM-DD').openapi({ example: '2025-12-31' }),
  /** The printable report's language. */
  lang: z.enum(['ar', 'en', 'he']).default('ar'),
});

export { ISSUER_LOGO_MAX_BYTES, logoTypeOf };

/** MUT-1853 (Q5): the number the Tax Authority hears for this customer: only one at home (a client abroad's number is never sent, whatever it looks like). */
const allocationTaxIdOf = (customer: Pick<CustomerRecord, 'taxId' | 'country'> | null, homeCountry: string): string | null => (customer && !isForeignCustomer(customer, homeCountry) ? customer.taxId : null);

/**
 * MUT-1177: the walk-in buyer as said on the request (empty fields left out), its number checked by the pack; null without
 * one. A credit note of a walk-in sale carries its original's buyer.
 */
function walkInBuyerOf(body: Pick<IssueBody, 'walkIn'>, pack: JurisdictionPack, original: IssuedDocumentRecord | null) {
  const said = original?.customer.walkIn === true ? (original.customer as NonNullable<IssueBody['walkIn']>) : body.walkIn;
  if (!said) return null;
  const { name, phone, taxId, address } = said;
  const number = taxId ? pack.taxId.normalize(taxId) : null;
  if (taxId && number === null) throw validationError('VAT_ID_INVALID', 'This is not a valid Israeli VAT or company number', { field: 'walkIn.taxId' });
  return { name: name ?? '', phone: phone || null, taxId: number, address: address || null, country: null, kind: 'PERSON' as const };
}

const walkInSnapshot = (buyer: NonNullable<ReturnType<typeof walkInBuyerOf>>): JsonObject => ({
  walkIn: true,
  ...(buyer.name ? { name: buyer.name } : {}),
  ...(buyer.phone ? { phone: buyer.phone } : {}),
  ...(buyer.taxId ? { taxId: buyer.taxId } : {}),
  ...(buyer.address ? { address: buyer.address } : {}),
});

export type SetupMissing = 'DETAILS' | 'NUMBERING' | 'TAX_IDENTITY';

/**
 * MUT-646 (S1-a): what still blocks issuing. The logo and the defaults are optional; the Tax Authority waits for MUT-571.
 * MUT-2743: details saved for another country than the one confirmed since (`confirmedCountryOf`) are to do again.
 * MUT-1853 (ADR-541): `taxIdentityGaps` (read only while TAX_DETAILS_REQUIRED is on) adds TAX_IDENTITY.
 */
export function setupMissing(issuer: IssuerDetailsRecord | null, setup: IssuingSetupRecord | null, confirmedCountry: string | null, taxIdentityGaps: readonly TaxIdentityField[] = []): SetupMissing[] {
  return [...(detailsIn(issuer, confirmedCountry) ? [] : ['DETAILS' as const]), ...(setup?.numberingAnsweredAt ? [] : ['NUMBERING' as const]), ...(taxIdentityGaps.length > 0 ? ['TAX_IDENTITY' as const] : [])];
}

/** The business details are in: nothing lacks, and they are for the confirmed country (null: none confirmed yet). */
const detailsIn = (issuer: IssuerDetailsRecord | null, confirmedCountry: string | null): boolean => !!issuer && detailsGaps(issuer).length === 0 && (confirmedCountry === null || issuer.country === confirmedCountry);

const countryFromBilling = (country: string | null) => new ApiError('CONFLICT', 'The country follows the billing address', { reason: 'COUNTRY_FROM_BILLING', field: 'country', country });

/** MUT-1853: a managed firm's missing items as the 409's and the setup's `missing`. */
const missingOfItems = (items: readonly MissingItem[]): SetupMissing[] => [...new Set(items.map((i) => (i.item === 'numbering' ? 'NUMBERING' : i.item === 'taxIdentity' ? 'TAX_IDENTITY' : 'DETAILS') as SetupMissing))];

/** MUT-1853: `taxIdentityFields` rides on the setup refusal and the setup read only when something is missing there. */
const taxIdentityFieldsOf = (gaps: readonly TaxIdentityField[]) => (gaps.length > 0 ? { taxIdentityFields: [...gaps] } : {});

/** MUT-1617: what a saved issuer row still lacks to print on a document: an address, a city, a phone or an email. */
export type DetailsGap = 'address' | 'city' | 'phone|email';
export function detailsGaps(issuer: Pick<IssuerDetailsRecord, 'address' | 'city' | 'phone' | 'email'> | null): DetailsGap[] {
  const filled = (v: string | null | undefined) => !!v?.trim();
  if (!issuer) return ['address', 'city', 'phone|email'];
  return [...(filled(issuer.address) ? [] : ['address' as const]), ...(filled(issuer.city) ? [] : ['city' as const]), ...(filled(issuer.phone) || filled(issuer.email) ? [] : ['phone|email' as const])];
}

/** The details' defaults before the defaults step is saved. */
const DEFAULTS: Pick<IssuerDetailsInput, 'ink' | 'documentStyle' | 'defaultLanguage' | 'paymentTermsDays' | 'bankDetails' | 'footerNote' | 'pricesIncludeVat' | 'offerAfterSave' | 'defaultDocumentsPreference' | 'offerSendAfterIssue' | 'accent' | 'signLine' | 'signerName'> = {
  ink: 'BLACK',
  documentStyle: DEFAULT_DOCUMENT_STYLE,
  defaultLanguage: 'he',
  paymentTermsDays: null,
  bankDetails: null,
  footerNote: null,
  offerAfterSave: true,
  offerSendAfterIssue: false,
  defaultDocumentsPreference: DEFAULT_DOCUMENTS_PREFERENCE,
  pricesIncludeVat: false,
  accent: null,
  signLine: false,
  signerName: null,
};

/** MUT-1633: the letterhead fields of a defaults save; an omitted one keeps the saved value (older phone builds send none). */
const letterheadOf = (body: z.infer<typeof IssuerDefaultsRequestSchema>, current: IssuerDetailsRecord): Pick<IssuerDetailsInput, 'accent' | 'signLine' | 'signerName'> => ({
  accent: body.accent === undefined ? current.accent : body.accent,
  signLine: body.signLine ?? current.signLine,
  signerName: body.signerName === undefined ? current.signerName : body.signerName || null,
});

/** MUT-1633 (ADR-495): the signature and stamp routes, the logo's over issuer_sign_images by kind. */
const SIGN_IMAGE_ROUTES = [
  { kind: 'signature', path: '/v1/issuer/signature', name: 'signature image' },
  { kind: 'stamp', path: '/v1/issuer/stamp', name: 'stamp image' },
] as const satisfies ReadonlyArray<{ kind: SignImageKind; path: string; name: string }>;

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

type IssueRequest = z.infer<typeof IssueDocumentRequestSchema>;
/** MUT-1481: a recorded entry (`fromEntry` owed/received); a bundle rides apart as `fromBundle`. */
type EntryRef = Exclude<NonNullable<IssueRequest['fromEntry']>, { kind: 'bundle' }>;
type IssueBody = Omit<IssueRequest, 'fromEntry'> & { fromEntry?: EntryRef | undefined; fromBundle: { bundleId: string } | null };

/** MUT-1481 (C3): `fromEntry: {kind: 'bundle'}` becomes `fromBundle`, so every entry path keeps reading `fromEntry.id`. */
function splitBundle(body: IssueRequest): IssueBody {
  const { fromEntry, ...rest } = body;
  if (fromEntry?.kind === 'bundle') return { ...rest, fromBundle: { bundleId: fromEntry.bundleId } };
  return { ...rest, ...(fromEntry ? { fromEntry } : {}), fromBundle: null };
}

/**
 * MUT-568 (ADR-260): issuing invoices, invoice-receipts, receipts and credit notes. Session only, on a business profile
 * whose owner holds the `invoicing` feature (D1); a person's own personal profile, a Malafat firm or a Malafat-connected
 * profile gets the switched-off 404. Writes need the profile's owner (creator or co-owner); an accountant reads under
 * their grant. Issued documents are never changed or removed: a credit note corrects a tax invoice.
 */
/**
 * MUT-640: the PDF renderer, handed in by the hosted server (issuing/pdf/render.ts). The portal's signed-out mode runs
 * these routes in the browser, where Node's fonts and files don't exist: it passes none, and the PDF routes aren't
 * registered there (it has no issuing either). Typed here so the browser bundle never imports the renderer.
 */
export type IssuedPdfRenderer = (doc: IssuedDocumentRecord, options: { mark: CopyMark; certifiedWords?: Readonly<Record<'he' | 'ar' | 'en', string>> | undefined; originalNumber: number | string | null; logo: Uint8Array | null; signatureImage?: Uint8Array | null; stampImage?: Uint8Array | null; cancelledAs?: number | null; expired?: boolean; fromQuote?: { number: string; percent: string | null } | null }) => Promise<Uint8Array>;
export interface IssuedPdf {
  render: IssuedPdfRenderer;
  /**
   * MUT-641 (ADR-265): signs a document's PDF before it leaves (every copy and the original; never the draft preview).
   * Null when this server has no signer: the routes then answer 503 SIGNING_NOT_CONFIGURED rather than send a file
   * that isn't the legal original. A rejection is a signing outage: 503 SIGNING_UNAVAILABLE, nothing sent.
   * MUT-855: `original` marks the copy kept as the original, which refuses rather than leave without long-term data.
   */
  sign: ((doc: IssuedDocumentRecord, pdf: Uint8Array, signedAt: Date, options?: { original?: boolean }) => Promise<Uint8Array>) | null;
  /** MUT-641: told when a signing failed (the key, the time-stamp authority), so an outage is seen. */
  signingFailed?(details: { organizationId: string; documentId: string; error: unknown }): void;
  /** MUT-646: whether the PDF engine can draw this logo (checked once, at upload). */
  logoPrints(bytes: Uint8Array): Promise<boolean>;
  /** MUT-646: told when a document printed without its logo because the logo could not be drawn. */
  logoFailed?(details: { organizationId: string; documentId: string; error: unknown }): void;
}

/** MUT-572: an allocation that didn't come back, as the answer the person can act on. Nothing was issued in any case. */
/** MUT-2167/2168 (ADR-642): a tax invoice the receipt or transaction invoice it names can't take; a 320/400 against a closed 300. */
function originalRefusedError(reason: OriginalRefusal): ApiError {
  switch (reason) {
    case 'RECEIPT_ALREADY_DOCUMENTED':
      return new ApiError('CONFLICT', 'A tax invoice already documents this receipt', { field: 'appliesToDocumentId', reason });
    case 'RECEIPT_PAYS_INVOICE':
      return validationError(reason, 'This receipt pays an invoice; its tax document is that invoice', { field: 'appliesToDocumentId' });
    case 'RECEIPT_REVERSED':
      return validationError(reason, "This receipt's payment was reversed", { field: 'appliesToDocumentId' });
    case 'CURRENCY_MISMATCH':
      return validationError(reason, "A tax invoice for an earlier document is in that document's currency", { field: 'currency' });
    case 'AMOUNT_MISMATCH':
      return validationError(reason, "A tax invoice for an earlier document is for the receipt's amount, or what is left of the transaction invoice", { field: 'lines' });
    case 'REQUEST_SETTLED':
      // MUT-2168 (ADR-642): a tax invoice billed what was left of this transaction invoice: payments go against the tax invoice.
      return new ApiError('CONFLICT', 'A tax invoice closed this transaction invoice; issue the receipt against the tax invoice', { field: 'appliesToDocumentId', reason });
  }
}

function allocationError(outcome: Exclude<AllocationOutcome, { kind: 'allocated' }>, heldKey: string): ApiError {
  switch (outcome.kind) {
    case 'not_connected':
      return new ApiError('CONFLICT', 'This invoice needs an allocation number: connect the profile to the Tax Authority first', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
    case 'held':
      // MUT-1952 (ADR-560): the owner may only cancel; issuing without a number and asking for a review are the accountant's (`accountantChoices`).
      // `heldKey` names this request in the decision calls and survives a reload; `authorityMessage` is the Tax Authority's own text, for "Show original error".
      return new ApiError('CONFLICT', 'The Tax Authority held the allocation number for this invoice', { reason: 'ALLOCATION_HELD', choices: ['CANCEL'], accountantChoices: ['CANCEL', 'CONTINUE', 'FURTHER_OBJECTION'], heldKey, message: outcome.message, authorityMessage: outcome.message });
    case 'refused':
      return new ApiError('VALIDATION_FAILED', 'The Tax Authority refused the allocation request', { reason: 'ALLOCATION_REFUSED', errors: outcome.errors, authorityMessage: authorityMessageOf(null, outcome.errors) });
    case 'unavailable':
      return new ApiError('TAX_AUTHORITY_UNAVAILABLE', 'The Tax Authority did not answer; nothing was issued. Send the same request again.');
    case 'grant_number_moved':
      // MUT-1953: the Tax Authority granted a number for this request under another document number; the grant is the operator's to settle.
      return new ApiError('CONFLICT', 'A number was already granted for this request under another document number; nothing was issued', { reason: 'ALLOCATION_GRANT_NUMBER_MOVED', grantedFor: outcome.grantedFor, next: outcome.next });
    case 'number_moved':
      // MUT-711 (AC3): the number was only previewed; another document took it, so this one would print a number requested for another.
      return new ApiError('CONFLICT', `This document's number is now ${outcome.next}; request the allocation number again for ${outcome.next}`, { reason: 'ALLOCATION_NUMBER_MOVED', field: 'manualAllocation', requestedFor: outcome.requestedFor, next: outcome.next });
  }
}

/** MUT-571/572: the Tax Authority connection, when this server has one configured; the portal origin the callback returns to. */
export interface IssuingTaxAuthority {
  deps: TaxAuthorityDeps | null;
  portalOrigin: string | null;
  /** This server serves the portal (PORTAL_DIST_DIR), so the callback may return to its own pages. */
  servesPortal?: boolean;
  /** MUT-711: where an allocation number is requested by hand; null/absent = DEFAULT_MANUAL_ALLOCATION_URL. */
  manualAllocationUrl?: string | null;
  /** MUT-736: a paid plan can be bought on this server now (Checkout configured): PLAN_LIMIT's `canUpgrade`. Absent = false. */
  canUpgrade?: boolean;
}

/** MUT-647: where an invoice issued elsewhere is kept, and the reader that fills its fields. */
export interface IssuingExternalInvoices {
  storage: AttachmentStorage | null;
  ocr: OcrClient | null;
  urlTtlSeconds: number;
  /** MUT-56: false only in the signed-out portal. */
  scanning?: boolean;
  /** MUT-507: the invoice inbox is mounted here; the MUT-647 list, file and remove then also pass its gate. */
  issuedElsewhereLinks?: boolean;
}

/**
 * The selected profile, if issuing is on for it (`invoicingOn`: MUT-736's INVOICING_FOR_ALL, else the owner's grant);
 * 404 otherwise. Co-owners and accountants see what the owner's profile allows. `issue` also needs the owner or a bookkeeper (MUT-1260, `canIssueOn`); `settings` needs the profile's owner. MUT-660: shared with the routes that set documents preferences.
 */
/**
 * MUT-726: `setup` is the invoicing setup (on a Malafat firm, Malafat's Partner only). MUT-1883: `brand` is the letterhead
 * images (on a Malafat firm, a Partner's portal or phone session); `details` is the business details and the defaults,
 * which carry both (on a Malafat firm, a Partner from either door; the route locks each field to its door).
 * MUT-2856: `defaults` and `documentTypes` are `details` and `settings` for the two routes that also open to somebody who
 * manages a Malafat firm's money; what such a person may not change on them is the route's to refuse.
 */
export type IssuingAccess = 'read' | 'issue' | 'settings' | 'setup' | 'details' | 'brand' | 'defaults' | 'documentTypes';

export async function issuingProfileOf(store: LedgerStore, c: Context<AppEnv>, asked: IssuingAccess): Promise<Organization> {
  const { organization, user, membershipRole, writerOfRecord, via, access: door, money } = sessionAuth(c);
  const access = asked === 'defaults' ? 'details' : asked === 'documentTypes' ? 'settings' : asked;
  // Nothing but these two: every other access below stays the owner's.
  const mayChange = ownsProfile(organization, user.id, membershipRole) || (asked !== access && money?.manages === true);
  const off = () => new ApiError('NOT_FOUND', 'Not found');
  // MUT-725 (ADR-513 d1): a firm Malafat syncs (or writes) issues only with MALAFAT_FIRM_ISSUING on. MUT-1738: so does
  // Malafat acting as the person (a delegated token reaches only its tenant's firm; its writes carry a step-up).
  const malafat = writerOfRecord === 'MALAFAT' || isMalafatFirm(organization);
  if (via && (!c.get('malafatFirmIssuing') || !malafat)) throw off();
  // MUT-1837: shared with the accountant's search across client books, so it lists only what this answers.
  if (!(await readsIssuedDocuments(store, organization, { malafatWrites: writerOfRecord === 'MALAFAT', invoicingForAll: c.get('invoicingForAll'), malafatFirmIssuing: c.get('malafatFirmIssuing') }))) throw off();
  if (malafat) {
    // MUT-725 (ADR-513 d2): on a Malafat firm one row decides who issues (FIRM_ROLE_MATRIX `issuing`: OWNER, BOOKKEEPER),
    // reads included; a Submitter sees no documents. Setup stays the Partner's (`ownsProfile`). An accountant the firm
    // shared its books with reads them as on any profile (their grant holds only `issuing:read`).
    if (door !== 'accountant' && !issuingRoleOf(membershipRole)) throw issuingRoleRefusal(membershipRole);
    // MUT-726 (ADR-513 d5): the invoicing setup of a firm Malafat syncs is edited in Malafat, by its Partner (delegated).
    // MUT-1883 (ADR-542): its branding is the profile's, edited in MTB3A by a Partner; the routes refuse Malafat's token a
    // brand change (BRANDING_IN_MTB3A) and a session an invoicing item (MANAGED_IN_MALAFAT).
    if (managedByOf(organization, c.get('malafatFirmIssuing')) && (access === 'setup' || access === 'details' || access === 'brand')) {
      if (access === 'setup' && !via) throw managedInMalafat();
      if (!mayChange) throw via ? issuingRoleRefusal(membershipRole) : notOwner();
      return organization;
    }
    if (access !== 'read' && access !== 'issue' && !mayChange) throw notOwner();
    return organization;
  }
  if ((access === 'settings' || access === 'setup' || access === 'details' || access === 'brand') && !mayChange) throw notOwner();
  if (access === 'issue' && !canIssueOn(organization, user.id, membershipRole)) throw notOwner();
  return organization;
}

/** MUT-2545 (ADR-764): a newer round took this quote's place. */
const quoteReplaced = () => new ApiError('CONFLICT', 'A newer round of this quote was sent', { reason: 'QUOTE_REPLACED' });

/** MUT-2545: why a quote can't take a new round. */
function roundRefusedError(reason: RoundRefusal): ApiError {
  switch (reason) {
    case 'QUOTE_NOT_FOUND':
      return new ApiError('NOT_FOUND', 'No such quote', { field: 'replacesQuoteId' });
    case 'ROUND_CUSTOMER':
      return validationError('ROUND_MISMATCH', 'A new round is for the same customer', { field: 'customerId' });
    case 'ROUND_CURRENCY':
      return validationError('ROUND_MISMATCH', 'A new round is in the same currency', { field: 'currency' });
    case 'QUOTE_REPLACED':
      return quoteReplaced();
    case 'QUOTE_ACCEPTED':
      return new ApiError('CONFLICT', 'The customer already confirmed this quote', { reason });
    case 'QUOTE_INVOICED':
      return new ApiError('CONFLICT', 'Part of this quote is already invoiced', { reason });
    case 'QUOTE_CANCELLED':
      return new ApiError('CONFLICT', 'This quote is closed', { reason });
  }
}

/** MUT-1176: the device as the document keeps it. */
function deviceSnapshotOf(c: Context<AppEnv>): { id: string; number: number; name: string } {
  const { id, number, name } = deviceOf(c);
  return { id, number, name };
}

/** MUT-726: the setup writes `issuing_setup_changed` counts, by their audit action. */
const SETUP_CHANGE_FIELDS: Readonly<Record<string, SetupChangeField>> = {
  'issuer_details.saved': 'details',
  'issuer_details.defaults_saved': 'defaults',
  'issuing.numbering_answered': 'numbering',
  'issuing.starting_number_set': 'starting_numbers',
  'tax_authority.disconnected': 'tax_authority',
};

/** MUT-726: GET/PUT /v1/issuer on a managed firm say so, and where each field comes from. */
function withManagedBy<T extends object>(issuer: T, managed: ManagedBy | null): T & { managedBy?: ManagedBy; sources?: Record<string, 'brand' | 'invoicing'> } {
  return managed ? { ...issuer, managedBy: managed, sources: issuerFieldSources() } : issuer;
}

/** MUT-725: whether the member's role issues on a Malafat firm: FIRM_ROLE_MATRIX's `issuing` row, the one place it is said. */
function issuingRoleOf(role: MembershipRole | null): boolean {
  return role !== null && roleCell('issuing', role) !== 'none';
}

/** MUT-725 (ADR-513 d3): 403 READ_ONLY_PROFILE with `details.reason: ROLE`, what the apps and Malafat read. */
export function issuingRoleRefusal(role: MembershipRole | null): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'Your role on this firm does not issue documents', { reason: 'ROLE', domain: 'issuing', role });
}

/**
 * MUT-1435 (epic MUT-1400): what sending an issued document by email needs; hosted only (the signed-out portal has no mailer).
 * `enabled` is DOCUMENT_SEND: off, the send route answers the switched-off 404 and the link route still serves links already mailed.
 */
export interface DocumentSendDeps {
  enabled: boolean;
  mailer: Mailer;
  /** The session pepper: signs the links. */
  pepper: string;
  /** The origin the link is built on (the portal's, where /v1 is served). Null: sending answers 503 MAILER_NOT_CONFIGURED. */
  linkOrigin: string | null;
  limiter: RateLimiter;
  /** MUT-2242: the day's caps per person (the sender) and per account (the payer); unset = none (tests that do not ask). */
  dailyPersonLimiter?: RateLimiter;
  dailyAccountLimiter?: RateLimiter;
  /** MUT-2242: called when a daily cap refuses a send, for the alert. */
  onDailyCap?: (scope: 'person' | 'account', info: { organizationId: string; userId: string }) => void;
  /** MUT-1436 (DOCUMENT_SMS): the SMS channel; null = off (the SMS channel answers 404). */
  sms: { transport: SmsTransport; senderId: string } | null;
}

/** MUT-667 (ADR-544): where the official rates come from (BOI_RATES_URL); `url` null = the stored rates only. */
export interface IssuingFx {
  url: string | null;
  timeoutMs: number;
  fetch?: typeof fetch;
  now?: () => Date;
  logger?: Pick<Logger, 'warn'>;
}

export function issuingRoutes(store: LedgerStore, issuedPdf: IssuedPdf | null = null, tax: IssuingTaxAuthority = { deps: null, portalOrigin: null }, external: IssuingExternalInvoices = { storage: null, ocr: null, urlTtlSeconds: 900 }, uniformFileHouse: UniformFileHouse = UNIFORM_FILE_HOUSE_PLACEHOLDER, metering = false, send: DocumentSendDeps | null = null, events: IssuingEvents = SILENT_ISSUING_EVENTS, fx: IssuingFx | null = null, identityVault: SealedIdVault | null = null, devices = false, storedBooks: StoredBooksOf | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // MUT-667 (ADR-544): the official rates a foreign-currency document is issued at; no `fx` = the stored rates only.
  const rateDeps: RepresentativeRateDeps = { store, url: fx?.url ?? null, timeoutMs: fx?.timeoutMs ?? 5000, attempts: new Map(), ...(fx?.fetch ? { fetch: fx.fetch } : {}), ...(fx?.logger ? { logger: fx.logger } : {}), ...(fx?.now ? { now: fx.now } : {}) };
  // MUT-725: a counted refusal on a Malafat firm sends `issuing_refused` (codes only).
  // MUT-1738: Malafat acting as the person changes nothing in issuing without a fresh step-up assertion.
  for (const path of ['/v1/issued-documents', '/v1/issued-documents/*', '/v1/issuer', '/v1/issuer/*', '/v1/issuing/*']) app.use(path, logIssuingRefusals(events), countIssuingRefusals(events),delegatedIssuingStepUp(store));

  const issuingProfile = (c: Context<AppEnv>, access: IssuingAccess) => issuingProfileOf(store, c, access);
  /** The Tax Authority connection and the issued-elsewhere inbox keep their owner-only writes (MUT-1260 leaves them). */
  const ownerWritable = (c: Context<AppEnv>, write: boolean) => issuingProfile(c, write ? 'settings' : 'read');
  /** MUT-736 (ADR-282): whether the payer's plan includes the Tax Authority connection (Starter doesn't). */
  const taxPlanOf = (organization: Organization, now: Date) => taxAuthorityPlanOf(store, organization, now);

  /** MUT-1975 (ADR-627, D-B5): a quote is issued only while QUOTES is on (422 FEATURE_OFF, as cheques and payment lines). */
  function assertQuotesOn(c: Context<AppEnv>, body: Pick<IssueBody, 'docType' | 'appliesToDocumentId'>): void {
    if (body.docType === 'QUOTE' && !c.get('quotes')) throw validationError('FEATURE_OFF', 'Quotes are not available yet', { field: 'docType' });
    // MUT-2167 (ADR-642): a tax invoice for an earlier document is a flow-map step, issued only while DOCUMENT_FLOW is on.
    if (invoicesEarlierDocument({ docType: body.docType, appliesToDocumentId: body.appliesToDocumentId ?? null }) && !c.get('documentFlow')) {
      throw new ApiError('VALIDATION_FAILED', 'only a receipt or an invoice-receipt pays an earlier document', { field: 'appliesToDocumentId', reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    }
  }

  /**
   * MUT-2143 (ADR-639, pick C): the lines of the client's newest delivery note that stands (not cancelled), to start the
   * next one from. Null when the client has none.
   */
  async function lastDeliveryNoteLines(organizationId: string, customerId: string) {
    const page = await store.issuing.list(organizationId, { docType: 'DELIVERY_NOTE', customerId }, { limit: 10, cursor: null });
    const cancelled = await store.issuing.cancellationsOf(organizationId, page.items.map((d) => d.id));
    const note = page.items.find((d) => !cancelled.has(d.id));
    if (!note) return null;
    const currency = note.currency as Currency;
    const pricesShown = note.grossMinor > 0n;
    return {
      fromDocumentId: note.id,
      pricesShown,
      lines: note.lines.map((l) => ({ description: l.description, kind: l.kind === 'SERVICE' ? ('SERVICE' as const) : ('GOODS' as const), quantity: quantityText(l.quantityMilli), unit: l.unit ?? null, unitPrice: pricesShown ? formatMoney({ minor: l.unitPriceMinor, currency }) : null })),
    };
  }

  /** MUT-2143 (ADR-639, pick C): this profile's document-type switches, as the person set them or MTB3A learned them. */
  async function typeSettingsOf(organizationId: string): Promise<DocumentTypeSetting[]> {
    const [switches, signals] = await Promise.all([store.issuing.documentTypeSwitches(organizationId), store.issuing.learnedSignals(organizationId)]);
    return documentTypeSettings(switches ?? {}, signals);
  }

  /**
   * MUT-2143 (ADR-639): a delivery note is issued only while DELIVERY_NOTES is on (422 FEATURE_OFF, as quotes) and while
   * the profile's switch (or, untouched, what MTB3A learned) has the type on (422 DOCUMENT_TYPE_OFF).
   */
  async function assertDeliveryNoteOn(c: Context<AppEnv>, organization: Organization, body: Pick<IssueBody, 'docType'>): Promise<void> {
    if (body.docType !== 'DELIVERY_NOTE') return;
    if (!c.get('deliveryNotes')) throw validationError('FEATURE_OFF', 'Delivery notes are not available yet', { field: 'docType' });
    if (!isTypeOn('DELIVERY_NOTE', await typeSettingsOf(organization.id))) throw validationError('DOCUMENT_TYPE_OFF', 'Delivery notes are turned off for this business', { field: 'docType' });
  }

  /** MUT-1975: a conversion's target, checked before the document is composed (whose dealer rule would answer first). */
  function assertConvertTarget(c: Context<AppEnv>, body: IssueBody, issuer: IssuerDetailsRecord): void {
    if (!body.fromQuote) return;
    if (!c.get('quotes')) throw validationError('FEATURE_OFF', 'Quotes are not available yet', { field: 'fromQuote' });
    const targets = countryRules(issuer.country).dealer.types.find((d) => d.value === issuer.dealerType)?.quoteTargets ?? [];
    if (!targets.includes(body.docType)) throw validationError('QUOTE_TARGET_NOT_ALLOWED', 'A quote of this business converts into another document type', { field: 'docType', targets });
  }

  /** MUT-1975: what a conversion reads of its quote, refused as the route refuses (the store re-checks under its lock). */
  async function quoteToConvert(c: Context<AppEnv>, organization: Organization, quoteId: string, issuer: IssuerDetailsRecord, target: IssuedDocType) {
    const quote = await store.issuing.getById(organization.id, quoteId);
    if (!quote) throw new ApiError('NOT_FOUND', 'No such quote', { field: 'fromQuote.id' });
    if (quote.docType !== 'QUOTE') throw validationError('NOT_A_QUOTE', 'This document is not a quote', { field: 'fromQuote.id' });
    const rows = (await store.issuing.quoteRows(organization.id, [quote.id])).get(quote.id)!;
    const facts = quoteFacts({ grossMinor: quote.grossMinor, validUntil: quote.validUntil ?? quote.documentDate }, rows.conversions, rows.cancellation, todayFor(organization, c.get('now')()));
    const targets = organizationRules(issuer.country, organization).dealer.types.find((d) => d.value === issuer.dealerType)?.quoteTargets ?? [];
    // MUT-2545: only the latest round is invoiced (the store re-checks under the quote's lock).
    if (positionOf(quote.id, (await store.issuing.quoteRoundsOf(organization.id, [quote.id])).get(quote.id) ?? []).replacedById) throw quoteReplaced();
    switch (convertRefusal(facts, target, targets)) {
      case 'QUOTE_CANCELLED':
        throw new ApiError('CONFLICT', 'This quote is cancelled', { reason: 'QUOTE_CANCELLED' });
      case 'QUOTE_FULLY_CONVERTED':
        throw new ApiError('CONFLICT', 'This quote is fully converted', { reason: 'QUOTE_FULLY_CONVERTED', conversions: facts.conversions.filter((x) => x.live).length });
      case 'QUOTE_TARGET_NOT_ALLOWED':
        throw validationError('QUOTE_TARGET_NOT_ALLOWED', 'A quote of this business converts into another document type', { field: 'docType', targets });
      case null:
        return { quote, facts };
    }
  }

  /** MUT-1975: the share chosen, as quote.ts takes it (amounts in the quote's currency). */
  function shareChoiceOf(share: NonNullable<IssueBody['fromQuote']>['share'], currency: string): ShareChoice {
    if (share.mode === 'FULL') return { mode: 'FULL' };
    if (share.mode === 'PERCENT') return { mode: 'PERCENT', percent: share.percent };
    return { mode: 'AMOUNT', amountMinor: parseAmount(share.amount, currency as Currency, 'fromQuote.share.amount') };
  }

  /** MUT-1975: the share and the starting lines of a conversion (refused: SHARE_INVALID, SHARE_EXCEEDS_REMAINING). */
  function convertStartFor(quote: IssuedDocumentRecord, facts: QuoteFacts<QuoteConversionView>, choice: ShareChoice) {
    const share = shareOf(choice, quote.grossMinor, facts.remainingMinor);
    if ('refused' in share) {
      if (share.refused === 'SHARE_INVALID') throw validationError('SHARE_INVALID', 'A share is a percent above 0 and at most 100 (two decimals), or an amount above 0', { field: 'fromQuote.share' });
      throw validationError('SHARE_EXCEEDS_REMAINING', 'This covers more than remains of the quote', { field: 'fromQuote.share', remaining: formatMoney({ minor: share.remainingMinor, currency: quote.currency as Currency }) });
    }
    const start = convertStartOf(quote, { mode: choice.mode, percentBasisPoints: share.percentBasisPoints, coversMinor: share.coversMinor, untouched: facts.convertedMinor === 0n });
    return { ...share, start, remainingAfterMinor: facts.remainingMinor - share.coversMinor };
  }

  /**
   * MUT-1975 (ADR-627): a conversion's plan: the quote, the share it covers, whether the request differs from the lines it
   * started with (then an outcome is required, unless only previewing), for the store to re-check under the quote's lock.
   */
  async function conversionOf(c: Context<AppEnv>, organization: Organization, body: IssueBody, issuer: IssuerDetailsRecord, issuedGrossMinor: bigint, preview: boolean) {
    const from = body.fromQuote;
    if (!from) return null;
    if (!c.get('quotes')) throw validationError('FEATURE_OFF', 'Quotes are not available yet', { field: 'fromQuote' });
    if (body.fromEntry || body.fromBundle || body.originalId || body.appliesToDocumentId || body.docType === 'QUOTE') {
      throw new ApiError('VALIDATION_FAILED', 'A quote converts on its own, not with an entry or another document', { field: 'fromQuote', reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    }
    const { quote, facts } = await quoteToConvert(c, organization, from.id, issuer, body.docType);
    if ((body.customerId ?? null) !== quote.customerId) throw validationError('QUOTE_MISMATCH', 'The quote is for another customer', { field: 'customerId' });
    if (body.currency !== quote.currency) throw validationError('QUOTE_MISMATCH', 'The quote is in another currency', { field: 'currency' });
    const choice = shareChoiceOf(from.share, quote.currency);
    const { coversMinor, percentBasisPoints, start, remainingAfterMinor } = convertStartFor(quote, facts, choice);
    const rateZero = quote.vatRateBasisPoints === 0;
    const ownRates = issuedUnderCore(quote.jurisdictionPackVersion);
    const pricesIncludeVat = body.pricesIncludeVat ?? issuer.pricesIncludeVat;
    const issued: ConvertStart = {
      pricesIncludeVat,
      discountMinor: body.discount ? parseAmount(body.discount, body.currency as Currency, 'discount') : 0n,
      lines: body.lines.map((l) => ({ description: l.description, kind: l.kind, quantityMilli: parseQuantity(l.quantity), unitPriceMinor: parseAmount(l.unitPrice ?? '0', body.currency as Currency, 'unitPrice'), discountMinor: l.discount ? parseAmount(l.discount, body.currency as Currency, 'discount') : 0n, pricesIncludeVat: l.pricesIncludeVat ?? pricesIncludeVat, ...(ownRates ? { vatExempt: false, taxRateBasisPoints: l.vatExempt ? 0 : (l.taxRateBasisPoints ?? issuer.taxRateBasisPoints ?? 0) } : { vatExempt: l.vatExempt === true }) })),
    };
    // A VAT flag means nothing on an exempt line or with no VAT at all: never read as a change.
    const plain = (s: ConvertStart): ConvertStart => ({ ...s, lines: s.lines.map((l) => ({ ...l, pricesIncludeVat: l.vatExempt || rateZero || l.taxRateBasisPoints === 0 ? false : l.pricesIncludeVat })) });
    const { amended, deltaPercent } = amendmentOf(plain(start), plain(issued), coversMinor, issuedGrossMinor);
    const outcome = amended ? (from.outcome === 'NEGOTIATED' || from.outcome === 'COUNTER_OFFER' ? from.outcome : null) : 'AS_QUOTED';
    if (outcome === null && !preview) throw validationError('CONVERT_OUTCOME_REQUIRED', 'Say why it differs from the quote: negotiated or the customer’s counter-offer', { field: 'fromQuote.outcome' });
    const input: QuoteConversionInput = {
      quoteId: quote.id,
      mode: choice.mode,
      percentBasisPoints,
      amountMinor: choice.mode === 'AMOUNT' ? choice.amountMinor : null,
      expectedConvertedMinor: facts.convertedMinor,
      amended,
      outcome: outcome ?? 'NEGOTIATED',
      note: amended ? (from.note?.trim() || null) : (from.note?.trim() || null),
    };
    const money = (minor: bigint) => formatMoney({ minor, currency: quote.currency as Currency });
    return { input, quote, facts, answer: { covers: money(coversMinor), remainingAfter: money(remainingAfterMinor), amended, deltaPercent } };
  }

  /** One issue, from a request (POST /v1/issued-documents, and each item of MUT-660's Issue all). Throws the route's errors. */
  async function issueOne(c: Context<AppEnv>, organization: Organization, request: IssueRequest, requestKey: string): Promise<{ document: IssuedDocumentRecord; created: boolean; warnings: CashLimitWarning[] }> {
      // MUT-2829: this request issued already and its answer was lost. Before any check: what it changed would refuse it now.
      const earlier = await store.issuing.issuedByKey(organization.id, requestKey);
      if (earlier) {
        if (request.quoteDraftId) await store.quoteDrafts.remove(organization.id, request.quoteDraftId);
        return { document: earlier, created: false, warnings: [] };
      }
      const body = splitBundle(request);
      // MUT-1956 (S4, ADR-705, Basel 2026-12-19; behind CUSTOMER_FIRST_STRICT, ADR-712, off until the phone floors are 50): money received issued to nobody (a receipt; an invoice-receipt from a
      // Received) needs a customer or an explicit Skip; the bare request older clients sent is refused. A receipt that pays
      // an earlier document (appliesToDocumentId) stands on that document and is not money received on its own.
      if (c.get('customerFirstStrict') && !body.customerId && !body.walkIn && !body.skipCustomer && !body.appliesToDocumentId && customerSkipAllowed(body.docType, body.fromEntry?.kind === 'received')) {
        throw new ApiError('VALIDATION_FAILED', 'Choose a customer, or send skipCustomer for a private sale', { field: 'customerId', reason: 'CUSTOMER_OR_SKIP_REQUIRED' });
      }
      assertQuotesOn(c, body);
      await assertDeliveryNoteOn(c, organization, body);
      const { user } = sessionAuth(c);
      const now = c.get('now')();
      // MUT-646 (S1-a): nothing is issued until the business details and the numbering answer are in.
      const [stored, setup] = await Promise.all([store.issuing.getIssuer(organization.id), store.issuing.getSetup(organization.id)]);
      // MUT-1853 (ADR-541): a business profile issues once its tax identity is complete (TAX_DETAILS_REQUIRED on).
      const identityGaps = await taxIdentityGapsOf(c, organization);
      // MUT-1740 (ADR-513 d5): a managed firm prints Malafat's brand pack, in the document's language, over its details.
      const managed = managedByOf(organization, c.get('malafatFirmIssuing'));
      const brandPack = managed ? await store.brandPacks.get(organization.id) : null;
      if (managed) {
        const items = missingItems(stored, setup, brandPack, body.language, identityGaps, c.get('oneBusinessIdentity')).filter((i) => i.required);
        if (items.length > 0) {
          throw new ApiError('CONFLICT', 'Finish the invoicing setup before issuing', { reason: 'ISSUING_SETUP_INCOMPLETE', missing: missingOfItems(items), fields: [], ...taxIdentityFieldsOf(identityGaps), missingItems: await fixLinksFor(c, items, brandPack) });
        }
      }
      const current = managed && stored ? brandedIssuer(stored, brandPack, body.language, c.get('oneBusinessIdentity')) : stored;
      const missing = managed ? [] : setupMissing(current, setup, await confirmedCountryOf(store, organization.id), identityGaps);
      if (missing.length > 0) throw new ApiError('CONFLICT', 'Finish the invoicing setup before issuing', { reason: 'ISSUING_SETUP_INCOMPLETE', missing, fields: detailsGaps(current ?? (await heldAsDetails(organization.id))), ...taxIdentityFieldsOf(identityGaps) });
      // MUT-740 (ADR-287 D4): a country whose rules aren't live issues nothing.
      await assertIssuingCountry(c, organization, current!.country);
      // MUT-85 (ADR-372): only a Received is paid in shares.
      if (body.fromEntry?.shareOf && body.fromEntry.kind !== 'received') throw new ApiError('VALIDATION_FAILED', 'Only a Received has shares', { field: 'fromEntry.shareOf' });
      // MUT-647 (AC3): an entry whose invoice was issued elsewhere gets no second document from MTB3A.
      if (body.fromEntry) {
        const [attached] = await store.issuing.liveExternal(organization.id, body.fromEntry.kind === 'owed' ? 'OWED' : 'RECEIVED', [body.fromEntry.id]);
        if (attached) throw new ApiError('CONFLICT', `This entry already has invoice ${attached.number}, issued elsewhere; remove it to issue one here`, { reason: 'EXTERNAL_INVOICE_ATTACHED', number: attached.number });
      }
      const issuer = current!;
      const transfer = await resolveTransfer(store, { organization, docType: body.docType, language: body.language, transfer: body.transfer, businessDetails: c.get('businessDetails') });
      assertConvertTarget(c, body, issuer);
      // MUT-2008 (ADR-657): a repeat date is the schedule's own, checked before anything is numbered.
      await assertRepeatIssue(c, store, organization, body);
      const credited = await creditedInvoice(organization.id, body);
      // MUT-2194: such a credit note moves no money, so there is no paid part to refund or keep.
      if (body.paidPart && credited && hasNoOwnOwed(credited)) throw validationError('PAID_PART_NOT_ALLOWED', 'This credit note moves no money: record a refund on its own', { field: 'paidPart' });
      const { documentDate, composed, vatTreatment, validUntil, exitTime, customerOrderRef: askedOrderRef } = await composeIssue(organization, body, issuer, todayFor(organization, now), credited);
      // MUT-1956 (S3b): a Skip on a Received is remembered, so a refused or held issue leaves it in To issue as a private sale.
      if (body.skipCustomer && body.fromEntry?.kind === 'received') await store.payments.markPrivateSale(organization.id, body.fromEntry.id, now);
      const customer = body.customerId ? await store.customers.getById(organization.id, body.customerId) : null;
      if (body.customerId && !customer) throw new ApiError('NOT_FOUND', 'No such customer', { field: 'customerId' });
      // MUT-1177: a walk-in buyer is nobody's client record: the document prints what was said, and the Tax Authority hears it.
      const walkIn = walkInBuyerOf(body, organizationRules(issuer.country, organization), credited);
      const buyer = walkIn ?? customer;
      // MUT-1975 (ADR-627): a conversion's share and outcome, checked before anything is numbered.
      const conversion = await conversionOf(c, organization, body, issuer, composed.grossMinor, false);
      // MUT-2056: a conversion that sends no order number starts with the quote's (the drawer sends what it shows, '' clears).
      const customerOrderRef = body.customerOrderRef === undefined && conversion && ORDER_REF_TYPES.has(body.docType) ? (conversion.quote.customerOrderRef ?? null) : askedOrderRef;
      // MUT-1853 (ADR-541): a tax document to a business at home needs its number; refused before numbering, so no number is used.
      if (c.get('taxDetailsRequired') && customerTaxIdRequiredToIssue(customer, body.docType, organizationRules(issuer.country, organization))) {
        throw new ApiError('CONFLICT', 'Add the customer’s VAT file or company number before issuing this document', { reason: 'CUSTOMER_TAX_ID_REQUIRED', customerId: customer!.id });
      }
      // I1-a: a document for a captured Received prints how that money came in.
      const fromPayment = body.fromEntry?.kind === 'received' ? await store.payments.getById(organization.id, body.fromEntry.id) : null;
      if (body.fromEntry?.kind === 'received' && !fromPayment) throw new ApiError('NOT_FOUND', 'No such entry', { field: 'fromEntry' });
      // MUT-1322 (ADR-705): the withholding tax kept by the client: the payment lines then hold gross − withheld.
      const withholding = withholdingOfIssue(c, body, composed.grossMinor, fromPayment);
      const { payment, paymentLines } = await paymentOf(c, organization, body, fromPayment, composed.grossMinor - (withholding?.withheldMinor ?? 0n), todayFor(organization, now));
      // MUT-1481 (L5): warn, never block, above the pack's cash limit for the payer (a walk-in is a private person).
      const cashWarning = cashLimitWarning(organizationRules(issuer.country, organization).cashLimits, paymentLines ?? [], customer?.kind ?? null, body.currency);
      const matter = await matterOf(organization, body, customer?.id ?? null, fromPayment?.projectId ?? null);
      const snapshot = walkIn ? walkInSnapshot(walkIn) : customerSnapshot(customer);
      const input: IssueDocumentInput = {
        organizationId: organization.id,
        docType: body.docType,
        documentDate,
        currency: body.currency,
        composed,
        issuer: issuerSnapshot(issuer, setup, transfer, await pageLayoutSnapshot(store, organization.id, c.get('pageLayout')), ownTaxOf(organizationRules(issuer.country, organization), issuer, credited)),
        customerId: customer?.id ?? null,
        customer: matter ? { ...snapshot, matter: matter.name } : snapshot,
        ...(walkIn ? { walkIn: true } : {}),
        projectId: matter?.id ?? null,
        language: body.language,
        style: issuer.documentStyle,
        ink: issuer.ink,
        notes: body.notes ?? null,
        dueDate: body.docType === 'TAX_INVOICE' || body.docType === 'PAYMENT_REQUEST' ? (body.dueDate ?? null) : null,
        validUntil,
        ...(exitTime ? { exitTime } : {}),
        ...(customerOrderRef ? { customerOrderRef } : {}),
        // MUT-2017 (ADR-673): the iQR on the PDF, decided now (ISSUED_IQR, or the person's `issued_iqr` grant; dark for this ship, epic MUT-2005).
        ...(organizationRules(issuer.country, organization).vat.statutory && (await featureOn(c, store, 'issued_iqr')) ? { hasIqr: true } : {}),
        ...(conversion ? { fromQuote: conversion.input } : {}),
        ...(body.replacesQuoteId ? { replacesQuoteId: body.replacesQuoteId } : {}),
        ...(body.fromRepeat ? { fromRepeat: { scheduleId: body.fromRepeat.scheduleId, date: body.fromRepeat.date } } : {}),
        ...(body.fromDeliveryNote ? { deliveryNoteId: body.fromDeliveryNote } : {}),
        originalId: body.originalId ?? null,
        paidPart: paidPartOf(body, documentDate, todayFor(organization, now)),
        payment,
        ...(paymentLines ? { paymentLines } : {}),
        ...withholdingFields(withholding),
        ...(body.fromBundle ? { fromBundle: body.fromBundle } : {}),
        appliesToDocumentId: body.appliesToDocumentId ?? null,
        fromEntry: body.fromEntry ? { kind: body.fromEntry.kind === 'owed' ? 'receivable' : 'payment', id: body.fromEntry.id, ...(body.fromEntry.shareOf ? { shareOf: body.fromEntry.shareOf } : {}) } : null,
        allocationNumber: null,
        vatTreatment,
        titlePrefix: docTypeName(body.language, body.docType, organizationRules(issuer.country, organization).version),
        coreVersion: ISSUING_CORE_VERSION,
        jurisdiction: issuer.country,
        jurisdictionPackVersion: organizationRules(issuer.country, organization).version,
        createdByUserId: user.id,
        // MUT-1176: a paired device's sale keeps the device; its owner stays the creator.
        ...(sessionAuth(c).device ? { device: deviceSnapshotOf(c) } : {}),
        requestKey,
        requestId: c.get('requestId'),
      };
      // MUT-735 (ADR-281): who pays for the document, recorded in the issue's transaction (a replay records nothing).
      if (metering) input.usage = await requestUsage(store, c, organization)();
      // MUT-572 (ADR-264): a 305/320 at or over the threshold, to a customer with a VAT number, carries an allocation number.
      const pack = organizationRules(issuer.country, organization);
      const clearance = pack.clearance;
      const needs = clearance?.needsAllocation({ docType: body.docType, currency: body.currency, documentDate, composed, customerTaxId: allocationTaxIdOf(buyer, issuer.country) }) ?? false;
      if (body.manualAllocation && !needs) {
        throw new ApiError('VALIDATION_FAILED', 'This document needs no allocation number', { field: 'manualAllocation', reason: 'ALLOCATION_NOT_NEEDED' });
      }
      if (needs && body.manualAllocation) {
        // MUT-711 (ADR-273): requested by hand. Issued only if the number it was requested for is still this document's.
        const allocationNumber = pack.expense.normalizeAllocationNumber(body.manualAllocation.number)!;
        input.allocate = clearance!.manualAllocator(allocationNumber, body.manualAllocation.forNumber);
        // MUT-2004 (ADR-560 amended): a number entered by hand for an entry the Tax Authority is holding ends that hold first.
        if (body.fromEntry && tax.deps) await cancelHoldsOfEntry(c, organization, issuer, { kind: body.fromEntry.kind, id: body.fromEntry.id, shareOf: body.fromEntry.shareOf ?? null }, now);
      }
      // MUT-736: on a plan without the connection (Starter) MTB3A never requests or reports a number, whatever is connected.
      const taxPlan = needs && !body.manualAllocation && tax.deps ? await taxPlanOf(organization, now) : null;
      if (needs && !body.manualAllocation && (!tax.deps || !taxPlan!.allowed)) {
        // MUT-711: the Tax Authority is off on this server (or, MUT-736, not on this plan), so MTB3A can't request the
        // number: the business enters it. `automaticOn` names the plan that would.
        const next = (await store.issuing.counters(organization.id)).find((k) => k.docType === body.docType)?.next ?? 1;
        throw new ApiError('CONFLICT', 'This invoice needs an allocation number: request it from the Tax Authority and enter it', { reason: 'ALLOCATION_NUMBER_REQUIRED', field: 'manualAllocation', next, automaticOn: taxPlan?.nextPlan ?? null });
      } else if (tax.deps && needs && !body.manualAllocation) {
        const ta = tax.deps;
        if (body.withoutAllocation) {
          // MUT-1952 (ADR-560): issuing without a number is the accountant's decision, never the owner's own: the hold must carry
          // the accountant's CONTINUE_APPROVED. The Tax Authority then hears CONTINUE as this issue goes through.
          const hold = await store.issuing.allocationHold(organization.id, body.withoutAllocation.heldKey);
          if (hold?.status !== 'CONTINUE_APPROVED') {
            throw new ApiError('CONFLICT', 'Your accountant decides whether this invoice is issued without an allocation number', { reason: 'ACCOUNTANT_APPROVAL_REQUIRED', heldKey: body.withoutAllocation.heldKey, status: hold?.status ?? null });
          }
          await reportDecision(ta, { vatNumberOf: async () => Number(issuer.vatId) }, organization.id, body.withoutAllocation.heldKey, 'CONTINUE', user.displayName?.trim() || user.email, now);
        } else {
          const docType = body.docType as 'TAX_INVOICE' | 'TAX_INVOICE_RECEIPT';
          const invoiceId = clearance!.allocationInvoiceId(organization.id, input.requestKey);
          const ask = clearance!.allocator(ta, organization.id, now, (number) =>
            clearance!.approvalRequest({ invoiceId, docType, number, vatNumber: issuer.vatId, customerTaxId: allocationTaxIdOf(buyer, issuer.country)!, customerName: buyer!.name || WALK_IN_NAME, documentDate, issuedOn: todayFor(organization, now), composed, currency: body.currency, ...(customer && isForeignCustomer(customer, issuer.country) ? { customerCountryCode: customer.country! } : {}), accountingSoftwareNumber: ta.accountingSoftwareNumber, userName: user.displayName?.trim() || user.email }),
          );
          // MUT-1953 (ADR-556): the answer is kept before the issue's transaction can fail; a retry of this key reuses it.
          input.allocate = grantedAllocator(store.issuing, { organizationId: organization.id, requestKey: input.requestKey, invoiceId, docType }, now, ask);
        }
      }
      const result = await store.issuing.issue(input, now);
      switch (result.kind) {
        case 'date_before_last':
          throw new ApiError('VALIDATION_FAILED', `Documents of this type are already dated ${result.lastDate}; a new one can't be earlier`, { field: 'documentDate', reason: 'DATE_BEFORE_LAST_DOCUMENT', lastDate: result.lastDate });
        case 'customer_not_found':
          throw new ApiError('NOT_FOUND', 'No such customer', { field: 'customerId' });
        case 'original_not_found':
          throw new ApiError('NOT_FOUND', 'No such tax invoice or live payment request for this customer', { field: body.originalId ? 'originalId' : 'appliesToDocumentId' });
        case 'original_paid':
          // MUT-643 (D5): `paid` names the part the client already paid when a `paidPart` choice would be taken.
          throw new ApiError(
            'VALIDATION_FAILED',
            result.paidMinor === undefined ? 'A credit note credits only what is still owed on this document' : 'The client already paid part of this: say whether it was refunded or kept as their credit',
            { field: result.paidMinor === undefined ? 'lines' : 'paidPart', reason: 'ORIGINAL_PAID', outstanding: result.outstandingMinor.toString(), ...(result.paidMinor === undefined ? {} : { paid: result.paidMinor.toString() }) },
          );
        case 'credit_exceeds_original':
          throw new ApiError('VALIDATION_FAILED', 'The credit notes on a document may not add up to more than it', { field: 'lines', reason: 'CREDIT_EXCEEDS_ORIGINAL', maximum: result.maximumMinor.toString(), ...(result.rateBasisPoints === undefined ? {} : { taxRateBasisPoints: result.rateBasisPoints }) });
        case 'country_changed':
          throw countryFromBilling(result.country);
        case 'original_changed':
          throw new ApiError('CONFLICT', 'The payments on this document changed while the credit note was being issued; try again', { reason: 'ORIGINAL_CHANGED' });
        case 'exceeds_outstanding':
          throw new ApiError('VALIDATION_FAILED', 'The payment is more than the document it applies to still owes', { field: 'lines', reason: 'EXCEEDS_OUTSTANDING', outstanding: result.outstandingMinor.toString() });
        case 'entry_not_found':
          throw new ApiError('NOT_FOUND', 'No such entry to issue for, or it already has a document', { field: 'fromEntry' });
        case 'allocation_failed':
          // MUT-1952 (ADR-560): a held issue is kept (its own connection: the issue rolled back) for the accountant's desk. Best effort, as a grant.
          if (result.outcome.kind === 'held') {
            try {
              // MUT-2004: with the entry it was for, so Issue all, the list and the drawer find it again.
              const entry = body.fromEntry ? { kind: body.fromEntry.kind, id: body.fromEntry.id, shareOf: body.fromEntry.shareOf ?? null } : null;
              await store.issuing.saveAllocationHold({ organizationId: organization.id, requestKey, docType: body.docType, currency: body.currency, documentDate, grossMinor: composed.grossMinor, customerName: (walkIn ? walkIn.name || WALK_IN_NAME : customer?.name)?.slice(0, 200) ?? null, message: result.outcome.message?.slice(0, 2000) ?? null, requestedByUserId: user.id, entry }, now);
            } catch {
              // The refusal is what the person needs now; the choice can still be reported by the cancel route.
            }
          }
          throw allocationError(result.outcome, requestKey);
        case 'entry_mismatch':
          throw new ApiError('VALIDATION_FAILED', `The document's ${result.field} must match the entry's`, { field: 'fromEntry', reason: 'ENTRY_MISMATCH', mismatch: result.field });
        case 'round_refused':
          throw roundRefusedError(result.reason);
        case 'quote_refused':
          if (result.reason === 'QUOTE_NOT_FOUND') throw new ApiError('NOT_FOUND', 'No such quote', { field: 'fromQuote.id' });
          if (result.reason === 'QUOTE_REPLACED') throw quoteReplaced();
          throw new ApiError('CONFLICT', result.reason === 'QUOTE_CHANGED' ? 'The quote changed meanwhile; open it again' : result.reason === 'QUOTE_CANCELLED' ? 'This quote is cancelled' : 'This quote is fully converted', { reason: result.reason });
        case 'quote_share_exceeds':
          throw validationError('SHARE_EXCEEDS_REMAINING', 'This covers more than remains of the quote', { field: 'fromQuote.share', remaining: formatMoney({ minor: result.remainingMinor, currency: body.currency as Currency }) });
        case 'original_refused':
          // MUT-2194 (ADR-642): a part of a tax invoice that bills a transaction invoice can't be credited.
          if (body.docType === 'CREDIT_NOTE') throw validationError(result.reason, 'A credit note on a tax invoice for a transaction invoice is for all of it', { field: 'lines' });
          throw originalRefusedError(result.reason);
        case 'delivery_note_refused':
          if (result.reason === 'DELIVERY_NOTE_NOT_FOUND') throw new ApiError('NOT_FOUND', 'No such delivery note for this customer', { field: 'fromDeliveryNote' });
          throw new ApiError('CONFLICT', result.reason === 'DELIVERY_NOTE_CANCELLED' ? 'This delivery note is cancelled' : 'This delivery note already has its invoice', { field: 'fromDeliveryNote', reason: result.reason });
        case 'repeat_issued':
          throw new ApiError('CONFLICT', 'This date was already issued', { reason: 'REPEAT_ALREADY_ISSUED', documentId: result.documentId });
        case 'plan_limit': {
          // MUT-731 (ADR-284): Starter's 3 documents a month are used up; nothing was issued and the key is released.
          const plan = input.usage!.plan;
          throw planLimitError({ limit: 'documents', plan, nextPlan: nextPlanFor(plan), canUpgrade: tax.canUpgrade ?? false, used: result.used, cap: result.cap, resetsOn: resetsOn(usageMonthOf(now)), ...giftDetail(input.usage) });
        }
        case 'issued':
          // MUT-1952: the owner's issue after the accountant's approval closes the hold (the decider stays as recorded).
          if (result.created && body.withoutAllocation) await store.issuing.decideAllocationHold({ organizationId: organization.id, requestKey: body.withoutAllocation.heldKey, from: ['CONTINUE_APPROVED'], to: 'ISSUED', at: now }).catch(() => null);
          // MUT-2007: the saved items the lines were filled from count their use (the lines are copies; best effort, never refuses an issue).
          if (result.created && (await featureOn(c, store, 'saved_items'))) await store.savedItems.touch(organization.id, body.lines.flatMap((l) => (l.savedItemId ? [l.savedItemId] : [])), now).catch(() => undefined);
          if (result.created) await audit(c, 'issued_document.issued', 'issued_document', result.document.id, { docType: result.document.docType, number: result.document.number, ...(walkIn ? { walkIn: true } : {}), ...versionStamp(pack) });
          // MUT-2545: the draft it was written from is sent; a replay clears one a first try left behind.
          if (body.quoteDraftId) await store.quoteDrafts.remove(organization.id, body.quoteDraftId);
          if (result.created && body.fromRepeat) await afterRepeatIssue(store, organization, body.fromRepeat.scheduleId, now);
          // MUT-725: the server's own record of an issue on a Malafat firm (Malafat sends no app events).
          if (result.created && isMalafatFirm(organization)) events.issued({ doc_type: result.document.docType.toLowerCase() as Lowercase<IssuedDocType>, surface: surfaceOf(sessionAuth(c)), managed_by: 'malafat' });
          return { ...result, warnings: cashWarning ? [cashWarning] : [] };
      }
  }

  /**
   * MUT-2004 (ADR-560 amended): the entry's open holds are cancelled at the Tax Authority (CANCEL, the owner's name), then closed
   * as CANCELLED by the owner, before an issue with a number entered by hand. A refused or unheard report throws the decision
   * route's own refusal and keeps the hold; nothing is issued. Only on a plan with the connection (MUT-736: else nothing is reported).
   */
  async function cancelHoldsOfEntry(c: Context<AppEnv>, organization: Organization, issuer: { vatId: string | null }, entry: AllocationHoldEntry, now: Date): Promise<void> {
    const open = (await store.issuing.openHoldsForEntries(organization.id, [entry.id])).filter((h) => holdIsFor(h, entry));
    if (open.length === 0 || !(await taxPlanOf(organization, now)).allowed) return;
    const { user } = sessionAuth(c);
    for (const hold of open) {
      await reportDecision(tax.deps!, { vatNumberOf: async () => (issuer.vatId ? Number(issuer.vatId) : null) }, organization.id, hold.requestKey, 'CANCEL', user.displayName?.trim() || user.email, now);
      // Guarded: an accountant's decision that landed meanwhile is kept (the report above already ended it at the Tax Authority).
      if (await store.issuing.decideAllocationHold({ organizationId: organization.id, requestKey: hold.requestKey, from: OPEN_ALLOCATION_HOLD_STATUSES, to: 'CANCELLED', decision: { byUserId: user.id, via: 'OWNER' }, at: now })) {
        await audit(c, 'issued_document.allocation_decision', 'issuer_details', organization.id, { choice: 'CANCEL', via: 'owner' });
      }
    }
  }

  /**
   * MUT-1322 (ADR-705): a 320/400's withholding tax, of its gross. From a captured Received: that Received's own (a lump
   * sum's share takes none). Refused: on another type, with an entry or a bundle (FIELD_NOT_ALLOWED_FOR_TYPE, field
   * `withholding`), or a bad percent or amount (WITHHOLDING_INVALID).
   */
  function withholdingOfIssue(c: Context<AppEnv>, body: IssueBody, grossMinor: bigint, fromPayment: PaymentRecord | null): Withholding | null {
    assertWithholdingAvailable(c.get('withholdingTax'), body.withholding);
    if (body.withholding) {
      if (!withholdingAllowedOn(body.docType)) throw validationError('FIELD_NOT_ALLOWED_FOR_TYPE', 'Only a receipt or a tax invoice/receipt carries withholding tax', { field: 'withholding' });
      if (body.fromEntry || body.fromBundle) throw validationError('FIELD_NOT_ALLOWED_FOR_TYPE', 'A document for a recorded payment takes that payment’s withholding', { field: 'withholding' });
      return withholdingFromBody(body.withholding, grossMinor, (text) => parseAmount(text, body.currency as Currency, 'withholding.amount'), withholdingInvalid);
    }
    const withheldMinor = fromPayment?.withheldMinor ?? 0n;
    if (!fromPayment || withheldMinor <= 0n || body.fromEntry?.shareOf || !withholdingAllowedOn(body.docType)) return null;
    return { withheldMinor, rateBasisPoints: fromPayment.withholdingRateBp ?? null };
  }

  /**
   * How the money came in, as the store takes it: `payment` (the `paymentDetails` mirror, line 0) and, MUT-1481, every
   * line when there is more than the one `payment` says (`payments[]`, a bundle). From a captured Received: that
   * payment's method, and (MUT-1443) the cheque recorded with it.
   */
  async function paymentOf(c: Context<AppEnv>, organization: Organization, body: IssueBody, fromPayment: PaymentRecord | null, grossMinor: bigint, today: string): Promise<{ payment: IssueDocumentInput['payment']; paymentLines: IssuedPaymentLineInput[] | null }> {
    if (body.fromBundle) {
      assertChequesOn(c);
      if (!c.get('paymentLines')) throw validationError('FEATURE_OFF', 'Paying in several lines is not available yet', { field: 'fromEntry' });
      const lines = await bundleLines(store, organization.id, body.fromBundle.bundleId);
      return { payment: mirrorOf(lines[0]), paymentLines: lines };
    }
    if (body.payments) {
      const lines = checkedPaymentLines(c, body.payments, { currency: body.currency as Currency, grossMinor, today, linesOn: c.get('paymentLines') });
      return { payment: mirrorOf(lines[0]), paymentLines: lines };
    }
    const line = fromPayment
      ? { method: fromPayment.method, reference: fromPayment.reference, receivedOn: fromPayment.receivedOn }
      : body.payment
        ? { method: body.payment.method, reference: body.payment.reference ?? null, receivedOn: pastMoneyDate(body.payment.receivedOn, today, 'payment.receivedOn'), ...(body.payment.card ? { card: body.payment.card } : {}) }
        : null;
    // MUT-1443 (ADR-493): a cheque line prints its cheque; from a Received, the one recorded with it.
    const cheque = await issuedChequeOf(c, store, organization.id, line, { fromPaymentId: fromPayment?.id ?? null, typed: body.payment?.cheque });
    assertIssuablePaymentMethod(line?.method, cheque);
    if (body.payment?.card && line?.method !== 'CARD') throw validationError('FIELD_NOT_ALLOWED_FOR_TYPE', 'Card details go with a card payment', { field: 'payment.card' });
    // MUT-1481: OTHER names itself (e.g. Bit).
    if (line?.method === 'OTHER' && !line.reference?.trim()) throw validationError('REFERENCE_REQUIRED', 'Say how it was paid (e.g. Bit)', { field: 'payment.reference' });
    return { payment: line ? { ...line, ...(cheque ? { cheque } : {}) } : null, paymentLines: null };
  }

  /**
   * MUT-1740 (Basel's refinement of A, 2026-12-11): a Partner gets each Malafat item's link; a Bookkeeper the same list
   * without them (Malafat refuses them on those pages). `returnTo` rides along only when it is a page of this portal (the
   * phone opens the same host). MUT-1883: an MTB3A item links to its portal page for everyone who opens the page.
   */
  async function fixLinksFor(c: Context<AppEnv>, items: readonly MissingItem[], pack: BrandPackRecord | null, returnTo: string | null = null): Promise<MissingItem[]> {
    const { organization, user, membershipRole } = sessionAuth(c);
    // MUT-1883: Malafat's templates outlive the pack on the profile's Malafat connection (the import copies them there).
    const malafat = pack?.links ?? (items.some((i) => i.fixIn === 'MALAFAT') ? await store.integrations.fixLinksOf(organization.id, 'MALAFAT') : null);
    const linked = withFixUrls(items, { malafat, partner: ownsProfile(organization, user.id, membershipRole), returnTo: portalPage(c, returnTo), portalOrigin: tax.portalOrigin, profileId: organization.id });
    return printedIsLocked(organization, c.get('malafatFirmIssuing'), user.id) ? lockedItems(linked) : linked;
  }

  /**
   * MUT-1883 (ADR-542): a portal or phone session on a managed firm changes the branding only. The invoicing items it
   * sends must stand as they are (409 MANAGED_IN_MALAFAT naming the field), and while the old brand pack is kept no
   * branding write is taken (409 BRAND_IMPORT_PENDING).
   */
  async function assertSessionDetailsWrite(organization: Organization, sent: Record<string, unknown>, current: IssuerDetailsRecord | null): Promise<void> {
    assertUnchanged(sent, current as Record<string, unknown> | null, (field) => managedInMalafat(field));
    if (await store.brandPacks.get(organization.id)) throw brandImportPending();
  }

  /** MUT-1883 (ADR-557 d5): a brand field the issuer details hold changed: every connected partner app is told. */
  async function brandChangedBetween(organizationId: string, before: IssuerDetailsRecord | null, after: IssuerDetailsRecord, at: Date): Promise<void> {
    const fields = ['phone', 'email', 'website', ...BRAND_DEFAULT_FIELDS] as const;
    if (fields.some((f) => (before?.[f] ?? null) !== (after[f] ?? null))) await store.businessBrand.changed(organizationId, at);
  }

  /** MUT-1883: an image write on a managed firm: Malafat's token is refused; a session waits for the import while a pack is kept. */
  async function brandImageProfile(c: Context<AppEnv>, field: 'logo' | 'signature' | 'stamp'): Promise<Organization> {
    const organization = await issuingProfile(c, 'brand');
    if (!managedByOf(organization, c.get('malafatFirmIssuing'))) return organization;
    if (sessionAuth(c).via) throw brandingInMtb3a(field);
    if (await store.brandPacks.get(organization.id)) throw brandImportPending(field);
    return organization;
  }

  function portalPage(c: Context<AppEnv>, returnTo: string | null): string | null {
    if (!returnTo) return null;
    try {
      const url = new URL(returnTo);
      const allowed = [new URL(c.req.url).origin, ...(tax.portalOrigin ? [new URL(tax.portalOrigin).origin] : [])];
      return allowed.includes(url.origin) ? url.toString() : null;
    } catch {
      return null;
    }
  }

  /**
   * MUT-725 (ADR-513 d4): the matter (project) a document is for, and the name it prints (frozen in the customer
   * snapshot as `matter`). From an entry: that entry's project. A credit note: its original's; a receipt paying a
   * document: that document's. Free-standing: the request's `projectId`, a project of this profile whose client is the
   * document's (422 PROJECT_CUSTOMER_MISMATCH); on a Malafat firm it is required (422 MATTER_REQUIRED).
   */
  async function matterOf(organization: Organization, body: IssueBody, customerId: string | null, fromPaymentProject: string | null): Promise<{ id: string; name: string } | null> {
    const named = async (id: string | null) => {
      const project = id ? await store.projects.getById(organization.id, id) : null;
      return project ? { id: project.id, name: project.name } : null;
    };
    // MUT-1975: a conversion carries its quote's matter.
    if (body.fromQuote) return named((await store.issuing.getById(organization.id, body.fromQuote.id))?.projectId ?? null);
    if (body.fromEntry?.kind === 'owed') return named((await store.receivables.getById(organization.id, body.fromEntry.id))?.projectId ?? null);
    if (body.fromEntry?.kind === 'received') return named(fromPaymentProject);
    const linked = body.originalId ?? body.appliesToDocumentId;
    if (linked) return named((await store.issuing.getById(organization.id, linked))?.projectId ?? null);
    if (!body.projectId) {
      if (isMalafatFirm(organization)) throw new ApiError('VALIDATION_FAILED', 'Choose the matter this document is for', { field: 'projectId', reason: 'MATTER_REQUIRED' });
      return null;
    }
    const project = await store.projects.getById(organization.id, body.projectId);
    if (!project) throw new ApiError('NOT_FOUND', 'No such matter', { field: 'projectId' });
    if (project.customerId === null || project.customerId !== customerId) throw new ApiError('VALIDATION_FAILED', "The matter belongs to another client", { field: 'projectId', reason: 'PROJECT_CUSTOMER_MISMATCH' });
    return { id: project.id, name: project.name };
  }

  function audit(c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) {
    const { organization, user, via, device } = sessionAuth(c);
    // MUT-1176: what a device did is the device's, not its owner's.
    if (device) return store.audit.append({ organizationId: organization.id, actorType: 'DEVICE', actorId: device.id, action, entityType, entityId, ...(metadata ? { metadata } : {}), requestId: c.get('requestId') });
    // MUT-726: every change to a managed firm's setup is counted (`issuing_setup_changed`, codes only).
    const field = SETUP_CHANGE_FIELDS[action];
    if (field && managedByOf(organization, c.get('malafatFirmIssuing'))) events.setupChanged({ managed_by: 'malafat', field });
    // MUT-1738 (ADR-513 d3): Malafat acting as the person: "(via Malafat)", and the two-step its assertion proved.
    const stepUp = c.get('stepUp');
    const delegated: JsonObject = via ? { via: DELEGATED_AUDIT_VIA, ...(stepUp ? { stepUp: { amr: stepUp.amr } } : {}) } : {};
    const merged = metadata || via ? { ...(metadata ?? {}), ...delegated } : null;
    return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType, entityId, ...(merged ? { metadata: merged } : {}), requestId: c.get('requestId') });
  }

  /**
   * MUT-1853 (ADR-541): a business profile's tax identity against its pack's `requiredForIssuing`, read only while
   * TAX_DETAILS_REQUIRED is on (`on` false: nothing is read and nothing is added to any answer). A personal profile has none.
   */
  async function taxIdentityOf(c: Context<AppEnv>, organization: Organization): Promise<{ on: boolean; gaps: TaxIdentityField[]; ownerRemindedAt: Date | null }> {
    // MUT-1962 (ADR-554): with one business identity the name, type and number print from it, so they gate issuing too.
    if (!(c.get('taxDetailsRequired') || c.get('oneBusinessIdentity')) || !c.get('clientIdentity') || !isBusinessProfile(organization)) return { on: false, gaps: [], ownerRemindedAt: null };
    const facts = await store.taxIdentities.issuingFactsOf(organization.id);
    const pack = await rulesOf(store, organization.id);
    return { on: true, gaps: taxIdentityGaps(facts, pack.taxIdentity.requiredForIssuing), ownerRemindedAt: facts?.ownerRemindedAt ?? null };
  }

  const taxIdentityGapsOf = async (c: Context<AppEnv>, organization: Organization) => (await taxIdentityOf(c, organization)).gaps;

  /** MUT-1962 (ADR-554): one business identity applies here: the flag, a vault, and a profile whose setup Malafat does not manage. */
  function oneIdentityOn(c: Context<AppEnv>, organization: Organization): boolean {
    return c.get('oneBusinessIdentity') && identityVault !== null && isBusinessProfile(organization) && !managedByOf(organization, c.get('malafatFirmIssuing'));
  }

  /**
   * MUT-1962 (ADR-554, D8): what an issuer body holds of the identity that differs from the owners is written to them
   * (their rules and refusals, named by the issuer field), audited as the issuer's. MUT-1970: also a Malafat-managed
   * firm's PUT /v1/issuer, so its name, type and number never live outside Business details (ADR-557).
   */
  async function identityThroughOwners(c: Context<AppEnv>, organization: Organization, fields: { legalName?: string | undefined; vatId?: string | undefined; dealerType?: DealerType | undefined }): Promise<void> {
    const vault = identityVault!;
    const { user } = c.get('identity');
    const identity = await store.taxIdentities.get(organization.id);
    const patch = identityPatchFromIssuer(fields, identity, openIdNumber(vault, identity));
    if (Object.keys(patch).length === 0) return;
    const written = await writeTaxIdentity(store, vault, { organization, userId: user.id, by: 'OWNER', patch, expectedVersion: identity?.version ?? null, now: c.get('now')(), copy: {} }).catch((err: unknown) => {
      throw asIssuerFieldError(err);
    });
    if (written.changedFields.length > 0) await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'tax_identity.updated', entityType: 'tax_identity', entityId: organization.id, metadata: { fields: written.changedFields, as: 'issuer' }, requestId: c.get('requestId') });
  }

  /**
   * MUT-1962 (ADR-554, D8): PUT /v1/issuer while Business details own the identity. What the body holds that differs from
   * the owners is written to them first (their rules and refusals, named by the issuer field); the details then save
   * with the owners' copy and the body's contacts. A body without the identity (a new client) takes it from the owners;
   * without a printable name and number yet, 409 ISSUING_SETUP_INCOMPLETE with TAX_IDENTITY.
   */
  async function saveIssuerFromOwners(c: Context<AppEnv>, organization: Organization, body: IssuerDetailsRequest, expectedVersion: number | null): Promise<IssuerDetailsRecord> {
    const vault = identityVault!;
    const { user } = c.get('identity');
    const now = c.get('now')();
    const current = await store.issuing.getIssuer(organization.id);
    if (expectedVersion === null && current) throw versionMismatch(current.version);
    if (expectedVersion !== null && !current) throw new ApiError('NOT_FOUND', 'No business details yet; send them without If-Match');
    if (current && current.version !== expectedVersion) throw versionMismatch(current.version);
    const { country, confirmed } = await issuerCountryOf(organization, body.country);
    await assertIssuingCountry(c, organization, country, 'save');
    if (!confirmed && current && country !== current.country && (await store.issuing.counters(organization.id)).some((k) => k.next > k.start)) {
      throw new ApiError('CONFLICT', 'The country cannot be changed after the first document', { reason: 'COUNTRY_LOCKED', field: 'country' });
    }
    const pack = organizationRules(country, organization);
    // MUT-2419: with no registration numbers, the number and the type are the documents' own and no owner holds them.
    const registered = pack.taxIdentity.registrationNumbers;
    const vatId = registered && body.vatId === undefined ? undefined : await printedNumberFor(c, organization, country, body.vatId, current);
    await identityThroughOwners(c, organization, registered ? { legalName: body.legalName, vatId, dealerType: body.dealerType } : { legalName: body.legalName });
    const address = addressFromIssuer(body, organization, country);
    if (address) {
      const moved = await store.organizations.updateOwned(organization.id, user.id, organization.version, { address }, null, now, { actorId: user.id, requestId: c.get('requestId'), fields: ['address'], preset: null }, { address: address.addressLine1!, city: address.city! });
      if (moved.kind === 'stale') throw versionMismatch(moved.record.version);
      if (moved.kind !== 'updated') throw new ApiError('NOT_FOUND', 'Profile not found');
    }
    const owners = await store.taxIdentities.get(organization.id);
    const profile = address ? ((await store.organizations.getById(organization.id)) ?? organization) : organization;
    const copy = issuerCopyOf(owners, openIdNumber(vault, owners), profile, country);
    const legalName = copy.legalName ?? current?.legalName;
    const printed = registered ? (copy.vatId ?? current?.vatId) : vatId;
    const dealerType = copy.dealerType ?? (registered ? current?.dealerType : 'COMPANY');
    if (!legalName || (!printed && registered) || printed === undefined || !dealerType) {
      const fields = taxIdentityGaps(issuingFactsOf(owners), pack.taxIdentity.requiredForIssuing);
      throw new ApiError('CONFLICT', 'Complete the business details first', { reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], fields: [], taxIdentityFields: fields });
    }
    const kept = current ? { ink: current.ink, documentStyle: current.documentStyle, defaultLanguage: current.defaultLanguage, paymentTermsDays: current.paymentTermsDays, bankDetails: current.bankDetails, footerNote: current.footerNote, offerAfterSave: current.offerAfterSave, offerSendAfterIssue: current.offerSendAfterIssue, defaultDocumentsPreference: current.defaultDocumentsPreference, accent: current.accent, signLine: current.signLine, signerName: current.signerName } : { ...DEFAULTS, defaultLanguage: pack.languages.default };
    const place = copy.address !== undefined ? { address: copy.address, city: copy.city ?? null } : { address: body.address !== undefined ? body.address : (current?.address ?? null), city: body.city !== undefined ? body.city : (current?.city ?? null) };
    const input: IssuerDetailsInput = { ...kept, legalName, vatId: printed, vatIdScheme: pack.taxId.scheme, country, dealerType, ...place, phone: body.phone ?? null, email: body.email ?? null, website: body.website ?? null, pricesIncludeVat: body.pricesIncludeVat ?? current?.pricesIncludeVat ?? false, ...taxColumnsOf(pack, body.tax) };
    // The owners' write may have moved the details' version on: the If-Match was checked above, before it.
    const fresh = await store.issuing.getIssuer(organization.id);
    const result = await store.issuing.putIssuer(organization.id, input, fresh ? fresh.version : null, now);
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No business details yet; send them without If-Match');
    if (result.kind === 'stale') throw versionMismatch(result.record.version);
    await audit(c, 'issuer_details.saved', 'issuer_details', organization.id);
    return result.record;
  }

  /** MUT-1962 (ADR-554): what Business details hold, for the Invoicing step to show as done (the setup read, flag on). */
  async function identityBlockOf(organization: Organization) {
    const [identity, rules] = await Promise.all([store.taxIdentities.get(organization.id), rulesOf(store, organization.id)]);
    return sharedIdentityBlockOf(identity, organization, rules);
  }

  /**
   * MUT-2639 (ADR-785): the country the issuer details are saved with. Once the owner has confirmed a billing address it is
   * that country, and a request can't name another; before that it is the request's, else what the details have, as ever.
   */
  async function issuerCountryOf(organization: Organization, asked: string | undefined): Promise<{ country: string; confirmed: boolean }> {
    const facts = (await store.issuing.rulesFactsOf([organization.id])).get(organization.id);
    const country = organizationRules(facts?.country ?? null, organization).country;
    if (facts?.confirmed && asked && asked !== country) throw countryFromBilling(country);
    return { country: asked ?? country, confirmed: facts?.confirmed === true };
  }

  /**
   * MUT-740 (ADR-287 D4), MUT-2419 (ADR-785): whether this business may issue as `country`. Its confirmed billing country is
   * the only one it issues under, so nobody issues Israel's documents for a business abroad. A country with no layer also
   * needs CORE_INVOICING, that confirmation, and a phone build that shows such documents (saving the details needs no build).
   */
  async function assertIssuingCountry(c: Context<AppEnv>, organization: Organization, country: string, step: 'save' | 'issue' = 'issue'): Promise<void> {
    const facts = (await store.issuing.rulesFactsOf([organization.id])).get(organization.id);
    if (facts?.confirmed && facts.country !== country) throw countryFromBilling(facts.country);
    assertLive(c.get('invoicingJurisdictions'), country);
    if (hasPack(country)) return;
    if (!facts?.confirmed) throw new ApiError('CONFLICT', 'Confirm the billing address first', { reason: 'BILLING_COUNTRY_REQUIRED', field: 'country' });
    const platform = c.req.header('x-app-platform');
    if (step === 'issue' && phoneTooOld(platform, c.req.header('x-app-build'))) throw new ApiError('APP_UPDATE_REQUIRED', 'Update the app to issue documents for this business', { platform });
  }

  /** MUT-2419: the number printed: checked by a country that has one; elsewhere as typed, '' for none, else the billing address's. */
  async function printedNumberFor(c: Context<AppEnv>, organization: Organization, country: string, typed: string | undefined, current: IssuerDetailsRecord | null): Promise<string> {
    const { taxId } = organizationRules(country, organization);
    if (hasPack(country)) {
      const number = new RegExp(taxId.pattern).test(typed ?? '') ? taxId.normalize(typed!) : null;
      if (number === null) throw validationError('VAT_ID_INVALID', 'This is not a valid VAT or company number', { field: 'vatId' });
      return number;
    }
    if (typed !== undefined) return typed.trim() ? (taxId.normalize(typed) ?? '') : '';
    if (current?.country === country) return current.vatId;
    return sessionAuth(c).via ? '' : ((await store.billingDetails.get(organization.id))?.taxNumber ?? '');
  }

  /** MUT-2791: what a profile without issuer details holds of them: the contacts. */
  const heldAsDetails = async (organizationId: string) => ({ address: null, city: null, ...(await store.issuing.getHeldContacts(organizationId)) });

  async function mustIssuer(organizationId: string): Promise<IssuerDetailsRecord> {
    const issuer = await store.issuing.getIssuer(organizationId);
    if (!issuer) throw new ApiError('VALIDATION_FAILED', 'Add the business details printed on documents first', { reason: 'ISSUER_DETAILS_REQUIRED' });
    return issuer;
  }

  /** The If-Match version, or null when the header is absent. */
  function ifMatch(c: Context<AppEnv>): number | null {
    const header = c.req.header('if-match');
    const expected = header === undefined ? null : Number(header.replace(/"/g, ''));
    if (expected !== null && !Number.isInteger(expected)) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a version number', { field: 'If-Match' });
    return expected;
  }

  const renderPdf = (render: IssuedPdfRenderer, doc: IssuedDocumentRecord, options: Omit<Parameters<IssuedPdfRenderer>[1], 'logo' | 'signatureImage' | 'stampImage'>) => renderIssuedWithLogo(store, issuedPdf, render, doc, options);

  /** The request's shape rules per type, then the pure compose (both the preview and the issue run this). */
  /** A credit note's tax invoice: it credits at that invoice's rate and can't be dated before it (review fix 1). */
  async function creditedInvoice(organizationId: string, body: IssueBody): Promise<IssuedDocumentRecord | null> {
    if (body.docType !== 'CREDIT_NOTE' || !body.originalId) return null;
    const original = await store.issuing.getById(organizationId, body.originalId);
    // MUT-643: an invoice-receipt may be credited too.
    if (!original || (original.docType !== 'TAX_INVOICE' && original.docType !== 'TAX_INVOICE_RECEIPT')) throw new ApiError('NOT_FOUND', 'No such tax invoice or invoice-receipt', { field: 'originalId' });
    return original;
  }

  /**
   * MUT-643 (D5): the paid-part choice, checked: only on a credit note; a refund's date follows the money-date rules
   * and is not before the credit note's own date.
   */
  function paidPartOf(body: IssueBody, documentDate: string, today: string): CreditPaidPart | null {
    if (!body.paidPart) return null;
    if (body.docType !== 'CREDIT_NOTE') throw new ApiError('VALIDATION_FAILED', 'Only a credit note says what happens to a paid part', { field: 'paidPart', reason: 'PAID_PART_NOT_ALLOWED' });
    if (body.paidPart.mode === 'KEEP') return { mode: 'KEEP' };
    const refundedOn = pastMoneyDate(body.paidPart.refundedOn, today, 'paidPart.refundedOn');
    if (refundedOn < documentDate) {
      throw new ApiError('VALIDATION_FAILED', `A refund can't be dated before its credit note (${documentDate})`, { field: 'paidPart.refundedOn', reason: 'DATE_BEFORE_CREDIT_NOTE', documentDate });
    }
    return { mode: 'REFUND', refundedOn, method: body.paidPart.method, reference: body.paidPart.reference?.trim() || null };
  }

  /** MUT-2194: a tax invoice with no Owed of its own: the money its credit note moves is none, so no paid part is asked about. */
  async function unownedCreditFacts(organizationId: string, invoice: IssuedDocumentRecord): Promise<{ outstandingMinor: bigint; paidMinor: bigint; maximumMinor: bigint }> {
    const [linked, owed] = await Promise.all([
      store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: [invoice.id] }),
      invoice.shareReceivableId ? store.receivables.getById(organizationId, invoice.shareReceivableId) : null,
    ]);
    const creditedMinor = linked.filter((d) => d.docType === 'CREDIT_NOTE' && d.originalId === invoice.id).reduce((sum, d) => sum + d.grossMinor, 0n);
    return { outstandingMinor: owed && creditedMinor === 0n ? unpaidShareMinor(invoice, owed) : 0n, paidMinor: 0n, maximumMinor: creditableMinorOf(invoice, owed, creditedMinor) };
  }

  /** MUT-643: the preview's credit-note facts (the store re-checks all of them under its locks). */
  async function creditNoteFacts(organizationId: string, original: IssuedDocumentRecord | null, creditMinor: bigint): Promise<{ outstandingMinor: bigint; paidMinor: bigint; maximumMinor: bigint } | null> {
    if (original && hasNoOwnOwed(original)) return unownedCreditFacts(organizationId, original);
    if (!original?.receivableId) return null;
    const owed = await store.receivables.getById(organizationId, original.receivableId);
    if (!owed) return null;
    const outstandingMinor = owed.status === 'OPEN' ? owed.grossMinor - owed.paidMinor - owed.creditedMinor : 0n;
    // Only credit notes credit an Owed a document owns, so its credited sum is theirs.
    const owned = owed.origin === 'ISSUED_DOCUMENT' && owed.originId === original.id;
    const maximumMinor = owned ? creditCap(original.grossMinor, owed.creditedMinor) : outstandingMinor;
    const paidMinor = owned && creditMinor > outstandingMinor ? (creditMinor < maximumMinor ? creditMinor : maximumMinor) - outstandingMinor : 0n;
    return { outstandingMinor, paidMinor, maximumMinor };
  }

  /**
   * MUT-667 (ADR-544, T3/T3b): the rate a foreign-currency document is issued at, read before anything is numbered, or
   * null for a base-currency document (and for a currency the profile can't issue in: compose refuses it). A credit
   * note keeps its original's rate and source. The person's own rate replaces the official one and keeps it beside.
   */
  async function fxChoiceFor(body: IssueBody, pack: JurisdictionPack, foreignOn: boolean, documentDate: string, original: IssuedDocumentRecord | null): Promise<FxRateChoice | null> {
    const base = pack.currency.base;
    const override = body.fxRateOverride?.rate;
    // MUT-1952: a credit note is in its original's currency, shekels included (a shekel note for a dollar invoice, or the other way round, is refused).
    if (original && original.currency !== body.currency) throw validationError('CURRENCY_MISMATCH', 'A credit note is in its original document\'s currency', { field: 'currency' });
    if (body.currency === base) {
      if (override !== undefined) throw validationError('FX_RATE_NOT_APPLICABLE', 'A document in the base currency has no exchange rate', { field: 'fxRateOverride' });
      return null;
    }
    // MUT-1955: a quote (and a delivery note) carries no shekel figures (compose drops them), so it reads no rate: a USD quote
    // issues while no official rate is published, and an own rate on one is refused as on a shekel document.
    if (isNoMoneyDocType(body.docType)) {
      if (override !== undefined) throw validationError('FX_RATE_NOT_APPLICABLE', 'A quote has no exchange rate', { field: 'fxRateOverride' });
      return null;
    }
    const foreign = pack.currency.foreign;
    if (!foreignOn || !foreign || !foreign.currencies.includes(body.currency)) return null;
    if (original) {
      if (override !== undefined) throw validationError('FX_RATE_FIXED_BY_ORIGINAL', 'A credit note keeps its original document\'s rate', { field: 'fxRateOverride' });
      if (original.currency !== body.currency || !original.baseCurrency || !original.fxRate || !original.fxRateDate || !original.fxRateSource) {
        throw validationError('CURRENCY_MISMATCH', 'A credit note is in its original document\'s currency', { field: 'currency' });
      }
      const proposed = original.fxRateProposed && original.fxRateProposedSource && original.fxRateProposedDate ? { rate: original.fxRateProposed, rateDate: original.fxRateProposedDate, source: original.fxRateProposedSource } : null;
      return { baseCurrency: original.baseCurrency, rate: original.fxRate, rateDate: original.fxRateDate, source: original.fxRateSource, proposed };
    }
    const official = await foreign.rateOn(rateDeps, documentDate, body.currency);
    if (override !== undefined) {
      const rate = parseOverrideRate(override);
      if (official && farFromProposed(rate, official.rate)) rateDeps.logger?.warn({ code: 'fx_rate_override_far', currency: body.currency }, 'own rate more than 10% from the official one');
      return { baseCurrency: base, rate, rateDate: documentDate, source: ISSUER_RATE_SOURCE, proposed: official ? { rate: canonicalRate(official.rate), rateDate: official.publishedOn, source: foreign.rateSource } : null };
    }
    if (!official) throw validationError('FX_RATE_UNAVAILABLE', `No official ${body.currency} rate is available for ${documentDate}; try again later or set a rate`, { field: 'currency', currency: body.currency });
    return { baseCurrency: base, rate: canonicalRate(official.rate), rateDate: official.publishedOn, source: foreign.rateSource, proposed: null };
  }

  /** The issue, the preview and the draft: the rate first (T3), then the pure compose with the profile's currencies. */
  async function composeIssue(organization: Organization, body: IssueBody, issuer: IssuerDetailsRecord, today: string, original: IssuedDocumentRecord | null) {
    const foreignOn = await foreignCurrencyOn(store, organization);
    const documentDate = pastMoneyDate(body.documentDate, today, 'documentDate');
    const pack = organizationRules(issuer.country, organization);
    const fx = await fxChoiceFor(body, pack, foreignOn, documentDate, original);
    // MUT-1866 (T6): zero-rated export for a client abroad, by default once the gate is on.
    const customer = body.customerId ? await store.customers.getById(organization.id, body.customerId) : null;
    const vatApplies = pack.documentTypes[body.docType].vatBearing && !pack.dealer.exemptFromVat(issuer.dealerType);
    const exports = pack.vat.treatments.some((t) => t.value === 'ZERO_RATED_EXPORT');
    const vatTreatment = resolveVatTreatment({ requested: body.vatTreatment, foreignOn: foreignOn && exports, vatApplies, customer, issuerCountry: issuer.country, original });
    return { ...composeFrom(organization, body, issuer, today, original, foreignOn, fx, vatTreatment), vatTreatment };
  }

  function composeFrom(organization: Organization, body: IssueBody, issuer: IssuerDetailsRecord, today: string, original: IssuedDocumentRecord | null, foreignOn: boolean, fx: FxRateChoice | null, vatTreatment: DocumentVatTreatment | null) {
    const documentDate = pastMoneyDate(body.documentDate, today, 'documentDate');
    if (original && documentDate < original.documentDate) {
      throw new ApiError('VALIDATION_FAILED', `A credit note can't be dated before its tax invoice (${original.documentDate})`, { field: 'documentDate', reason: 'DATE_BEFORE_ORIGINAL', originalDate: original.documentDate });
    }
    const needs = (ok: boolean, field: string, message: string) => {
      if (!ok) throw new ApiError('VALIDATION_FAILED', message, { field, reason: 'FIELD_NOT_ALLOWED_FOR_TYPE' });
    };
    const takesPayment = body.docType === 'TAX_INVOICE_RECEIPT' || body.docType === 'RECEIPT';
    // MUT-1957 (ADR-558): Skip (a private sale) names a document with no customer, and only where the type allows one.
    // MUT-1956 (S4): issueOne refuses the bare request (no customer, no Skip) before this, with CUSTOMER_OR_SKIP_REQUIRED.
    // MUT-1177: a walk-in buyer is for a sale paid on the spot, with no record behind it (no entry, quote, request or matter).
    const walkInOriginal = original?.customer.walkIn === true;
    if (body.walkIn && !walkInOriginal) {
      needs(
        (body.docType === 'TAX_INVOICE_RECEIPT' || body.docType === 'RECEIPT') && !body.customerId && !body.skipCustomer && !body.fromEntry && !body.fromQuote && !body.fromRepeat && !body.appliesToDocumentId && !body.projectId,
        'walkIn', 'only a new invoice-receipt or receipt, with no customer or record behind it, is a walk-in sale',
      );
    }
    if (body.skipCustomer) needs(!body.customerId && customerSkipAllowed(body.docType, body.fromEntry?.kind === 'received'), 'skipCustomer', 'this document cannot be issued without a customer');
    // MUT-660 (N1, superseded by ADR-558 for what the app offers): money received with no client takes an invoice-receipt linked to it (it posts no Owed).
    needs(body.docType === 'RECEIPT' || !!body.customerId || !!body.walkIn || walkInOriginal || (body.docType === 'TAX_INVOICE_RECEIPT' && body.fromEntry?.kind === 'received'), 'customerId', 'this document needs a customer');
    needs((body.docType === 'CREDIT_NOTE') === !!body.originalId, 'originalId', 'a credit note, and only a credit note, names the tax invoice it credits');
    // MUT-662: an invoice-receipt may settle a payment request (the store refuses any other original for it).
    // MUT-2167 (ADR-642): a tax invoice may document a receipt (the money came first); `invoicesEarlierOn` checks the flag.
    const invoicesEarlier = invoicesEarlierDocument({ docType: body.docType, appliesToDocumentId: body.appliesToDocumentId ?? null });
    needs(body.docType === 'RECEIPT' || body.docType === 'TAX_INVOICE_RECEIPT' || invoicesEarlier || !body.appliesToDocumentId, 'appliesToDocumentId', 'only a receipt or an invoice-receipt pays an earlier document, and a tax invoice documents a receipt or a transaction invoice');
    needs(!invoicesEarlier || (!body.fromEntry && !body.dueDate), invoicesEarlier && body.fromEntry ? 'fromEntry' : 'dueDate', 'a tax invoice for an earlier document stands on it: no entry and no due date');
    // MUT-1481: `payment` or `payments[]`, never both; a recorded entry or a bundle says how it was paid itself.
    if (body.payment && body.payments) throw validationError('PAYMENT_OR_PAYMENTS', 'Send payment or payments, not both', { field: 'payments' });
    const saysHowPaid = !!body.payment || !!body.payments || body.fromEntry?.kind === 'received' || !!body.fromBundle;
    needs(takesPayment === saysHowPaid, 'payment', 'an invoice-receipt or a receipt, and only those, says how the money came in');
    needs(!body.payments || !body.fromEntry, 'payments', 'a document for a recorded entry is paid the way the entry was');
    needs(!body.fromBundle || body.docType === 'RECEIPT', 'fromEntry', 'a bundle of cheques takes a receipt');
    needs(!body.fromBundle || (!body.payment && !body.payments && !body.appliesToDocumentId), 'fromEntry', 'a bundle says how it was paid and what it pays');
    const asksForOwed = body.docType === 'TAX_INVOICE' || body.docType === 'PAYMENT_REQUEST';
    needs(asksForOwed || !body.dueDate, 'dueDate', 'only a tax invoice or a payment request has a due date');
    needs(!body.fromEntry || (body.fromEntry.kind === 'owed') === asksForOwed, 'fromEntry', 'a tax invoice or a payment request is issued for an Owed entry; an invoice-receipt or a receipt for a Received one');
    needs(!body.fromEntry || body.docType !== 'CREDIT_NOTE', 'fromEntry', 'a credit note is issued from its tax invoice, not from an entry');
    // MUT-1975 (ADR-627): a quote is an offer: it stands on no entry and is the only type with a valid-until date.
    needs(!body.fromEntry || body.docType !== 'QUOTE', 'fromEntry', 'a quote is not issued for an entry');
    needs(body.docType === 'QUOTE' || body.validUntil === undefined, 'validUntil', 'only a quote has a valid-until date');
    // MUT-2545 (ADR-764): a new round, and the draft it was written from.
    needs(body.docType === 'QUOTE' || !body.replacesQuoteId, 'replacesQuoteId', 'only a quote is sent as a new round');
    needs(body.docType === 'QUOTE' || !body.quoteDraftId, 'quoteDraftId', 'only a quote is written from a draft');
    const validUntil = body.docType === 'QUOTE' ? (body.validUntil ?? defaultValidUntil(documentDate)) : null;
    // MUT-2143 (ADR-639): a delivery note stands on no entry; only it carries an exit time and units, and its prices are optional.
    const facts = organizationRules(issuer.country, organization).documentTypes[body.docType];
    needs(!body.fromEntry || body.docType !== 'DELIVERY_NOTE', 'fromEntry', 'a delivery note is not issued for an entry');
    needs(facts.hasExitTime || body.exitTime === undefined, 'exitTime', 'only a delivery note has an exit time');
    needs(facts.hasUnit || body.lines.every((l) => l.unit === undefined), 'unit', 'only a delivery note\'s lines carry a unit');
    needs(facts.pricesOptional || body.lines.every((l) => l.unitPrice !== undefined), 'unitPrice', 'every line of this document needs a price');
    // MUT-2539 (ADR-763): the invoice made from a delivery note stands on nothing else.
    needs(!body.fromDeliveryNote || (billsDeliveryNote(body.docType) && !body.fromEntry && !body.fromQuote && !body.fromRepeat && !body.appliesToDocumentId), 'fromDeliveryNote', 'an invoice, a payment request or an invoice-receipt bills a delivery note, on its own');
    const exitTime = facts.hasExitTime ? (body.exitTime ?? null) : null;
    // MUT-2056: the customer's order number goes on the types that take it; a credit note carries its tax invoice's.
    needs(ORDER_REF_TYPES.has(body.docType) || !body.customerOrderRef, 'customerOrderRef', 'this document has no customer order number');
    const customerOrderRef = ORDER_REF_TYPES.has(body.docType) ? (body.customerOrderRef || null) : body.docType === 'CREDIT_NOTE' ? (original?.customerOrderRef ?? null) : null;
    if (validUntil !== null && validUntilRefusal(documentDate, validUntil)) {
      throw validationError('VALID_UNTIL_INVALID', `A quote stands from its date (${documentDate}) for at most ${QUOTE_VALIDITY_MAX_DAYS} days`, { field: 'validUntil' });
    }
    const pack = withIssuingCurrencies(organizationRules(issuer.country, organization), foreignOn);
    assertOwnRates(pack, body, issuer, original);
    needs(pack.vat.statutory || !body.withholding, 'withholding', 'withholding tax belongs to a country’s rules');
    // MUT-667: amounts are typed in the document's own currency (JOD has three decimals).
    const base = (isSupportedCurrency(body.currency) ? body.currency : pack.currency.base) as Currency;
    const input: ComposeInput = {
      pack,
      fx,
      ...(vatTreatment === 'ZERO_RATED_EXPORT' ? { zeroRated: true } : {}),
      docType: body.docType,
      currency: body.currency,
      documentDate,
      dealerType: issuer.dealerType,
      documentDiscountMinor: body.discount ? parseAmount(body.discount, base, 'discount') : 0n,
      pricesIncludeVat: body.pricesIncludeVat ?? issuer.pricesIncludeVat,
      ...(original ? { vatRateBasisPoints: original.vatRateBasisPoints } : pack.vat.statutory ? {} : { vatRateBasisPoints: ownTaxOf(pack, issuer, null)?.rateBasisPoints ?? 0 }),
      lines: body.lines.map((l) => ({
        description: l.description,
        kind: l.kind,
        quantityMilli: parseQuantity(l.quantity),
        unitPriceMinor: l.unitPrice === undefined ? 0n : parseAmount(l.unitPrice, base, 'unitPrice'),
        discountMinor: l.discount ? parseAmount(l.discount, base, 'discount') : 0n,
        ...(l.pricesIncludeVat !== undefined ? { pricesIncludeVat: l.pricesIncludeVat } : {}),
        ...(l.vatExempt ? { vatExempt: true } : {}),
        ...(l.taxRateBasisPoints !== undefined ? { taxRateBasisPoints: l.taxRateBasisPoints } : {}),
        ...(l.unit?.trim() ? { unit: l.unit.trim() } : {}),
      })),
    };
    return { documentDate, composed: composeDocument(input), validUntil, exitTime, customerOrderRef };
  }

  /**
   * MUT-711 (ADR-273): whether MTB3A can request this document's allocation number itself (AUTOMATIC: the Tax Authority
   * is on here, the profile is connected and, MUT-736, the payer's plan includes the connection) or the business
   * requests it by hand (MANUAL). `automaticOn`: the plan on which it would be automatic, when the plan is why not.
   */
  async function allocationMode(clearance: NonNullable<JurisdictionPack['clearance']>, organization: Organization, now: Date): Promise<{ mode: 'AUTOMATIC' | 'MANUAL'; automaticOn: 'solo' | 'business' | 'firm' | null }> {
    if (!tax.deps) return { mode: 'MANUAL', automaticOn: null };
    const [connection, plan] = await Promise.all([store.issuing.getTaxConnection(organization.id), taxPlanOf(organization, now)]);
    if (!plan.allowed) return { mode: 'MANUAL', automaticOn: plan.nextPlan };
    return { mode: clearance.statusOf(connection, tax.deps.client.environment, now).state === 'connected' ? 'AUTOMATIC' : 'MANUAL', automaticOn: null };
  }

  /** MUT-711: the review step's allocation panel, or null when the document needs no number. */
  async function allocationPreview(pack: JurisdictionPack, organization: Organization, body: IssueBody, documentDate: string, composed: ComposedDocument, customer: Pick<CustomerRecord, 'taxId' | 'country'> | null, now: Date) {
    const clearance = pack.clearance;
    const customerTaxId = allocationTaxIdOf(customer, pack.country);
    if (!clearance || !customerTaxId || !clearance.needsAllocation({ docType: body.docType, currency: body.currency, documentDate, composed, customerTaxId })) return null;
    const organizationId = organization.id;
    const [{ mode, automaticOn }, counters] = await Promise.all([allocationMode(clearance, organization, now), store.issuing.counters(organizationId)]);
    return {
      mode,
      automaticOn,
      nextNumber: counters.find((k) => k.docType === body.docType)?.next ?? 1,
      documentDate,
      // MUT-667: what the Tax Authority is asked about: the shekel net of a foreign-currency document.
      net: formatMoney({ minor: legalAmountsOfComposed(body.currency, composed).netMinor, currency: legalAmountsOfComposed(body.currency, composed).currency as Currency }),
      customerTaxId,
      requestUrl: tax.manualAllocationUrl ?? clearance.DEFAULT_MANUAL_ALLOCATION_URL,
      // MUT-1642: no Tax Authority connection on this server (the pilot): nobody can connect yet.
      automaticAvailable: !!tax.deps,
    };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuer',
      tags: ['Issuing'],
      summary: 'The business details printed on this profile’s documents',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The details', IssuerDetailsSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const issuer = await store.issuing.getIssuer(organization.id);
      if (!issuer) throw new ApiError('NOT_FOUND', 'No business details yet', { reason: 'ISSUER_DETAILS_REQUIRED' });
      const managed = managedByOf(organization, c.get('malafatFirmIssuing'));
      // MUT-1740: what the next document prints in its default language (the brand pack over the invoicing items).
      const shown = managed ? brandedIssuer(issuer, await store.brandPacks.get(organization.id), issuer.defaultLanguage, c.get('oneBusinessIdentity')) : issuer;
      return c.json(withManagedBy(serializeIssuer(shown), managed), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issuer',
      tags: ['Issuing'],
      summary: 'Set the business details printed on documents',
      description: 'Without If-Match the details are created (409 VERSION_MISMATCH if they exist); with it they are replaced. Issued documents keep the details they were issued with.',
      security: PERSON_OR_MALAFAT,
      // MUT-710 (D10): sets the details sent to the Tax Authority, so the second step meets the person at setup's start.
      middleware: [requireScope('issuing:write'), requireTwoFactor(store)] as const,
      request: { body: jsonBody(IssuerDetailsRequestSchema) },
      responses: { 200: json('Saved', IssuerDetailsSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'details');
      const body = c.req.valid('json');
      const expectedVersion = ifMatch(c);
      const now = c.get('now')();
      // MUT-1883 (ADR-542): on a managed firm a session sets the branding (contacts) and Malafat's token the invoicing items.
      const managedFirm = managedByOf(organization, c.get('malafatFirmIssuing'));
      const sessionOnManaged = managedFirm !== null && !sessionAuth(c).via;
      const before = await store.issuing.getIssuer(organization.id);
      if (sessionOnManaged) {
        const country = body.country ?? (await rulesOf(store, organization.id)).country;
        const vatId = body.vatId === undefined ? undefined : (organizationRules(country, organization).taxId.normalize(body.vatId) ?? body.vatId);
        await assertSessionDetailsWrite(organization, { legalName: body.legalName?.trim() || undefined, vatId, dealerType: body.dealerType, country: body.country, pricesIncludeVat: body.pricesIncludeVat }, before);
      }
      // MUT-1962 (ADR-554): Business details own the identity; this save writes through to them (old phone builds, D8).
      if (oneIdentityOn(c, organization) || (sessionOnManaged && c.get('oneBusinessIdentity') && identityVault !== null && isBusinessProfile(organization))) {
        const saved = await saveIssuerFromOwners(c, organization, body, expectedVersion);
        await brandChangedBetween(organization.id, before, saved, now);
        return c.json(withManagedBy(serializeIssuer(saved), managedFirm), 200);
      }
      const { country, confirmed } = await issuerCountryOf(organization, body.country);
      const rules = organizationRules(country, organization);
      const registered = rules.taxIdentity.registrationNumbers;
      if (registered && body.vatId === undefined) throw new ApiError('VALIDATION_FAILED', 'vatId is required', { field: 'vatId' });
      if (registered && body.dealerType === undefined) throw new ApiError('VALIDATION_FAILED', 'dealerType is required', { field: 'dealerType' });
      const dealerType = registered ? body.dealerType! : 'COMPANY';
      // MUT-646: the defaults have their own step (PUT /v1/issuer/defaults); saving the details keeps them.
      const current = expectedVersion === null ? null : await store.issuing.getIssuer(organization.id);
      // MUT-740 (ADR-287 D1, D4): the country is chosen here, live, locked after the first document; an Israeli number's check digit counts.
      await assertIssuingCountry(c, organization, country, 'save');
      if (!confirmed && current && country !== current.country && (await store.issuing.counters(organization.id)).some((k) => k.next > k.start)) {
        throw new ApiError('CONFLICT', 'The country cannot be changed after the first document', { reason: 'COUNTRY_LOCKED', field: 'country' });
      }
      const vatId = await printedNumberFor(c, organization, country, body.vatId, current);
      const kept = current ? { ink: current.ink, documentStyle: current.documentStyle, defaultLanguage: current.defaultLanguage, paymentTermsDays: current.paymentTermsDays, bankDetails: current.bankDetails, footerNote: current.footerNote, offerAfterSave: current.offerAfterSave, offerSendAfterIssue: current.offerSendAfterIssue, defaultDocumentsPreference: current.defaultDocumentsPreference, accent: current.accent, signLine: current.signLine, signerName: current.signerName } : { ...DEFAULTS, defaultLanguage: rules.languages.default };
      const contact = { address: body.address ?? null, city: body.city ?? null, phone: body.phone ?? null, email: body.email ?? null, website: body.website ?? null };
      // MUT-726 (ADR-513 d5): on a firm whose setup Malafat manages, Malafat's Partner sets only the invoicing items here,
      // and a brand field may be sent only as it stands (MUT-1883: 422 BRANDING_IN_MTB3A; a session sets them, above).
      const managed = sessionOnManaged ? null : managedFirm;
      const stored = managed ? (current ?? (await store.issuing.getIssuer(organization.id))) : null;
      // MUT-1740: "as it stands" is what documents print now: the brand pack over the stored details.
      const brandPack = managed ? await store.brandPacks.get(organization.id) : null;
      const printed = stored ? brandedIssuer(stored, brandPack, stored.defaultLanguage, c.get('oneBusinessIdentity')) : null;
      if (managed) assertBrandUnchanged({ address: body.address, city: body.city, phone: body.phone, email: body.email, website: body.website }, printed ?? (brandPack ? { address: brandPack.address, city: null, phone: brandPack.phone, email: brandPack.email, website: brandPack.website } : null));
      const brand = managed ? { address: stored?.address ?? null, city: stored?.city ?? null, phone: stored?.phone ?? null, email: stored?.email ?? null, website: stored?.website ?? null } : contact;
      let legalName = body.legalName?.trim() ?? '';
      let identity: { vatId: string; dealerType: DealerType } = { vatId, dealerType };
      // MUT-1970 (ADR-557): with one business identity a managed firm's name, type and number go through Business details
      // too, and the details print their copy (and the profile's address), never the brand pack's.
      if (managed && c.get('oneBusinessIdentity') && identityVault && isBusinessProfile(organization)) {
        await identityThroughOwners(c, organization, registered ? { legalName: legalName || undefined, vatId, dealerType } : { legalName: legalName || undefined });
        const owners = await store.taxIdentities.get(organization.id);
        const profile = (await store.organizations.getById(organization.id)) ?? organization;
        const copy = issuerCopyOf(owners, openIdNumber(identityVault, owners), profile, country);
        legalName = copy.legalName ?? legalName;
        identity = { vatId: copy.vatId ?? vatId, dealerType: copy.dealerType ?? dealerType };
        Object.assign(brand, { address: copy.address ?? brand.address, city: copy.city ?? brand.city });
      }
      // MUT-1740: only a firm managed in Malafat may leave it empty (its brand pack names the firm).
      if (!legalName && !managedFirm) throw validationError('LEGAL_NAME_REQUIRED', 'Add the name printed on documents', { field: 'legalName' });
      const input: IssuerDetailsInput = { ...kept, legalName, vatId: identity.vatId, vatIdScheme: rules.taxId.scheme, country, dealerType: identity.dealerType, ...brand, pricesIncludeVat: body.pricesIncludeVat ?? current?.pricesIncludeVat ?? false, ...taxColumnsOf(rules, body.tax) };
      const result = await store.issuing.putIssuer(organization.id, input, expectedVersion, now);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No business details yet; send them without If-Match');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'issuer_details.saved', 'issuer_details', organization.id);
      await brandChangedBetween(organization.id, before, result.record, now);
      return c.json(withManagedBy(serializeIssuer(managed ? brandedIssuer(result.record, brandPack, result.record.defaultLanguage, c.get('oneBusinessIdentity')) : result.record), managedFirm), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issuer/defaults',
      tags: ['Issuing'],
      summary: 'Set the defaults new documents start with',
      description: 'MUT-646: the style, ink, language, VAT pricing, payment terms, bank details and footer; MUT-1633: the accent, the signer’s name and the sign-by-hand line (each unchanged when omitted, so older clients keep them). Needs the business details first (422 ISSUER_DETAILS_REQUIRED) and their version in If-Match. Issued documents keep what they were issued with.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(IssuerDefaultsRequestSchema) },
      responses: { 200: json('Saved', IssuerDetailsSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'defaults');
      const body = c.req.valid('json');
      const expectedVersion = ifMatch(c);
      if (expectedVersion === null) throw new ApiError('VALIDATION_FAILED', 'Send the details’ version in If-Match', { field: 'If-Match' });
      const current = await mustIssuer(organization.id);
      // MUT-2856: the bank account and the letterhead stay the owner's: somebody who manages the firm's money sends them only as they stand.
      if (sessionAuth(c).money?.manages) {
        const branded = brandedIssuer(current, await store.brandPacks.get(organization.id), current.defaultLanguage, c.get('oneBusinessIdentity'));
        const ownersField = (field: string) => new ApiError('ROLE_NOT_PERMITTED', 'Only the firm’s owners change this', { reason: 'OWNER_FIELD', field });
        // Left out, these two would be cleared, so leaving one out is a change too.
        assertUnchanged({ bankDetails: body.bankDetails ?? null }, { bankDetails: current.bankDetails }, ownersField);
        assertBrandUnchanged({ documentStyle: body.documentStyle, ink: body.ink, accent: body.accent, footerNote: body.footerNote ?? null, signLine: body.signLine, signerName: body.signerName }, branded, ownersField);
      }
      // MUT-726: on a managed firm Malafat's Partner sets the invoicing defaults (language, VAT pricing, terms, bank).
      // MUT-1883 (ADR-542): the letterhead (style, ink, accent, footer, signer, sign line) is the profile's, set by a
      // session; Malafat's token may send it only as it stands (422 BRANDING_IN_MTB3A), a session the invoicing items.
      if (managedByOf(organization, c.get('malafatFirmIssuing'))) {
        if (sessionAuth(c).via) assertBrandUnchanged({ documentStyle: body.documentStyle, ink: body.ink, accent: body.accent, footerNote: body.footerNote, signLine: body.signLine, signerName: body.signerName }, brandedIssuer(current, await store.brandPacks.get(organization.id), current.defaultLanguage, c.get('oneBusinessIdentity')));
        else await assertSessionDetailsWrite(organization, { defaultLanguage: body.defaultLanguage, pricesIncludeVat: body.pricesIncludeVat, paymentTermsDays: body.paymentTermsDays ?? null, bankDetails: body.bankDetails || null }, current);
      }
      const details = { legalName: current.legalName, vatId: current.vatId, vatIdScheme: current.vatIdScheme, country: current.country, dealerType: current.dealerType, address: current.address, city: current.city, phone: current.phone, email: current.email, website: current.website };
      const input: IssuerDetailsInput = { ...details, documentStyle: body.documentStyle, ink: body.ink, defaultLanguage: body.defaultLanguage, pricesIncludeVat: body.pricesIncludeVat, paymentTermsDays: body.paymentTermsDays ?? null, bankDetails: body.bankDetails || null, footerNote: body.footerNote || null, offerAfterSave: body.offerAfterSave ?? current.offerAfterSave, offerSendAfterIssue: body.offerSendAfterIssue ?? current.offerSendAfterIssue, defaultDocumentsPreference: body.defaultDocumentsPreference ?? current.defaultDocumentsPreference, ...letterheadOf(body, current) };
      const now = c.get('now')();
      const result = await store.issuing.putIssuer(organization.id, input, expectedVersion, now);
      if (result.kind === 'not_found') throw new ApiError('VALIDATION_FAILED', 'Add the business details printed on documents first', { reason: 'ISSUER_DETAILS_REQUIRED' });
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await store.issuing.markSetup(organization.id, 'defaultsSavedAt', now);
      await audit(c, 'issuer_details.defaults_saved', 'issuer_details', organization.id);
      await brandChangedBetween(organization.id, current, result.record, now);
      return c.json(serializeIssuer(result.record), 200);
    },
  );

  const logoError = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
  app.use(
    '/v1/issuer/logo',
    bodyLimit({
      maxSize: ISSUER_LOGO_MAX_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A logo is at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issuer/logo',
      tags: ['Issuing'],
      summary: 'Set the logo printed on documents',
      description: `MUT-646: the raw PNG or JPEG file, at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB (413 beyond). The type is read from the file itself (422 LOGO_NOT_AN_IMAGE). Each upload is kept unchanged, so documents already issued go on printing the logo they were issued with.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: { required: true, content: { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } } } },
      responses: { 204: { description: 'Saved' }, 413: logoError('PAYLOAD_TOO_LARGE'), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await brandImageProfile(c, 'logo');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const logo = await saveBusinessLogo(store, { organizationId: organization.id, bytes, at: c.get('now')(), logoPrints: issuedPdf ? (b) => issuedPdf.logoPrints(b) : null });
      await audit(c, 'issuer_logo.saved', 'issuer_details', organization.id, { logoId: logo.id, bytes: bytes.length });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuer/logo',
      tags: ['Issuing'],
      summary: 'The logo printed on new documents',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: { description: 'The image', content: { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const setup = await store.issuing.getSetup(organization.id);
      const logo = setup?.logoId ? await store.issuing.getLogo(organization.id, setup.logoId) : null;
      if (!logo) throw new ApiError('NOT_FOUND', 'No logo');
      return c.body(logo.bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': logo.contentType, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issuer/logo',
      tags: ['Issuing'],
      summary: 'Print new documents without a logo',
      description: 'MUT-646: issued documents keep theirs.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      responses: { 204: { description: 'Removed' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await brandImageProfile(c, 'logo');
      await store.issuing.clearLogo(organization.id, c.get('now')());
      await audit(c, 'issuer_logo.removed', 'issuer_details', organization.id);
      await store.businessBrand.changed(organization.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  /** MUT-1633: If-Match, when sent, is the business details' version the client last read; 409 once they moved. */
  async function assertDetailsVersion(c: Context<AppEnv>, organizationId: string): Promise<void> {
    const expected = ifMatch(c);
    if (expected === null) return;
    const current = await store.issuing.getIssuer(organizationId);
    if (!current || current.version !== expected) throw versionMismatch(current?.version ?? 0);
  }

  const imageContent = { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } };
  for (const { kind, path, name } of SIGN_IMAGE_ROUTES) {
    const tooLarge = () => signImageTooLarge(kind);
    app.use(path, bodyLimit({ maxSize: ISSUER_LOGO_MAX_BYTES, onError: (c) => c.json(tooLarge().toEnvelope(c.get('requestId')), tooLarge().status) }));

    app.openapi(
      createRoute({
        method: 'put',
        path,
        tags: ['Issuing'],
        summary: `Set the ${name} printed on documents`,
        description: `MUT-1633: the raw PNG or JPEG file, at most ${ISSUER_LOGO_MAX_BYTES / 1024} KB (413 beyond). The type is read from the file itself (422 NOT_AN_IMAGE). An optional If-Match carries the business details' version (409 VERSION_MISMATCH once they changed). Each upload is kept unchanged, so documents already issued go on printing the one they were issued with.`,
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:write')] as const,
        request: { body: { required: true, content: imageContent } },
        responses: { 204: { description: 'Saved' }, 413: logoError('PAYLOAD_TOO_LARGE'), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await brandImageProfile(c, kind);
        await assertDetailsVersion(c, organization.id);
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        const image = await saveSignImage(store, { organizationId: organization.id, kind, bytes, at: c.get('now')(), prints: issuedPdf ? (b) => issuedPdf.logoPrints(b) : null });
        await audit(c, `issuer_${kind}.saved`, 'issuer_details', organization.id, { [`${kind}Id`]: image.id, bytes: bytes.length });
        return c.body(null, 204);
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path,
        tags: ['Issuing'],
        summary: `The ${name} printed on new documents`,
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:read')] as const,
        responses: { 200: { description: 'The image', content: imageContent }, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'read');
        const id = (await store.issuing.getSetup(organization.id))?.[SIGN_IMAGE_SLOT[kind]];
        const image = id ? await store.issuing.getSignImage(organization.id, kind, id) : null;
        if (!image) throw new ApiError('NOT_FOUND', `No ${name}`);
        return c.body(image.bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': image.contentType, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
      },
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path,
        tags: ['Issuing'],
        summary: `Print new documents without a ${name}`,
        description: 'MUT-1633: issued documents keep theirs. An optional If-Match carries the business details\' version (409 VERSION_MISMATCH once they changed).',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:write')] as const,
        responses: { 204: { description: 'Removed' }, ...conflictResponse, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await brandImageProfile(c, kind);
        await assertDetailsVersion(c, organization.id);
        await removeSignImage(store, { organizationId: organization.id, kind, at: c.get('now')() });
        await audit(c, `issuer_${kind}.removed`, 'issuer_details', organization.id);
        return c.body(null, 204);
      },
    );
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issuing/numbering',
      tags: ['Issuing'],
      summary: 'Answer “already issuing documents elsewhere?”',
      description:
        'MUT-646: one answer, needed before the first document. `alreadyIssuing: false` starts every type without documents at 1 (undoing an earlier answer); `true` sets the next number of each type in `starts` (at least one), under the D3 rule: 409 HAS_DOCUMENTS, with nothing changed, when one of them has a document. Sending the same answer again is harmless.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(IssuingNumberingRequestSchema) },
      responses: { 200: json('Answered', IssuingSetupSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'setup');
      const { alreadyIssuing, starts } = c.req.valid('json');
      const entries = (Object.entries(starts ?? {}) as [IssuedDocType, number | undefined][]).filter((e): e is [IssuedDocType, number] => e[1] !== undefined);
      if (alreadyIssuing && entries.length === 0) throw new ApiError('VALIDATION_FAILED', 'Say where the numbering continues for at least one document type', { field: 'starts', reason: 'STARTS_REQUIRED' });
      if (!alreadyIssuing && entries.length > 0) throw new ApiError('VALIDATION_FAILED', 'Starting numbers go with alreadyIssuing: true', { field: 'starts', reason: 'FIELD_NOT_ALLOWED' });
      // Review fix: refuse before changing anything, so a refused answer is never half applied.
      const counters = await store.issuing.counters(organization.id);
      const issued = new Set(counters.filter((k) => k.next > k.start).map((k) => k.docType));
      const fixed = entries.find(([docType]) => issued.has(docType));
      if (fixed) throw new ApiError('CONFLICT', 'Documents of this type were already issued; their numbering is fixed', { reason: 'HAS_DOCUMENTS', docType: fixed[0] });
      // "No" puts every type without documents back to 1, so a corrected answer never leaves an earlier "yes" behind.
      const sets: [IssuedDocType, number][] = alreadyIssuing ? entries : counters.filter((k) => !issued.has(k.docType) && k.start !== 1).map((k) => [k.docType, 1]);
      for (const [docType, start] of sets) {
        const result = await store.issuing.setStartingNumber(organization.id, docType, start);
        if (result.kind === 'has_documents') throw new ApiError('CONFLICT', 'Documents of this type were already issued; their numbering is fixed', { reason: 'HAS_DOCUMENTS', docType });
      }
      await store.issuing.markSetup(organization.id, 'numberingAnsweredAt', c.get('now')());
      await audit(c, 'issuing.numbering_answered', 'issuer_details', organization.id, { alreadyIssuing, ...(entries.length ? { starts: Object.fromEntries(entries) } : {}) });
      return c.json(await setupOf(c, organization, c.get('invoicingJurisdictions')), 200);
    },
  );

  async function setupOf(c: Context<AppEnv>, organization: Organization, live: readonly string[], brand: { pack: BrandPackRecord | null; language: string } | null = null) {
    const organizationId = organization.id;
    const now = new Date();
    const [issuer, setup, connection, counters] = await Promise.all([store.issuing.getIssuer(organizationId), store.issuing.getSetup(organizationId), tax.deps ? store.issuing.getTaxConnection(organizationId) : null, store.issuing.counters(organizationId)]);
    // MUT-1853 (ADR-541): what the tax identity lacks, and when a bookkeeper last reminded the owners (flag on only).
    const identity = await taxIdentityOf(c, organization);
    // MUT-571: the Tax Authority step is done while the connection is good; until then (or without one here) it waits.
    // MUT-736: a connection kept on a plan without it (Starter, `suspended`) is not done either.
    const own = await rulesOf(store, organizationId);
    const { clearance } = own;
    const connected = !!tax.deps && !!clearance && clearance.statusOf(connection, tax.deps.client.environment, now).state === 'connected' && (await taxPlanOf(organization, now)).allowed;
    const done = (ok: boolean) => (ok ? ('done' as const) : ('todo' as const));
    // MUT-1740: a managed firm's details are complete when the brand pack and Malafat's invoicing items are in.
    const items = brand ? missingItems(issuer, setup, brand.pack, brand.language, identity.gaps, c.get('oneBusinessIdentity')) : null;
    const required = items?.filter((i) => i.required) ?? null;
    const confirmedCountry = await confirmedCountryOf(store, organizationId);
    const missing = required ? missingOfItems(required) : setupMissing(issuer, setup, confirmedCountry, identity.gaps);
    const detailsDone = required ? !required.some((i) => i.item !== 'numbering' && i.item !== 'taxIdentity') : detailsIn(issuer, confirmedCountry);
    return {
      ...(items ? { missingItems: items } : {}),
      steps: { details: done(detailsDone), logo: done(!!setup?.logoId), defaults: done(!!setup?.defaultsSavedAt), numbering: done(!!setup?.numberingAnsweredAt), taxAuthority: connected ? ('done' as const) : ('later' as const) },
      canIssue: missing.length === 0,
      missing,
      // MUT-2791: before the details exist, a held phone or email already answers 'phone|email'.
      fields: required ? [] : detailsGaps(issuer ?? (await heldAsDetails(organization.id))),
      ...taxIdentityFieldsOf(identity.gaps),
      ...(identity.on ? { ownerRemindedAt: identity.ownerRemindedAt?.toISOString() ?? null } : {}),
      ...(!brand && oneIdentityOn(c, organization) ? { identity: await identityBlockOf(organization) } : {}),
      introSeen: !!setup?.introSeenAt,
      hasLogo: !!setup?.logoId,
      hasSignature: !!setup?.signatureId,
      hasStamp: !!setup?.stampId,
      country: issuer?.country ?? null,
      countryLocked: counters.some((k) => k.next > k.start),
      // MUT-2419: a country with no layer is named only as the business's own.
      liveJurisdictions: [...new Set([...liveCountries(live), ...(isLive(live, own.country) ? [own.country] : [])])],
    };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/styles',
      tags: ['Issuing'],
      summary: 'The document styles a business can pick',
      description: 'MUT-570 (Basel, 2026-11-22): the portal and the app list these, so a new style appears without a client release.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The styles', IssuingStylesSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      await issuingProfile(c, 'read');
      return c.json({ styles: DOCUMENT_STYLES.map((key) => ({ key })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/due-suggestion',
      tags: ['Issuing'],
      summary: 'The due date a new invoice starts with (MUT-1607)',
      description: 'Days after the document date: the last one used for this customer on a tax invoice or payment request, else the profile\'s last, else the legacy payment-terms default, else null. Read-only.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: DueSuggestionQuerySchema },
      responses: { 200: json('The suggestion', DueSuggestionSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const { customerId } = c.req.valid('query');
      const [customer, profile, issuer] = await Promise.all([
        customerId ? store.issuing.dueHistory(organization.id, customerId, DUE_HISTORY_LIMIT) : null,
        store.issuing.dueHistory(organization.id, null, DUE_HISTORY_LIMIT),
        store.issuing.getIssuer(organization.id),
      ]);
      return c.json(suggestDue({ customer, profile, paymentTermsDays: issuer?.paymentTermsDays ?? null }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/order-ref-suggestion',
      tags: ['Issuing'],
      summary: 'The order number a new document to this customer starts with (MUT-2217)',
      description: 'The customer order number on the customer\'s newest document that carries one (credit notes excluded), else null. Read-only; the person may change or clear it. 404 for a customer that is not in the profile.',
      security: PERSON_OR_MALAFAT,
      // Epic MUT-2005 (dark): the prefill ships with the price list, behind saved_items (flag or the person's grant), before validation.
      middleware: [requireScope('issuing:read'), requireFeature(store, 'saved_items')] as const,
      request: { query: OrderRefSuggestionQuerySchema },
      responses: { 200: json('The suggestion', OrderRefSuggestionSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const { customerId } = c.req.valid('query');
      if (!(await store.customers.getById(organization.id, customerId))) throw new ApiError('NOT_FOUND', 'Not found');
      return c.json({ customerOrderRef: await store.issuing.lastOrderRef(organization.id, customerId) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/type-suggestion',
      tags: ['Issuing'],
      summary: 'The document type the issue form opens on (MUT-2151)',
      description:
        'In order: the client\'s documents preference (TAX_INVOICE_FIRST: tax invoice, PAYMENT_REQUEST_FIRST: transaction invoice, ON_PAYMENT: tax invoice/receipt; NO_DOCUMENT is skipped), the last opening document issued to the client, the last one this profile issued, the profile\'s default documents preference, the jurisdiction pack\'s default for the dealer type. Never a type the dealer type may not issue (an exempt dealer\'s tax invoice becomes a transaction invoice, its tax invoice/receipt a receipt); a quote only while QUOTES is on. Another profile\'s customer is 404. Read-only; answers whatever ISSUE_FIRST says. Cacheable for 30 seconds.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: TypeSuggestionQuerySchema },
      responses: { 200: json('The suggestion', TypeSuggestionSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const { customerId } = c.req.valid('query');
      const customer = customerId ? await store.customers.getById(organization.id, customerId) : null;
      if (customerId && !customer) throw new ApiError('NOT_FOUND', 'Not found');
      const [issuer, toClient, byBusiness] = await Promise.all([
        store.issuing.getIssuer(organization.id),
        customerId ? store.issuing.openingTypeHistory(organization.id, customerId, TYPE_HISTORY_LIMIT) : null,
        store.issuing.openingTypeHistory(organization.id, null, TYPE_HISTORY_LIMIT),
      ]);
      // No issuer details yet: the pack's first dealer type, so the answer is still one the first issue can use.
      const pack = await rulesOf(store, organization.id);
      const dealer = pack.dealer.types.find((d) => d.value === issuer?.dealerType) ?? pack.dealer.types[0];
      if (!dealer) throw new ApiError('NOT_FOUND', 'Not found');
      c.header('cache-control', 'private, max-age=30');
      // MUT-2143 (ADR-639, pick C): a client whose last opening document was a delivery note gets one again, with its lines.
      const deliveryNotesOn = c.get('deliveryNotes') && isTypeOn('DELIVERY_NOTE', await typeSettingsOf(organization.id));
      const suggestion = suggestType({ preference: customer?.documentsPreference ?? null, profilePreference: issuer?.defaultDocumentsPreference ?? null, customerRows: toClient, businessRows: byBusiness, rule: dealer, quotesOn: c.get('quotes'), deliveryNotesOn });
      if (!c.get('deliveryNotes')) return c.json(suggestion, 200);
      const prefill = suggestion.docType === 'DELIVERY_NOTE' && customer ? await lastDeliveryNoteLines(organization.id, customer.id) : null;
      return c.json({ ...suggestion, prefill }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/setup',
      tags: ['Issuing'],
      summary: 'Where this profile stands in the invoicing setup',
      description: 'MUT-646: the five steps; `canIssue` once the business details and the numbering answer are in (`missing` says which is not). The Tax Authority step stays `later` until the connection exists (MUT-571). MUT-1740: on a firm managed in Malafat, `missingItems` names each missing item in `language` (default: the default document language) with its source and, for a Partner, `fixUrl` to its Malafat field; `returnTo` (a page of this portal) rides on each link.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: IssuingSetupQuerySchema },
      responses: { 200: json('The setup', IssuingSetupSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const managed = managedByOf(organization, c.get('malafatFirmIssuing'));
      if (!managed) return c.json(await setupOf(c, organization, c.get('invoicingJurisdictions')), 200);
      // MUT-1740: what is missing, in the language asked (else the default), each with its Malafat link for a Partner.
      const [pack, issuer] = await Promise.all([store.brandPacks.get(organization.id), store.issuing.getIssuer(organization.id)]);
      const query = c.req.valid('query');
      const setup = await setupOf(c, organization, c.get('invoicingJurisdictions'), { pack, language: query.language ?? issuer?.defaultLanguage ?? 'he' });
      return c.json({ ...setup, missingItems: await fixLinksFor(c, setup.missingItems ?? [], pack, query.returnTo ?? null), managedBy: managed }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/rules',
      tags: ['Issuing'],
      summary: 'What the invoicing screens show and ask for, for the profile’s country',
      description:
        'MUT-743 (ADR-287): the business types, document types (and what each form asks), currency, document languages, tax-ID mask, per-line VAT exemption and clearance of the issuer’s jurisdiction pack, so the portal and the phone stop hard-coding Israel. `country` (optional) asks about a country before any details are saved; absent, it is the issuer details’ country, else the default. A country that is not live answers `live: false` with `rules: null` (clients show "not available yet"). A 404 means invoicing is off or does not apply to this profile, never "no rules". Display data only: the server keeps refusing what the pack refuses. Cacheable for five minutes. Since 1.149.0-mut743.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: IssuingRulesQuerySchema },
      responses: { 200: json('The rules', IssuingRulesSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const asked = c.req.valid('query').country;
      const country = asked ?? (await rulesOf(store, organization.id)).country;
      // MUT-2143 (ADR-639): the delivery note shows only while DELIVERY_NOTES is on and the profile has it on (switch or learned).
      // The cache is short so a switch shows within a minute (clients refetch the rules after changing it).
      const typeSettings = c.get('deliveryNotes') ? await typeSettingsOf(organization.id) : undefined;
      c.header('cache-control', `private, max-age=${c.get('deliveryNotes') ? 60 : 300}`);
      // MUT-667 (ADR-544): the foreign currencies show only while the owner holds `issuing_foreign_currency`.
      // MUT-1975 (ADR-627): the quote shows only while QUOTES is on.
      // MUT-2152 (ADR-637): the flow map shows only while DOCUMENT_FLOW is on.
      return c.json(rulesFor(country, c.get('invoicingJurisdictions'), (code) => organizationRules(code, organization), await foreignCurrencyOn(store, organization), c.get('quotes'), c.get('documentFlow'), typeSettings, organization.currencies), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/setup/intro-seen',
      tags: ['Issuing'],
      summary: 'The introduction to issuing was read',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      responses: { 200: json('The setup', IssuingSetupSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'setup');
      await store.issuing.markSetup(organization.id, 'introSeenAt', c.get('now')());
      return c.json(await setupOf(c, organization, c.get('invoicingJurisdictions')), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/settings',
      tags: ['Issuing'],
      summary: 'Numbering per document type',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The counters', IssuingSettingsSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      return c.json(await settingsOf(c, organization), 200);
    },
  );

  /** GET /v1/issuing/settings: the counters, and (MUT-2143, while DELIVERY_NOTES is on) the document-type switches. */
  async function settingsOf(c: Context<AppEnv>, organization: Organization) {
    const [counters, switches] = await Promise.all([store.issuing.counters(organization.id), c.get('deliveryNotes') ? store.issuing.documentTypeSwitches(organization.id) : null]);
    // MUT-2143: the switches exist once the issuer details do (null before); while the flag is off they are not shown.
    const byType = new Map(counters.map((k) => [k.docType, k]));
    return {
      // MUT-2143: the delivery note's counter shows only while DELIVERY_NOTES is on (older clients list every counter).
      counters: ISSUED_DOC_TYPES.filter((t) => t !== 'DELIVERY_NOTE' || c.get('deliveryNotes')).map((docType) => {
        const k = byType.get(docType);
        return { docType, start: k?.start ?? 1, next: k?.next ?? 1, hasDocuments: !!k && k.next > k.start };
      }),
      ...(managedByOf(organization, c.get('malafatFirmIssuing')) ? { managedBy: 'MALAFAT' as const } : {}),
      ...(switches ? { documentTypeSettings: documentTypeSettings(switches, await store.issuing.learnedSignals(organization.id)) } : {}),
    };
  }

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/issuing/settings',
      tags: ['Issuing'],
      summary: 'Turn document types on or off for this business (MUT-2143)',
      description:
        "MUT-2143 (ADR-639, Basel's pick C with the Document types switch): `documentTypes` maps a switchable type (today only DELIVERY_NOTE) to the person's choice: true or false wins for good over what MTB3A read from the records (source PERSON); null returns it to the reading (source INFERRED). The answer's `documentTypeSettings` (as in the rules) says each type's `enabled`, `source` and `offer`. Owner only (as the other invoicing settings). 422 FEATURE_OFF while DELIVERY_NOTES is off; 409 ISSUER_DETAILS_REQUIRED before the issuer details exist. Since 1.468.0-mut2143.",
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(IssuingSettingsPatchSchema) },
      responses: { 200: json('The settings', IssuingSettingsSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'documentTypes');
      if (!c.get('deliveryNotes')) throw validationError('FEATURE_OFF', 'Delivery notes are not available yet', { field: 'documentTypes' });
      const { documentTypes } = c.req.valid('json');
      const changes = documentTypes.DELIVERY_NOTE === undefined ? {} : { DELIVERY_NOTE: documentTypes.DELIVERY_NOTE };
      const saved = await store.issuing.setDocumentTypeSwitches(organization.id, changes, c.get('now')());
      if (!saved) throw new ApiError('CONFLICT', 'Save the business details first', { reason: 'ISSUER_DETAILS_REQUIRED' });
      await audit(c, 'issuing.document_types_changed', 'issuer_details', organization.id, { documentTypes: changes });
      return c.json(await settingsOf(c, organization), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issuing/starting-numbers/{docType}',
      tags: ['Issuing'],
      summary: 'Set the first number of a document type',
      description: 'D3: for a business moving from another tool. Refused with 409 (reason HAS_DOCUMENTS) once a document of that type exists. MUT-2601: a saved number also answers the numbering question (PUT /v1/issuing/numbering), so the same number sent again accepts it.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocTypeParamSchema, body: jsonBody(StartingNumberRequestSchema) },
      responses: { 200: json('Set', IssuingCounterSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'setup');
      const { docType } = c.req.valid('param');
      const { start } = c.req.valid('json');
      const result = await store.issuing.setStartingNumber(organization.id, docType, start);
      if (result.kind === 'has_documents') throw new ApiError('CONFLICT', 'Documents of this type were already issued; their numbering is fixed', { reason: 'HAS_DOCUMENTS' });
      // MUT-2601: Malafat's Numbering card saves through here, so a saved number is the firm's numbering answer.
      await store.issuing.markSetup(organization.id, 'numberingAnsweredAt', c.get('now')());
      await audit(c, 'issuing.starting_number_set', 'issuer_details', organization.id, { docType, start });
      return c.json({ docType, start: result.counter.start, next: result.counter.next, hasDocuments: false }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/preview',
      tags: ['Issuing'],
      summary: 'What a document would say, without issuing it',
      description: 'D7: stateless. The same rules and math as issuing; nothing is written and no number is taken.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { body: jsonBody(IssueDocumentRequestSchema) },
      responses: { 200: json('The totals', IssuedDocumentPreviewSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const issuer = await mustIssuer(organization.id);
      await assertIssuingCountry(c, organization, issuer.country);
      const body = splitBundle(c.req.valid('json'));
      assertQuotesOn(c, body);
      await assertDeliveryNoteOn(c, organization, body);
      const now = c.get('now')();
      // MUT-1607: a transfer that would be refused at issue is refused here too.
      await resolveTransfer(store, { organization, docType: body.docType, language: body.language, transfer: body.transfer, businessDetails: c.get('businessDetails') });
      const original = await creditedInvoice(organization.id, body);
      assertConvertTarget(c, body, issuer);
      const { documentDate, composed, vatTreatment, validUntil } = await composeIssue(organization, body, issuer, todayFor(organization, now), original);
      const customer = body.customerId ? await store.customers.getById(organization.id, body.customerId) : null;
      const buyer = walkInBuyerOf(body, organizationRules(issuer.country, organization), original) ?? customer;
      const allocation = await allocationPreview(organizationRules(issuer.country, organization), organization, body, documentDate, composed, buyer, now);
      // MUT-1966 (ADR-555): a number would be needed, but the customer has none (or there is no customer): none is requested.
      const pack = organizationRules(issuer.country, organization);
      const allocationSkipped = allocation ? null : allocationSkippedOf(pack.clearance, { docType: body.docType, currency: body.currency, documentDate, composed }, buyer, pack.country);
      // MUT-1481 (L5): the same lines and cash warning the issue would give (nothing is written).
      const fromPayment = body.fromEntry?.kind === 'received' ? await store.payments.getById(organization.id, body.fromEntry.id) : null;
      const withholding = withholdingOfIssue(c, body, composed.grossMinor, fromPayment);
      const { paymentLines } = await paymentOf(c, organization, body, fromPayment, composed.grossMinor - (withholding?.withheldMinor ?? 0n), todayFor(organization, now));
      const cashWarning = cashLimitWarning(organizationRules(issuer.country, organization).cashLimits, paymentLines ?? [], customer?.kind ?? null, body.currency);
      const warnings = cashWarning ? [{ code: cashWarning.code, limit: formatMoney({ minor: cashWarning.limitMinor, currency: cashWarning.currency as Currency }), currency: cashWarning.currency }] : [];
      const facts = await creditNoteFacts(organization.id, original, composed.grossMinor);
      const conversion = await conversionOf(c, organization, body, issuer, composed.grossMinor, true);
      // MUT-667: the document's own currency (a foreign one too), with its shekel equivalent beside (`fx`).
      const own = (isSupportedCurrency(body.currency) ? body.currency : organizationRules(issuer.country, organization).currency.base) as Currency;
      const shown = (minor: bigint) => formatMoney({ minor, currency: own });
      const creditNote = facts ? { outstanding: shown(facts.outstandingMinor), paid: shown(facts.paidMinor), maximum: shown(facts.maximumMinor) } : null;
      return c.json({ ...serializeComposedTotals({ ...composed, currency: own }), fx: serializeFx(composed.fx), vatTreatment: (vatTreatment ?? 'STANDARD') as DocumentVatTreatment, allocation, allocationSkipped, creditNote, warnings, validUntil, fromQuote: conversion?.answer ?? null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents',
      tags: ['Issuing'],
      summary: 'Issue a tax invoice, invoice-receipt, receipt or credit note',
      description:
        'Irreversible: the document takes the next number of its type and is never changed or removed (a credit note corrects a tax invoice). It posts its money: a tax invoice an Owed, an invoice-receipt an Owed paid in full, a receipt a Received (paying appliesToDocumentId when given), a credit note a credit on its tax invoice up to what is still owed (422 ORIGINAL_PAID beyond). The date may not be in the future nor before the last document of its type (422 DATE_BEFORE_LAST_DOCUMENT). Sending the same Idempotency-Key again returns the same document. MUT-646: 409 ISSUING_SETUP_INCOMPLETE (`details.missing`, and `details.fields` for what the details still lack: address, city, phone|email) until the business details and the numbering answer are in. MUT-1853 (ADR-541, since 1.419.0-mut1853, with `tax_details_required`): `missing` may hold TAX_IDENTITY with `details.taxIdentityFields`; and a tax invoice, invoice-receipt or credit note to a BUSINESS customer at home without its number is 409 CONFLICT `details.reason` CUSTOMER_TAX_ID_REQUIRED with `details.customerId` (no number is used; receipts and payment requests are never refused for it). Owner or bookkeeper.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), requireTwoFactor(store), idempotent(store, 'issued_document.issue', { takesOver: true })] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(IssueDocumentRequestSchema) },
      responses: { 201: json('Issued', IssuedDocumentSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { document, warnings } = await issueOne(c, organization, c.req.valid('json'), c.req.valid('header')['idempotency-key']);
      const [read] = await withState(c, organization, [document]);
      // MUT-1481 (L5): what the issue warns about; it went through.
      return c.json({ ...read!, ...(warnings.length ? { warnings: warnings.map((w) => ({ code: w.code, limit: formatMoney({ minor: w.limitMinor, currency: w.currency as Currency }), currency: w.currency })) } : {}) }, 201);
    },
  );

  // MUT-1176: a partner app's paired device issues through the same issueOne: one numbering, one allocation, one audit.
  let dayCloseDevice: DayCloseRouteDeps['device'] = null;
  if (devices) registerDeviceIssuing();
  function registerDeviceIssuing(): void {
    /** The device's profile, if it issues here: the owner's own rule (issuingProfileOf), and never a firm Malafat feeds. */
    const deviceIssuingProfile = async (c: Context<AppEnv>): Promise<Organization> => {
      assertDeviceScope(c, 'issuing:device');
      const { organization, writerOfRecord } = sessionAuth(c);
      const issues = writerOfRecord !== 'MALAFAT' && !isMalafatFirm(organization) && isBusinessProfile(organization) && (await invoicingOn(store, organization, c.get('invoicingForAll')));
      if (!issues) throw new ApiError('CONFLICT', 'This business does not issue documents in MTB3A', { reason: 'ISSUING_OFF' });
      return organization;
    };
    const deviceErrors = { 401: json('DEVICE_REVOKED or DEVICE_EXPIRED: pair again', ErrorEnvelopeSchema), 403: json('PRINCIPAL_NOT_ACCEPTED; INSUFFICIENT_SCOPE; TWO_FACTOR_SETUP_REQUIRED (the owner turned two-step off)', ErrorEnvelopeSchema) } as const;
    // MUT-1274: the close and its X, registered with the person's routes below.
    dayCloseDevice = { profile: deviceIssuingProfile, errors: deviceErrors };

    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issuing-device/issued-documents',
        tags: ['Partner devices'],
        summary: 'Issue a sale’s document from a paired device (MUT-1176)',
        description: 'An invoice-receipt (320) or a receipt (400), by the same rules, numbering and allocation as POST /v1/issued-documents, which describes each field. The document carries `device`. An Idempotency-Key is the device’s own: the same key from another device, or from the owner, is another document. A field this route does not take is 422. Where an allocation number is needed and MTB3A can’t request it: 409 ALLOCATION_NUMBER_REQUIRED or TAX_AUTHORITY_NOT_CONNECTED, with no number typed by hand.',
        security: DEVICE_ONLY,
        middleware: [idempotent(store, 'issued_document.issue_device')] as const,
        request: { headers: IdempotencyHeaderSchema, body: jsonBody(DeviceIssueDocumentRequestSchema) },
        responses: { 201: json('Issued', IssuedDocumentSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...deviceErrors },
      }),
      async (c) => {
        const organization = await deviceIssuingProfile(c);
        const { document, warnings } = await issueOne(c, organization, c.req.valid('json'), claimKeyFor(c.get('auth'), c.req.valid('header')['idempotency-key']));
        const [read] = await withState(c, organization, [document]);
        return c.json({ ...read!, ...(warnings.length ? { warnings: warnings.map((w) => ({ code: w.code, limit: formatMoney({ minor: w.limitMinor, currency: w.currency as Currency }), currency: w.currency })) } : {}) }, 201);
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: '/v1/issuing-device/issued-documents/{documentId}',
        tags: ['Partner devices'],
        summary: 'A document this device issued (MUT-1176)',
        description: 'Any other document of the business, another device’s included, is 404.',
        security: DEVICE_ONLY,
        request: { params: IssuedDocumentIdParamSchema },
        responses: { 200: json('The document', IssuedDocumentSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...deviceErrors },
      }),
      async (c) => {
        const organization = await deviceIssuingProfile(c);
        const document = await store.issuing.getById(organization.id, c.req.valid('param').documentId);
        if (!document || document.device?.id !== deviceOf(c).id) throw new ApiError('NOT_FOUND', 'No such document');
        return c.json((await withState(c, organization, [document]))[0]!, 200);
      },
    );
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents',
      tags: ['Issuing'],
      summary: 'Issued documents: search, status, month and sort (newest first by default)',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: ListIssuedDocumentsQuerySchema },
      responses: { 200: json('A page', IssuedDocumentPageSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const q = await withResolvedExternals(organization.id, c.req.valid('query'));
      const notSent = q.notSent === 'true' && c.get('documentSend');
      const accepted = q.accepted === 'true' && (await featureOn(c, store, 'quote_accept'));
      const status = q.state || notSent || q.quoteState || accepted ? { today: todayFor(organization, c.get('now')()), ...(q.state ? { state: q.state } : {}), ...(notSent ? { notSent } : {}), ...(q.quoteState ? { quoteState: q.quoteState } : {}), ...(accepted ? { accepted } : {}) } : null;
      const filter = { ...listFilterOf(q), ...(status ? { status } : {}) };
      // MUT-1988: `count=only`: the chip counts' own definition of each state (the list's filters, the state chip and Not sent), capped.
      if (q.count === 'only') {
        const counts = await store.issuing.counts(organization.id, listFilterOf(q), { today: todayFor(organization, c.get('now')()), notSent: notSent === true, withNotSent: c.get('documentSend') });
        return c.json({ items: [], nextCursor: null, count: cappedCount(q.state ? counts[q.state] : counts.all) }, 200);
      }
      const page = await store.issuing.list(organization.id, { ...filter, sort: q.sort }, { limit: q.limit, cursor: q.cursor ? decodeSortedCursor(q.cursor, q.sort) : null });
      const items = await withOpenInquiries(c, store, organization.id, await issuedListItems(store, c, organization, page.items, { customerId: q.customerId, flow: q.include === 'flow', billing: q.billing === 'true' }), (d) => ({ type: 'issued_document', id: d.id }));
      return c.json({ items, nextCursor: page.nextCursor ? encodeSortedCursor(q.sort, page.nextCursor) : null }, 200);
    },
  );

  // MUT-1641 (M3): registered before /{documentId}, which would take "counts" for an id.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/counts',
      tags: ['Issuing'],
      summary: 'How many documents each status chip holds',
      description:
        'MUT-1641: the list\'s filters minus `state`; `notSent=true` counts only documents not sent. Counts only, never money (ADR-004), and equal to what the list returns for each state. `notSent` is null while sending documents is off. Accountants (read grant) too. Since 1.362.0-mut1641.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: IssuedDocumentCountsQuerySchema },
      responses: { 200: json('The counts', IssuedDocumentCountsSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const q = await withResolvedExternals(organization.id, c.req.valid('query'));
      const withNotSent = c.get('documentSend');
      const today = todayFor(organization, c.get('now')());
      const filter = listFilterOf(q);
      // MUT-1700: the month menu's months take every filter but the month itself (from/to) and the chip.
      const { from, to, ...withoutMonth } = filter;
      void from;
      void to;
      const [counts, months] = await Promise.all([
        store.issuing.counts(organization.id, filter, { today, notSent: q.notSent === 'true', withNotSent }),
        store.issuing.months(organization.id, withoutMonth, { today, notSent: withNotSent && q.notSent === 'true' }),
      ]);
      return c.json({ ...counts, months }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/convert-start',
      tags: ['Issuing'],
      summary: 'What converting a quote would cover, and the lines it starts with (MUT-1975)',
      description:
        'MUT-1975 (ADR-627): for the convert drawer. The share (FULL, PERCENT with `percent`, AMOUNT with `amount`), what would remain, and the lines to start from: FULL on a quote with nothing converted yet starts from its own lines; anything else from one line naming the quote and the share (N1, N2). Owner or bookkeeper (it prepares an issue). Refused as the issue refuses: 404, 422 NOT_A_QUOTE, 409 QUOTE_CANCELLED, 409 QUOTE_FULLY_CONVERTED, 422 QUOTE_TARGET_NOT_ALLOWED, 422 SHARE_INVALID, 422 SHARE_EXCEEDS_REMAINING, 422 FEATURE_OFF while QUOTES is off. Writes nothing. Since 1.450.0-mut1975.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, query: QuoteConvertStartQuerySchema },
      responses: { 200: json('The share and the starting lines', QuoteConvertStartResponseSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      if (!c.get('quotes')) throw validationError('FEATURE_OFF', 'Quotes are not available yet', { field: 'documentId' });
      const q = c.req.valid('query');
      const issuer = await mustIssuer(organization.id);
      const { quote, facts } = await quoteToConvert(c, organization, c.req.valid('param').documentId, issuer, q.docType);
      const choice: ShareChoice = q.mode === 'FULL' ? { mode: 'FULL' } : q.mode === 'PERCENT' ? { mode: 'PERCENT', percent: q.percent ?? '' } : { mode: 'AMOUNT', amountMinor: parseAmount(q.amount ?? '0', quote.currency as Currency, 'amount') };
      const { coversMinor, start, remainingAfterMinor } = convertStartFor(quote, facts, choice);
      const money = (minor: bigint) => formatMoney({ minor, currency: quote.currency as Currency });
      return c.json(
        {
          covers: money(coversMinor),
          remainingAfter: money(remainingAfterMinor),
          start: {
            lines: start.lines.map((l) => ({ description: l.description, kind: l.kind, quantity: quantityText(l.quantityMilli), unitPrice: money(l.unitPriceMinor), discount: money(l.discountMinor), pricesIncludeVat: l.pricesIncludeVat, vatExempt: l.vatExempt, ...(l.taxRateBasisPoints !== undefined ? { taxRateBasisPoints: l.taxRateBasisPoints } : {}) })),
            discount: money(start.discountMinor),
            pricesIncludeVat: start.pricesIncludeVat,
            customerOrderRef: ORDER_REF_TYPES.has(q.docType) ? (quote.customerOrderRef ?? null) : null,
          },
        },
        200,
      );
    },
  );

  registerAfterIssueRoutes(app, {
    store,
    manualAllocationUrl: tax.manualAllocationUrl ?? null,
    profileFor: (c, access) => issuingProfile(c, access),
    audit: (c, action, documentId) => audit(c, action, 'issued_document', documentId),
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/requests/{idempotencyKey}',
      tags: ['Issuing'],
      summary: 'What became of an issue whose answer was lost (MUT-2829)',
      description: 'ISSUED carries the document. RUNNING: the request is still being worked on; ask again. NONE: it issued nothing. Found by the Idempotency-Key it was sent with, even when the server failed after the document was written. Since 1.692.0-mut2829.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: OperationKeyParamSchema },
      responses: { 200: json('What became of it', IssueRequestOutcomeSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const key = c.req.valid('param').idempotencyKey;
      // The claim first: one that ends between the two reads has its document by the second.
      const claim = await store.idempotency.get(organization.id, claimKeyFor(c.get('auth'), key));
      const document = await store.issuing.issuedByKey(organization.id, key);
      if (document) return c.json({ status: 'ISSUED' as const, document: (await withState(c, organization, [document]))[0]! }, 200);
      const running = claim?.status === 'PENDING' && c.get('now')().getTime() - claim.createdAt.getTime() < ABANDONED_AFTER_MS;
      return c.json({ status: running ? ('RUNNING' as const) : ('NONE' as const) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}',
      tags: ['Issuing'],
      summary: 'One issued document',
      description: 'MUT-2152 (ADR-637): while `document_flow` is on, it carries `nextSteps` (the legal next steps from the jurisdiction pack\'s flow map) and `chain` (its linked documents). Since 1.461.0-mut2152.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('The document', IssuedDocumentSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const document = await store.issuing.getById(organization.id, c.req.valid('param').documentId);
      if (!document) throw new ApiError('NOT_FOUND', 'No such document');
      const read = (await withState(c, organization, [document], undefined, true))[0]!;
      // MUT-2176 (ADR-643): the papers linked to it, in link order; never part of the chain.
      const papers = c.get('linkedPapers') ? { papers: (await store.attachments.papersOf(organization.id, document.id, MAX_ISSUED_PAPERS)).map(serializePaper) } : {};
      // MUT-2799, MUT-2800: what may still be owed to this document, and when its original went out.
      const after = await afterIssueFactsOf(c, store, organization, document);
      return c.json({ ...read, ...papers, ...after }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/events',
      tags: ['Issuing'],
      summary: "A document's log",
      description:
        'MUT-1641 (M5): every change in its life, oldest first, each with its time and who did it: ISSUED, SENT (channel EMAIL or SMS, `to`), SEND_FAILED, BOUNCED, SHARED, DOWNLOADED (copyIndex 0 is the original), PAYMENT, PAYMENT_REVERSED (a reversed payment, e.g. a bounced cheque), WRITTEN_OFF and WRITE_OFF_UNDONE (written off as not to be paid, and its undo, on its own Owed), CREDITED (a credit note), CANCELLED (a payment request). Paid and Partly paid are not entries: the state after each payment follows from them. Read from the rows the state stands on, never a log of its own. Each entry carries `actor` (id and display name), `isSelf` (the caller did it) and, on sends, shares and downloads, `copyMark` (ORIGINAL or COPY). Accountants (read grant) get it with every `to` null and the names. Since 1.362.0-mut1641; names, isSelf, copyMark and write-offs since 1.423.0-mut1598.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('The log', IssuedDocumentEventsSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const { documentId } = c.req.valid('param');
      const logged = await store.issuing.documentEvents(organization.id, documentId);
      if (!logged) throw new ApiError('NOT_FOUND', 'No such document');
      const document = (await store.issuing.getById(organization.id, documentId))!;
      // MUT-2010 (ADR-655): a quote's acceptance is one entry of its log (its own row), while QUOTE_ACCEPT is on.
      const acceptance = document.docType === 'QUOTE' && (await featureOn(c, store, 'quote_accept')) ? ((await store.quoteLinks.acceptancesOf(organization.id, [documentId])).get(documentId) ?? null) : null;
      const events = acceptance ? withAcceptedEvent(logged, acceptance) : logged;
      const hideRecipients = sessionAuth(c).access === 'accountant';
      const viewer = { userId: sessionAuth(c).user.id, names: await actorNamesOf(store, events.map((e) => e.actorUserId)) };
      const keeper = await store.issuing.originalCopyIndex(organization.id, documentId);
      return c.json({ items: events.map((e) => serializeDocumentEvent(e, document.currency, hideRecipients, viewer, keeper)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/cancel',
      tags: ['Issuing'],
      summary: 'Cancel a payment request (MUT-662), a quote (MUT-1975) or a delivery note (MUT-2143)',
      description:
        'D18: a payment request is cancelled by a record of its own (CX series); the document and its Owed never change, and the Owed goes back to documents due. Refused with 409 PAYMENT_REQUEST_HAS_DOCUMENTS while an invoice-receipt or receipt refers to it (cancel that with a credit note first), 409 ALREADY_CANCELLED, 422 NOT_A_PAYMENT_REQUEST (`details.reasons` also names NOT_CANCELLABLE, since 1.450.0-mut1975). MUT-1975 (ADR-627, N5): a quote is cancelled the same way, open or partly converted: what is left no longer converts and its issued shares stay; 409 QUOTE_CONVERTED when nothing is left. MUT-2143 (ADR-639): a delivery note is cancelled the same way (its number stays used; `deliveryNote.status` CANCELLED). Owner or bookkeeper. The same Idempotency-Key returns the same cancellation.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), idempotent(store, 'issued_document.cancel')] as const,
      request: { headers: IdempotencyHeaderSchema, params: IssuedDocumentIdParamSchema, body: jsonBody(CancelPaymentRequestSchema) },
      responses: { 200: json('Cancelled', IssuedDocumentSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { user } = sessionAuth(c);
      const { documentId } = c.req.valid('param');
      const reason = c.req.valid('json').reason?.trim() || null;
      const result = await store.issuing.cancelPaymentRequest(organization.id, documentId, { reason, requestKey: c.req.valid('header')['idempotency-key'], userId: user.id }, c.get('now')());
      switch (result.kind) {
        case 'not_found':
          throw new ApiError('NOT_FOUND', 'No such document');
        case 'not_a_payment_request':
          // MUT-1975: NOT_CANCELLABLE names the rule now that a quote is cancelled this way too; `reason` stays for older clients.
          throw new ApiError('VALIDATION_FAILED', 'Only a payment request or a quote is cancelled this way; a tax invoice is corrected by a credit note', { reason: 'NOT_A_PAYMENT_REQUEST', reasons: ['NOT_CANCELLABLE', 'NOT_A_PAYMENT_REQUEST'] });
        case 'already_cancelled':
          throw new ApiError('CONFLICT', 'This document is already cancelled', { reason: 'ALREADY_CANCELLED' });
        case 'quote_replaced':
          throw quoteReplaced();
        case 'quote_converted':
          throw new ApiError('CONFLICT', 'This quote is fully converted: nothing is left to cancel', { reason: 'QUOTE_CONVERTED' });
        case 'has_documents':
          throw new ApiError('CONFLICT', 'Cancel the invoice-receipt with a credit note first', { reason: 'PAYMENT_REQUEST_HAS_DOCUMENTS' });
        case 'cancelled': {
          if (result.created) await audit(c, 'issued_document.cancelled', 'issued_document', documentId, { number: result.cancellation.number, ...versionStamp(await issuerPackOf(store, organization.id)) });
          const document = (await store.issuing.getById(organization.id, documentId))!;
          return c.json((await withState(c, organization, [document]))[0]!, 200);
        }
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/issued-documents/{documentId}/not-for-invoice',
      tags: ['Issuing'],
      summary: 'Mark a delivery note not for invoice, or bring it back (MUT-2568)',
      description:
        'MUT-2568 (ADR-770, since 1.600.0-mut2568): a delivery note that was invoiced another way leaves To issue (`value` true) and can be brought back (false). The note itself never changes and no money figure moves; the mark is kept beside it, and making its invoice clears it. Owner or bookkeeper. Setting the value it already has answers 200 unchanged. 409 DELIVERY_NOTE_CANCELLED or DELIVERY_NOTE_INVOICED; 404 for a document that is not a delivery note of this profile.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, body: jsonBody(SetNotForInvoiceRequestSchema) },
      responses: { 200: json('The note', IssuedDocumentSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { user } = sessionAuth(c);
      const { documentId } = c.req.valid('param');
      const { value } = c.req.valid('json');
      const result = await store.issuing.setNoteNotForInvoice(organization.id, documentId, value, user.id, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such delivery note');
      if (result.kind === 'cancelled') throw new ApiError('CONFLICT', 'This delivery note is cancelled', { reason: 'DELIVERY_NOTE_CANCELLED' });
      if (result.kind === 'invoiced') throw new ApiError('CONFLICT', 'This delivery note already has its invoice', { reason: 'DELIVERY_NOTE_INVOICED' });
      if (result.changed) await audit(c, value ? 'issued_document.marked_not_for_invoice' : 'issued_document.unmarked_not_for_invoice', 'issued_document', documentId);
      const document = (await store.issuing.getById(organization.id, documentId))!;
      return c.json((await withState(c, organization, [document]))[0]!, 200);
    },
  );

  /**
   * MUT-1739: Malafat names a client and a matter by its own ids. Each is looked up through the externalReference this
   * profile linked (provider MALAFAT) and becomes the customerId / projectId filter; a match with a filter the caller also
   * sent must agree with it. An id this profile never linked, or two that disagree, can match nothing: the filter becomes an
   * id no row has, so the page is empty (never 404, and never another profile's rows).
   */
  const NO_MATCH = '00000000-0000-0000-0000-000000000000';
  async function withResolvedExternals<Q extends z.infer<typeof IssuedDocumentCountsQuerySchema>>(organizationId: string, q: Q): Promise<Q> {
    if (!q.externalCustomerId && !q.externalProjectId) return q;
    const resolve = async (entityType: 'CUSTOMER' | 'PROJECT', externalId: string | undefined, given: string | undefined): Promise<string | undefined> => {
      if (!externalId) return given;
      const ref = await store.externalReferences.findByExternalId(organizationId, 'MALAFAT', entityType, externalId);
      return !ref || (given && given !== ref.entityId) ? NO_MATCH : ref.entityId;
    };
    return { ...q, customerId: await resolve('CUSTOMER', q.externalCustomerId, q.customerId), projectId: await resolve('PROJECT', q.externalProjectId, q.projectId) };
  }

  /** The list's filters other than status (MUT-664). */
  function listFilterOf(q: z.infer<typeof IssuedDocumentCountsQuerySchema>): IssuedDocumentFilter {
    return { ...(q.q ? { q: q.q } : {}), ...(q.docType ? { docType: q.docType } : {}), ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}), ...(q.currency ? { currency: q.currency } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(q.amountMin !== undefined || q.amountMax !== undefined ? { amountRange: amountRangeOf(q) } : {}), ...(q.billing === 'true' ? { billing: true } : {}) };
  }

  const withState = (c: Context<AppEnv>, organization: Organization, docs: readonly IssuedDocumentRecord[], customerId?: string, flow = false) =>
    documentsWithState(store, c, organization, docs, customerId, flow);

  function registerPdfRoutes(renderIssuedDocumentPdf: IssuedPdfRenderer) {
    // ---- MUT-640: the PDF. Copies are produced only through POST …/pdf, so the original is always printed (review fix 7).

    const pdfResponse = { description: 'The PDF', content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } } };
    const pdfOrLinkResponse = { description: 'The PDF; on a Malafat (delegated) call a signed link to it instead, valid 10 minutes', content: { ...pdfResponse.content, 'application/json': { schema: IssuedDocumentViewLinkSchema } } };
    const signingResponse = {
      503: {
        description:
          'MUT-641: nothing was sent. SIGNING_UNAVAILABLE: signing failed for now (KMS or the time-stamp authority); try again shortly (a produced original stays owed). SIGNING_NOT_CONFIGURED: this server has no signer, or its certificate needs fixing (details.reason: CERTIFICATE_NOT_VALID, KEY_MISMATCH, CHAIN_INVALID, KEY_ALGORITHM, SIGNATURE_TOO_LARGE, CERTIFICATE_REVOKED).',
        content: { 'application/json': { schema: ErrorEnvelopeSchema } },
      },
    } as const;

    function pdf(c: Context<AppEnv>, bytes: Uint8Array, filename: string) {
      return c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${filename}"`, 'cache-control': 'no-store' });
    }

    /** MUT-641: refused before anything is recorded when this server can't sign at all. */
    function signer(): NonNullable<IssuedPdf['sign']> {
      if (!issuedPdf?.sign) throw new ApiError('SIGNING_NOT_CONFIGURED', 'Signed documents are not available on this server yet');
      return issuedPdf.sign;
    }

    /**
     * MUT-641 (AC5): a signed file or an error, never the unsigned one. A setup problem (an expired certificate, a key
     * that isn't the certificate's) is SIGNING_NOT_CONFIGURED with its reason, since trying again won't help; anything
     * else (KMS or the time-stamp authority down, after one retry inside the signer) is SIGNING_UNAVAILABLE.
     */
    async function signed(c: Context<AppEnv>, doc: IssuedDocumentRecord, bytes: Uint8Array, retry: string, original = false): Promise<Uint8Array> {
      const sign = signer();
      try {
        return await sign(doc, bytes, c.get('now')(), { original });
      } catch (error) {
        issuedPdf?.signingFailed?.({ organizationId: doc.organizationId, documentId: doc.id, error });
        // Duck-typed: the signer's error class is Node-only and this file also runs in the browser (it has no PDFs there).
        const setup = error instanceof Error && error.name === 'SigningSetupError' ? (error as Error & { reason?: string }).reason : undefined;
        if (setup) throw new ApiError('SIGNING_NOT_CONFIGURED', 'Signed documents are not available on this server until its signing certificate is fixed; nothing was sent', { reason: setup });
        throw new ApiError('SIGNING_UNAVAILABLE', `The document could not be signed, so nothing was sent. ${retry}`, undefined, { cause: signingFailureCause(error) });
      }
    }

    /**
     * MUT-641 (review): a view copy is the same file until it is signed again, so a reload or a second device within a
     * few minutes gets the one already signed instead of another KMS signature and time-stamp. Per instance, small.
     */
    const VIEW_COPY_TTL_MS = 10 * 60 * 1000;
    const VIEW_COPY_MAX = 32;
    const viewCopies = new Map<string, { bytes: Uint8Array; until: number }>();
    async function signedViewCopy(c: Context<AppEnv>, doc: IssuedDocumentRecord, render: () => Promise<Uint8Array>, mark: CopyMark = 'COPY'): Promise<Uint8Array> {
      // MUT-2800: one cached file per mark, so a certified copy's link never serves the plain one.
      const id = `${doc.id}:${mark}`;
      const now = c.get('now')().getTime();
      const cached = viewCopies.get(id);
      if (cached && cached.until > now) return cached.bytes;
      const bytes = await signed(c, doc, await render(), 'Try again shortly.');
      viewCopies.delete(id);
      viewCopies.set(id, { bytes, until: now + VIEW_COPY_TTL_MS });
      if (viewCopies.size > VIEW_COPY_MAX) viewCopies.delete(viewCopies.keys().next().value!);
      return bytes;
    }

    /** A copy to look at: marked "copy", and nothing is recorded. */
    async function viewCopy(c: Context<AppEnv>, doc: IssuedDocumentRecord) {
      const bytes = await signedViewCopy(c, doc, async () => renderPdf(renderIssuedDocumentPdf, doc, { mark: 'COPY', originalNumber: await originalNumberOf(store, doc.organizationId, doc), ...(await copyFactsOf(store, doc.organizationId, doc, c.get('now')())) }));
      return pdf(c, bytes, `${doc.docType.toLowerCase()}-${doc.number}.pdf`);
    }

    /**
     * MUT-641: the original goes out on exactly one produced copy, signed once and kept with that copy's index; a
     * retry of that copy gets the same bytes. Until an original has been signed and kept (a signing outage), the next
     * produced copy (any key, any person) is the original. Every other copy, including a racing twin that lost the
     * keep, is a copy ("העתק"), or a certified one if it was asked for (MUT-2800), signed afresh. A copy marked
     * ORIGINAL holds the kept original that had never arrived: the same file again, never a second one.
     */
    async function producedPdf(c: Context<AppEnv>, doc: IssuedDocumentRecord, copyIndex: number): Promise<Uint8Array> {
      const render = (mark: CopyMark) => renderIssuedCopy(store, issuedPdf, renderIssuedDocumentPdf, doc, mark, c.get('now')());
      const marked = await store.issuing.copyMarkOf(doc.organizationId, doc.id, copyIndex);
      const asCopy = async () => signed(c, doc, await render(marked === 'CERTIFIED_COPY' ? 'CERTIFIED_COPY' : 'COPY'), 'Try again shortly with the same Idempotency-Key to get the same copy.');
      const keeper = await store.issuing.originalCopyIndex(doc.organizationId, doc.id);
      if (keeper !== null) return keeper === copyIndex || marked === 'ORIGINAL' ? (await store.issuing.getOriginalPdf(doc.organizationId, doc.id))!.bytes : asCopy();
      const bytes = await signed(c, doc, await render('ORIGINAL'), 'Try again shortly: the next produced copy is still the original.', true);
      const kept = await store.issuing.keepOriginalPdf(doc.organizationId, doc.id, { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), copyIndex }, c.get('now')());
      if (!kept) throw new ApiError('NOT_FOUND', 'No such document');
      return kept.copyIndex === copyIndex ? kept.bytes : asCopy();
    }

    // Registered before /{documentId}/pdf, so "preview" is never read as a document id.
    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issued-documents/preview/pdf',
        tags: ['Issuing'],
        summary: 'The PDF a document would be, marked as a draft',
        description: 'D7: stateless, like the preview. Watermarked "draft" in the document\'s language; shows the number the next document of its type would take.',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:read')] as const,
        request: { body: jsonBody(IssueDocumentRequestSchema) },
        responses: { 200: pdfResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'read');
        const issuer = await mustIssuer(organization.id);
        await assertIssuingCountry(c, organization, issuer.country);
        const body = splitBundle(c.req.valid('json'));
        const transfer = await resolveTransfer(store, { organization, docType: body.docType, language: body.language, transfer: body.transfer, businessDetails: c.get('businessDetails') });
        const original = await creditedInvoice(organization.id, body);
        const { documentDate, composed, vatTreatment } = await composeIssue(organization, body, issuer, todayFor(organization, c.get('now')()), original);
        const customer = body.customerId ? await store.customers.getById(organization.id, body.customerId) : null;
        const walkIn = walkInBuyerOf(body, organizationRules(issuer.country, organization), original);
        const next = (await store.issuing.counters(organization.id)).find((k) => k.docType === body.docType)?.next ?? 1;
        // MUT-1481: the draft prints the same payment lines the issue would (a captured Received is not previewed here).
        const withholding = withholdingOfIssue(c, body, composed.grossMinor, null);
        const { payment, paymentLines } = await paymentOf(c, organization, body, null, composed.grossMinor - (withholding?.withheldMinor ?? 0n), todayFor(organization, c.get('now')()));
        const draft: IssuedDocumentRecord = {
          id: '00000000-0000-0000-0000-000000000000',
          organizationId: organization.id,
          docType: body.docType,
          number: next,
          documentDate,
          issuedAt: c.get('now')(),
          currency: body.currency,
          subtotalMinor: composed.subtotalMinor,
          discountMinor: composed.discountMinor,
          netMinor: composed.netMinor,
          vatRateBasisPoints: composed.vatRateBasisPoints,
          vatMinor: composed.vatMinor,
          grossMinor: composed.grossMinor,
          pricesIncludeVat: composed.pricesIncludeVat,
          issuer: issuerSnapshot(issuer, await store.issuing.getSetup(organization.id), transfer, await pageLayoutSnapshot(store, organization.id, c.get('pageLayout')), ownTaxOf(organizationRules(issuer.country, organization), issuer, original)),
          customerId: customer?.id ?? null,
          customer: walkIn ? walkInSnapshot(walkIn) : customerSnapshot(customer),
          language: body.language,
          style: issuer.documentStyle,
          ink: issuer.ink,
          notes: body.notes ?? null,
          originalId: body.originalId ?? body.appliesToDocumentId ?? null,
          paymentDetails: payment,
          paymentLines: paymentLineRows(paymentLines ?? (payment ? lineInputsOf({ payment, composed, ...withholdingFields(withholding) }) : []), []),
          ...withholdingFields(withholding),
          allocationNumber: null,
          allocationSource: null,
          receivableId: null,
          paymentId: null,
          shareReceivableId: null,
          creditId: null,
          refundId: null,
          projectId: null,
          coreVersion: ISSUING_CORE_VERSION,
          jurisdiction: issuer.country,
          jurisdictionPackVersion: organizationRules(issuer.country, organization).version,
          createdByUserId: sessionAuth(c).user.id,
          requestKey: '',
          dueDate: body.docType === 'TAX_INVOICE' || body.docType === 'PAYMENT_REQUEST' ? (body.dueDate ?? null) : null,
          // MUT-667: the draft prints the shekel equivalent the issue would freeze.
          ...fxColumnsOf(composed, vatTreatment),
          lines: composed.lines.map((l, i) => ({ index: l.index, description: l.description.trim(), kind: l.kind, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, netMinor: l.netMinor, pricesIncludeVat: l.pricesIncludeVat, vatRateBasisPoints: l.vatRateBasisPoints, vatMinor: l.vatMinor, netBaseMinor: lineBaseOf(composed, i) })),
        };
        const refersTo = body.appliesToDocumentId ?? body.fromDeliveryNote;
        const referred = refersTo ? await store.issuing.getById(organization.id, refersTo) : null;
        const bytes = await renderPdf(renderIssuedDocumentPdf, draft, { mark: 'DRAFT', originalNumber: original?.number ?? (referred ? documentNumberLabel(referred.docType, referred.number) : null) });
        return pdf(c, bytes, 'draft.pdf');
      },
    );

    // MUT-1615: the letterhead picker's preview, the real renderer over a fixed sample. Registered with the other previews.
    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issuing/letterhead/preview/pdf',
        tags: ['Issuing'],
        summary: 'The PDF a sample document prints like with these unsaved letterhead choices',
        description: 'MUT-1615 (DOCUMENT_LOOK_V2; 404 while it is off). A fixed sample, marked as a draft: the profile\'s saved business details (or a neutral sample), the posted style, accent, language, signer name and sign-by-hand line, and its saved logo, signature and stamp unless `none`. It takes no number, counts no copy and is never signed. Since 1.374.0-mut1615. MUT-2106: in the posted `pageLayout` (unsaved; null = the style’s own; absent = the saved one); `X-Page-Count` is its page count. MUT-2809: a tax invoice or payment request sample prints the printed bank account unless `customersPayByTransfer` is false (since 1.676.0-mut2809).',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:read')] as const,
        request: { body: jsonBody(LetterheadPreviewRequestSchema) },
        responses: { 200: { ...pdfResponse, headers: z.object({ 'x-page-count': z.string().openapi({ description: 'MUT-2106: the sample’s page count' }) }) }, ...validationResponse, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        if (!c.get('documentLook')) throw new ApiError('NOT_FOUND', 'Not found');
        const organization = await issuingProfile(c, 'read');
        const body = c.req.valid('json');
        if (body.pageLayout !== undefined && !c.get('pageLayout')) throw new ApiError('VALIDATION_FAILED', 'The page layout is not available yet', { reason: 'PAGE_LAYOUT_OFF', field: 'pageLayout' });
        // MUT-2106: the unsaved layout (null: the style's own), else the saved one.
        const layout = body.pageLayout === undefined ? await pageLayoutSnapshot(store, organization.id, c.get('pageLayout')) : body.pageLayout && { ...body.pageLayout, bodyFamily: familyOf(body.pageLayout.bodyFont), headingFamily: familyOf(body.pageLayout.headingFont) };
        const setup = await store.issuing.getSetup(organization.id);
        const docType = body.sample ?? 'TAX_INVOICE';
        // MUT-2809: the account invoices print, unless the switch is off (an unanswered business with a printed account shows it).
        const transfer = await resolveTransfer(store, { organization: { ...organization, customersPayByTransfer: customersPayByTransferOf(organization) ?? true }, docType, language: body.language, transfer: undefined, businessDetails: c.get('businessDetails') });
        const sample = sampleDocument({
          docType,
          transfer,
          language: body.language,
          style: body.style,
          accent: body.accent ?? null,
          signLine: body.signLine ?? false,
          signerName: body.signerName ?? null,
          issuer: await store.issuing.getIssuer(organization.id),
          rules: await rulesOf(store, organization.id),
          logoId: body.logo === 'none' ? null : (setup?.logoId ?? null),
          signatureId: body.signature === 'none' ? null : (setup?.signatureId ?? null),
          stampId: body.stamp === 'none' ? null : (setup?.stampId ?? null),
          organizationId: organization.id,
          now: c.get('now')(),
        });
        const draft = layout ? { ...sample, issuer: { ...sample.issuer, pageLayout: layout } } : sample;
        const bytes = await renderPdf(renderIssuedDocumentPdf, draft, { mark: 'DRAFT', originalNumber: null });
        c.header('x-page-count', String((await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()));
        return pdf(c, bytes, 'preview.pdf');
      },
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: '/v1/issued-documents/{documentId}/pdf',
        tags: ['Issuing'],
        summary: 'View a document as a PDF (a copy, not counted)',
        description:
          'D-PDF2: prints "copy" and records nothing. Downloading, emailing or sharing is POST, which counts the copy (the first is the original). MUT-641: digitally signed. MUT-1739 (flag MALAFAT_FIRM_ISSUING): on a delegated call (Malafat acting as the person) the answer is JSON `{url, expiresAt}`, a signed link to the same view copy that stops working after 10 minutes and records nothing; Malafat opens it and never stores it. 503 MAILER_NOT_CONFIGURED when this server has no public origin to build the link on. Since 1.391.0-mut1739.',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:read')] as const,
        request: { params: IssuedDocumentIdParamSchema },
        responses: { 200: pdfOrLinkResponse, ...notFoundResponse, ...validationResponse, ...signingResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'read');
        const doc = await store.issuing.getById(organization.id, c.req.valid('param').documentId);
        if (!doc) throw new ApiError('NOT_FOUND', 'No such document');
        const auth = sessionAuth(c);
        if (auth.via) {
          // MUT-1739: Malafat gets a short-lived link, not the bytes; no copy is recorded and nothing is signed until it is opened.
          if (!send?.linkOrigin) throw new ApiError('MAILER_NOT_CONFIGURED', 'Document links are not configured on this server');
          const expiresAt = viewLinkExpiryOf(c.get('now')());
          const url = `${send.linkOrigin.replace(/\/+$/, '')}${documentViewLinkPath(send.pepper, { organizationId: organization.id, documentId: doc.id, expiresAt })}`;
          events.opened({ doc_type: doc.docType.toLowerCase() as Lowercase<IssuedDocType>, surface: surfaceOf(auth) });
          return c.json({ url, expiresAt: new Date(expiresAt * 1000).toISOString() }, 200);
        }
        signer();
        return viewCopy(c, doc);
      },
    );

    // MUT-1739: the link a delegated GET …/pdf made. Public; the signed path is the credential and it works 10 minutes.
    app.openapi(
      createRoute({
        method: 'get',
        path: '/v1/document-views/{organizationId}/{documentId}/{expires}/{signature}',
        tags: ['Issuing'],
        summary: 'A view copy Malafat opened: its PDF',
        description: 'MUT-1739. Public; the signed path is the credential and works 10 minutes from when it was made. Prints "copy", records nothing. An unknown, forged or expired link, or one while MALAFAT_FIRM_ISSUING is off, is 404. Since 1.391.0-mut1739.',
        security: [],
        request: { params: z.object({ organizationId: z.string().uuid(), documentId: z.string().uuid(), expires: z.coerce.number().int().min(0), signature: z.string().min(8).max(64) }) },
        responses: { 200: pdfResponse, ...notFoundResponse, ...signingResponse },
      }),
      async (c) => {
        const p = c.req.valid('param');
        const gone = () => new ApiError('NOT_FOUND', 'This link is no longer active', { reason: 'DOCUMENT_LINK_UNAVAILABLE' });
        if (!c.get('malafatFirmIssuing') || !send || checkDocumentViewLink(send.pepper, { organizationId: p.organizationId, documentId: p.documentId, expiresAt: p.expires }, p.signature, c.get('now')()) !== 'ok') throw gone();
        const doc = await store.issuing.getById(p.organizationId, p.documentId);
        if (!doc) throw gone();
        signer();
        return viewCopy(c, doc);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issued-documents/{documentId}/pdf',
        tags: ['Issuing'],
        summary: 'Produce a copy of a document as a PDF (download, email, share, send)',
        description:
          'Records the copy and prints its mark: the first copy ever produced is the original ("מקור"), every later one a copy ("העתק"). A retry with the same Idempotency-Key gets the same copy. MUT-641: digitally signed; the signed original is kept and every later request for it gets the same bytes. Until the original has been signed and kept (a signing outage), every produced copy is the original. MUT-1184: channel SEND needs a `recipient` and a GIVEN digital-document consent for it (or an inline `consent`), else 409 DIGITAL_CONSENT_REQUIRED and no copy is recorded. MUT-2875: on a read-only business DOWNLOAD, PRINT and SHARE work as on an open one; EMAIL and SEND are 402 SUBSCRIPTION_LAPSED (since 1.705.0-mut2875).',
        security: PERSON_OR_MALAFAT,
        // Not the idempotency middleware (it replays JSON): the copy keeps its request key, so a retry gets the same copy and mark.
        middleware: [requireScope('issuing:write')] as const,
        request: { headers: IdempotencyHeaderSchema, params: IssuedDocumentIdParamSchema, body: jsonBody(IssuedCopyRequestSchema) },
        responses: { 200: pdfResponse, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...signingResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'issue');
        const { user } = sessionAuth(c);
        const { documentId } = c.req.valid('param');
        const doc = await store.issuing.getById(organization.id, documentId);
        if (!doc) throw new ApiError('NOT_FOUND', 'No such document');
        // A server that can't sign records no copy.
        signer();
        const body = c.req.valid('json');
        // MUT-2875 (Basel, 2027-01-02): a read-only business downloads, prints and shares as the zip does: the original
        // while it is owed, then copies, each recorded. A copy recorded as mailed or sent isn't a download: refused.
        const refusal = c.get('lapseRefusal');
        if (refusal && (body.channel === 'SEND' || body.channel === 'EMAIL')) throw refusal;
        const key = c.req.valid('header')['idempotency-key'];
        const now = c.get('now')();
        // MUT-2800: a certified copy only where the country offers one. A document whose original never went out gives
        // the original whatever was asked.
        const asked = body.channel === 'SEND' ? null : (body.mark ?? null);
        if (asked === 'CERTIFIED_COPY' && !afterIssueOf(doc.jurisdiction)?.certifiedCopy.mayProduce(doc.docType)) throw validationError('CERTIFIED_COPY_UNAVAILABLE', 'A certified copy is not available for this document', { field: 'mark' });
        let copy: { copyIndex: number } | null;
        if (body.channel === 'SEND') {
          // MUT-1184 (§18ב): a copy handed to a recipient needs that contact's consent (or one sent with it), in one write.
          const contact = await contactOf(store, organization.id, body.recipient);
          const consent = body.consent ? consentInputOf(body.consent, contact, { state: 'GIVEN', customerId: doc.customerId ?? null, userId: user.id, requestKey: sendConsentKey(key) }, now) : null;
          const sent = await recordSendCopy(store, organization.id, documentId, { producedByUserId: user.id, requestKey: key, contactKind: contact.kind, recipient: contact.contact, consent }, now);
          if (sent?.kind === 'consent_required') throw new ApiError('DIGITAL_CONSENT_REQUIRED', 'This contact has not agreed to receive documents digitally', { contactKind: contact.kind });
          copy = sent;
          if (sent) await audit(c, 'issued_document.sent', 'issued_document', documentId, { contactKind: contact.kind, copyIndex: sent.copyIndex });
        } else {
          copy = await store.issuing.recordCopy(organization.id, documentId, { producedByUserId: user.id, channel: body.channel, requestKey: key, mark: asked }, now);
        }
        if (!copy) throw new ApiError('NOT_FOUND', 'No such document');
        const bytes = await producedPdf(c, doc, copy.copyIndex);
        const marked = await store.issuing.copyMarkOf(organization.id, documentId, copy.copyIndex);
        c.header('x-document-mark', copyKindOf({ copyIndex: copy.copyIndex, mark: marked }, await store.issuing.originalCopyIndex(organization.id, documentId)));
        return pdf(c, bytes, `${doc.docType.toLowerCase()}-${doc.number}.pdf`);
      },
    );

    /** MUT-1641 (M4): what the one send action needs from this request. */
    const sendContext = (c: Context<AppEnv>, organization: Organization, sendDeps: DocumentSendDeps): SendActionContext => ({
      store,
      send: sendDeps,
      producePdf: (doc, copyIndex) => producedPdf(c, doc, copyIndex),
      audit: async (action, documentId, metadata) => {
        await audit(c, action, 'issued_document', documentId, metadata);
      },
      usageStamp: async () => (metering ? requestUsage(store, c, organization)() : null),
    });

    // MUT-1435: send an issued document to a customer by email, as a link to its PDF (no attachment).
    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issued-documents/{documentId}/send',
        tags: ['Issuing'],
        summary: 'Send an issued document to a customer by email',
        description:
          'MUT-1435 (flag DOCUMENT_SEND). Records a SEND copy (the first copy ever produced is the original) covered by the address\'s digital-document consent (MUT-1184): none on record and none inline is 409 DIGITAL_CONSENT_REQUIRED, and nothing is recorded or sent. The mail is in the document\'s language, replies go to the issuer\'s address, the subject names the document and the business and never an amount, and it carries a signed link to the PDF that works for 30 days. A mail the provider did not take leaves the copy recorded as FAILED and answers 502 SEND_FAILED; the same Idempotency-Key sends again, and sends once when it already went out. `saveToCustomer` stores the address on the customer only when it has none. 60 sends an hour per profile, and a daily cap per person and per account (RATE_LIMITED, Retry-After; inline consent counts double toward the person\'s cap, MUT-2242). Owners and bookkeepers who may issue; accountants get 403. Metered as DOCUMENT_SENT_EMAIL (no cap). Additive since 1.347.0-mut1435.',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:write')] as const,
        request: { headers: IdempotencyHeaderSchema, params: IssuedDocumentIdParamSchema, body: jsonBody(SendIssuedDocumentRequestSchema) },
        responses: {
          200: json('Sent', SentIssuedDocumentSchema),
          ...notFoundResponse,
          409: { description: 'DIGITAL_CONSENT_REQUIRED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
          ...validationResponse,
          502: { description: 'SEND_FAILED: the mail provider did not take it; the copy is recorded as FAILED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
          503: { description: 'MAILER_NOT_CONFIGURED, or the signing outage as on the copy route', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
          ...errorResponses,
        },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'issue');
        if (!send?.enabled) throw new ApiError('NOT_FOUND', 'Not found');
        const { user } = sessionAuth(c);
        const { documentId } = c.req.valid('param');
        const body = c.req.valid('json');
        const key = c.req.valid('header')['idempotency-key'];
        const now = c.get('now')();
        const doc = await store.issuing.getById(organization.id, documentId);
        if (!doc) throw new ApiError('NOT_FOUND', 'No such document');
        if (!send.linkOrigin) throw new ApiError('MAILER_NOT_CONFIGURED', 'Sending documents is not configured on this server');
        // A server that can't sign records no copy (as the copy route).
        signer();
        try {
          return c.json(await sendIssuedDocument(sendContext(c, organization, send), { organization, userId: user.id, doc, body, idempotencyKey: key, now }), 200);
        } catch (err) {
          if (err instanceof ApiError && err.code === 'RATE_LIMITED') c.header('Retry-After', String((err.details as { retryAfterSeconds: number }).retryAfterSeconds));
          throw err;
        }
      },
    );

    // MUT-1636: send many documents, each through the one send action. A dry run writes nothing and needs no key.
    const sendBatchKey = idempotent(store, 'issued_document.send_batch');
    const unlessDryRun: MiddlewareHandler<AppEnv> = async (c, next) => {
      const raw = (await c.req.raw.clone().json().catch(() => null)) as { dryRun?: unknown } | null;
      return raw?.dryRun === true ? next() : sendBatchKey(c, next);
    };
    app.openapi(
      createRoute({
        method: 'post',
        path: '/v1/issued-documents/send-batch',
        tags: ['Issuing'],
        summary: 'Send up to 50 issued documents by email, one email each',
        description:
          'MUT-1636 (flag DOCUMENT_SEND). `ids` (1 to 50) or `filter` (the list\'s: state, notSent, q, from, to; more than 50 matches is 422 TOO_MANY {count, max}). Each document goes through the one send action to the customer\'s email on record, never an address from the request, and bulk never records consent. Skipped, never an error: NO_EMAIL, NO_CONSENT, CANCELLED, NOT_FOUND, RATE_LIMITED (the 60 an hour ran out: it sends what fits; `retryAt`) and FAILED. Documents sent before are sent again. `dryRun: true` sends and writes nothing, needs no Idempotency-Key and answers `{toSend, skipped, alreadySent, capped, rateLimited}`. Otherwise the Idempotency-Key is required, and a replay sends nothing new (each document\'s own key derives from it). Owners and bookkeepers who may issue; accountants get 403. Since 1.365.0-mut1636.',
        security: PERSON_OR_MALAFAT,
        middleware: [requireScope('issuing:write'), unlessDryRun] as const,
        request: { headers: IdempotencyHeaderSchema.partial(), body: jsonBody(SendBatchRequestSchema) },
        responses: {
          200: json('The result, or the dry run\'s plan', z.union([SendBatchResultSchema, SendBatchDryRunSchema])),
          ...notFoundResponse,
          ...validationResponse,
          503: { description: 'MAILER_NOT_CONFIGURED, or the signing outage as on the copy route', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
          ...errorResponses,
        },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'issue');
        if (!send?.enabled) throw new ApiError('NOT_FOUND', 'Not found');
        const { user } = sessionAuth(c);
        const body = c.req.valid('json');
        const now = c.get('now')();
        const today = todayFor(organization, now);
        let ids: string[];
        let capped = false;
        if (body.ids) {
          ids = [...new Set(body.ids)];
        } else {
          const resolved = await resolveIssuedFilter(store, organization, body.filter!, today, SEND_BATCH_MAX);
          capped = resolved.capped;
          if (capped && body.dryRun !== true) throw new ApiError('TOO_MANY', 'Too many documents for one send', { count: resolved.count, max: SEND_BATCH_MAX });
          ids = resolved.documents.map((d) => d.id);
        }
        const requested = await Promise.all(ids.map(async (id) => ({ id, doc: await store.issuing.getById(organization.id, id) })));
        const plan = await classifyBatch(store, organization, requested, today);
        if (body.dryRun === true) {
          const room = await send.limiter.peek?.(`document-send:${organization.id}`, now);
          const rateLimited = room && room.remaining < plan.sendable.length ? { now: room.remaining, retryAt: new Date(now.getTime() + room.retryAfterSeconds * 1000).toISOString() } : null;
          return c.json({ toSend: plan.sendable.length, skipped: plan.skipped, alreadySent: plan.alreadySent, capped, rateLimited }, 200);
        }
        if (!send.linkOrigin) throw new ApiError('MAILER_NOT_CONFIGURED', 'Sending documents is not configured on this server');
        if (plan.sendable.length > 0) signer();
        const key = c.req.valid('header')['idempotency-key']!;
        const keyOf = (id: string) => `batch:${createHash('sha256').update(key).digest('hex').slice(0, 24)}:${id}`;
        const ctx = sendContext(c, organization, send);
        const sent: Array<{ id: string; copyIndex: number; channel: 'EMAIL'; to: string }> = [];
        const skipped: BatchSkip[] = [...plan.skipped];
        let retryAt: string | null = null;
        await inPool(plan.sendable, SEND_BATCH_CONCURRENCY, async ({ doc, to }) => {
          if (retryAt) {
            skipped.push({ id: doc.id, reason: 'RATE_LIMITED' });
            return;
          }
          try {
            const result = await sendIssuedDocument(ctx, { organization, userId: user.id, doc, body: { channel: 'EMAIL', to }, idempotencyKey: keyOf(doc.id), now });
            sent.push({ id: doc.id, copyIndex: result.copyIndex, channel: 'EMAIL', to: result.to });
          } catch (err) {
            const code = err instanceof ApiError ? err.code : null;
            if (code === 'RATE_LIMITED') {
              retryAt = (err as ApiError & { details: { retryAt: string } }).details.retryAt;
              skipped.push({ id: doc.id, reason: 'RATE_LIMITED' });
            } else if (code === 'DIGITAL_CONSENT_REQUIRED') skipped.push({ id: doc.id, reason: 'NO_CONSENT' });
            else if (code === 'NOT_FOUND') skipped.push({ id: doc.id, reason: 'NOT_FOUND' });
            else skipped.push({ id: doc.id, reason: 'FAILED' });
          }
        });
        sent.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        skipped.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        if (sent.length > 0) await audit(c, 'issued_document.batch_sent', 'issued_document', sent[0]!.id, { count: sent.length, skipped: skipped.length });
        return c.json({ sent, skipped, retryAt }, 200);
      },
    );

    // MUT-1435: the link in the mail. Public: the signature is the credential. It serves the copy that was sent (the original
    // for the first, a signed copy otherwise), and answers one calm 404 for anything it does not know.
    app.openapi(
      createRoute({
        method: 'get',
        path: '/v1/document-links/{organizationId}/{documentId}/{copyIndex}/{expires}/{signature}',
        tags: ['Issuing'],
        summary: 'A document a business sent: its PDF',
        description: 'MUT-1435. Public; the signed path is the credential and works until its expiry (30 days from the send). An unknown, forged or expired link is 404. Additive since 1.347.0-mut1435.',
        security: [],
        request: { params: z.object({ organizationId: z.string().uuid(), documentId: z.string().uuid(), copyIndex: z.coerce.number().int().min(0), expires: z.coerce.number().int().min(0), signature: z.string().min(8).max(64) }) },
        responses: { 200: pdfResponse, ...notFoundResponse, ...signingResponse },
      }),
      async (c) => {
        const p = c.req.valid('param');
        const gone = () => new ApiError('NOT_FOUND', 'This link is no longer active', { reason: 'DOCUMENT_LINK_UNAVAILABLE' });
        const now = c.get('now')();
        if (!send || checkDocumentLink(send.pepper, { organizationId: p.organizationId, documentId: p.documentId, copyIndex: p.copyIndex, expiresAt: p.expires }, p.signature, now) !== 'ok') throw gone();
        const doc = await store.issuing.getById(p.organizationId, p.documentId);
        const delivery = await store.issuing.deliveryOf(p.organizationId, p.documentId, p.copyIndex);
        if (!doc || !delivery) throw gone();
        const keeper = await store.issuing.originalCopyIndex(doc.organizationId, doc.id);
        const marked = await store.issuing.copyMarkOf(doc.organizationId, doc.id, p.copyIndex);
        const mark = marked === 'CERTIFIED_COPY' ? 'CERTIFIED_COPY' : 'COPY';
        const bytes = keeper !== null && (keeper === p.copyIndex || marked === 'ORIGINAL') ? (await store.issuing.getOriginalPdf(doc.organizationId, doc.id))!.bytes : await signedViewCopy(c, doc, () => renderIssuedCopy(store, issuedPdf, renderIssuedDocumentPdf, doc, mark, c.get('now')()), mark);
        return pdf(c, bytes, `${doc.docType.toLowerCase()}-${doc.number}.pdf`);
      },
    );

    // MUT-1436: the short link in a document text. Public; its own signature is the credential. It only points at the signed
    // document link (our own path, never a third-party shortener), and answers the same calm 404 for anything it does not know.
    app.openapi(
      createRoute({
        method: 'get',
        path: '/d/{token}',
        tags: ['Issuing'],
        summary: 'A short link in a document text: redirects to the document link',
        description: 'MUT-1436. Public. 302 to the signed `/v1/document-links/...` path while the link is live; an unknown, forged or expired token is 404. Additive since 1.357.0-mut1436.',
        security: [],
        request: { params: z.object({ token: z.string().min(20).max(120) }) },
        responses: { 302: { description: 'To the document link' }, ...notFoundResponse },
      }),
      async (c) => {
        const gone = () => new ApiError('NOT_FOUND', 'This link is no longer active', { reason: 'DOCUMENT_LINK_UNAVAILABLE' });
        if (!send) throw gone();
        const parts = readShortLinkToken(send.pepper, c.req.valid('param').token);
        if (!parts || parts.expiresAt * 1000 < c.get('now')().getTime()) throw gone();
        return c.redirect(documentLinkPath(send.pepper, parts), 302);
      },
    );
  }

  if (issuedPdf) registerPdfRoutes(issuedPdf.render);
  registerExternalInvoiceRoutes(app, { store, storage: external.storage, ocr: external.ocr, urlTtlSeconds: external.urlTtlSeconds, scanning: external.scanning !== false, invoiceInbox: external.issuedElsewhereLinks ?? false, issuingProfile: ownerWritable, audit });

  // MUT-574 (ADR-553): check a received allocation number over the profile's own connection (expense scopes, any writer).
  registerAllocationCheckRoutes(app, { store, taxAuthority: tax.deps, planOf: taxPlanOf });

  registerTaxAuthorityRoutes(app, { store, taxAuthority: tax.deps, issuingProfile: ownerWritable, setupProfile: (c) => issuingProfile(c, 'setup'), audit, portalOrigin: tax.portalOrigin, servesPortal: tax.servesPortal ?? false, planOf: taxPlanOf, canUpgrade: tax.canUpgrade ?? false, vatNumberOf: async (id) => {
    const issuer = await store.issuing.getIssuer(id);
    // TD-350: the Tax Authority takes a number; a non-numeric tax ID (a second pack, MUT-743) must not reach this.
    return issuer ? Number(issuer.vatId) : null;
  },
  // MUT-1321: the same range rules and the same build as the download, for the send to the Tax Authority.
  assertUniformRange: (organization, now, from, to) => assertUniformRange(organization, now, from, to),
  uniformFilesOf: async (organization, range, now) => {
    const issuer = await mustIssuer(organization.id);
    const caseNumber = Number(issuer.vatId);
    if (!Number.isInteger(caseNumber)) throw new ApiError('VALIDATION_FAILED', 'Add the business details printed on documents first', { reason: 'ISSUER_DETAILS_REQUIRED' });
    const file = await uniformFileOf(store, uniformFileHouse, { organizationId: organization.id, issuer, range, now, lang: 'he', books: true, ledger: storedBooks });
    // The upload takes the file whole: BKMVDATA is held once, as bytes, never with the documents beside it.
    return { caseNumber, ini: file.ini, bkm: await collectBytes(file.bkmv()) };
  } });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/uniform-file',
      tags: ['Issuing'],
      summary: 'Download the uniform file (מבנה אחיד 1.31) for a date range',
      description:
        'MUT-569 (ADR-272): every document dated `from`…`to` (inclusive; `to` no later than today) as the Tax Authority’s uniform file: a zip with `OPENFRMT/<vat>.<YY>/<MMDDhhmm>/INI.TXT` and `BKMVDATA.zip`, and `report.html` (the printable summary, in `lang`). Documents (C100, D110, D120) and, MUT-1156, the double-entry journal on a cash basis (B100, B110 balances; the report carries the trial balance). `X-Uniform-File-Documents` and `X-Uniform-File-Records` carry the counts.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: UniformFileQuerySchema },
      responses: {
        200: { description: 'The zip', content: { [UNIFORM_FILE_MIME]: { schema: z.string().openapi({ format: 'binary' }) } } },
        ...notFoundResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const { from, to, lang } = c.req.valid('query');
      const now = c.get('now')();
      assertUniformRange(organization, now, from, to);
      const issuer = await mustIssuer(organization.id);
      const file = await uniformFileOf(store, uniformFileHouse, { organizationId: organization.id, issuer, range: { from, to }, now, lang, books: true, ledger: storedBooks });
      // A member's export is recorded; an accountant reads under a read-only store, like every issuing read (no audit).
      if (sessionAuth(c).access === 'member') await audit(c, 'issuing.uniform_file_exported', 'issuer_details', organization.id, { from, to, documents: file.documents, records: file.totalRecords });
      // MUT-875: streamed; the counts in the headers come from the first pass over the documents.
      const body = pullStream(file.zip(), { onError: (error) => fx?.logger?.warn({ err: error, organizationId: organization.id }, 'uniform file download failed mid-stream') });
      return c.body(body, 200, {
        'content-type': organizationRules(issuer.country, organization).statutoryFile!.mime,
        'content-disposition': `attachment; filename="OPENFRMT-${issuer.vatId}-${from}_${to}.zip"`,
        'cache-control': 'no-store',
        'x-uniform-file-documents': String(file.documents),
        'x-uniform-file-records': String(file.totalRecords),
      });
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/gaps',
      tags: ['Issuing'],
      summary: 'Missing document numbers, per type',
      description: 'AC5: every number from a type’s first to its last taken that has no document. Empty in normal use.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('Gaps per type', IssuingGapsSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      return c.json({ types: await store.issuing.gaps(organization.id) }, 200);
    },
  );

  // MUT-660: documents due, Issue all and not for invoice, behind the same gate and through the same single issue.
  registerDocumentsDueRoutes(app, { store, issuingProfile, issueOne, audit });
  // MUT-2829 (ADR-828): what to ask before a receipt is issued, and a payment put on its invoice.
  registerRecordedMoneyRoutes(app, store, issuingProfile, audit);
  // MUT-2008 (ADR-657): repeat schedules, under the same gate.
  registerRepeatRoutes(app, { store, issuingProfile, audit });
  registerDocumentConsentRoutes(app, { store, issuingProfile: (c, access) => issuingProfile(c, access) });
  // MUT-1274: the day close, set up as issuing itself asks.
  const assertSetUp = async (c: Context<AppEnv>, organization: Organization) => {
    if (managedByOf(organization, c.get('malafatFirmIssuing'))) return;
    const [issuer, setup] = await Promise.all([store.issuing.getIssuer(organization.id), store.issuing.getSetup(organization.id)]);
    const missing = setupMissing(issuer, setup, await confirmedCountryOf(store, organization.id));
    if (missing.length > 0) throw new ApiError('CONFLICT', 'Finish the invoicing setup before closing a day', { reason: 'ISSUING_SETUP_INCOMPLETE', missing });
  };
  registerDayCloseRoutes(app, { store, issuingProfile, assertSetUp, audit, device: dayCloseDevice });

  return app;
}

