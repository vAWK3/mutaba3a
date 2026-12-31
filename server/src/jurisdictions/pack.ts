import { ISSUED_DOC_TYPES, type DealerType, type IssuedDocType } from '../issuing/types.js';
import type { BusinessType } from '../tax-identity/business-type.js';
import type { IssuerDetailsRecord } from '../repositories/ports.js';
import type { AfterIssueRules } from './il/after-issue.js';
import type { aboveAllocationThreshold, allocationNumberRequired, normalizeAllocationNumber } from './il/allocation-number.js';
import type * as TaxAuthorityService from './il/tax-authority/service.js';
import type { defaultVatPeriodKind, latestEndedVatPeriod, vatFilingDueDate, vatPeriodFromKey } from './il/vat-periods.js';
import type { UniformFileHouse } from './il/uniform-file/export.js';
import type { UniformFileSource, UniformFileLedger, UniformFileStreamBooks } from './il/uniform-file/stream.js';
import type { buildPcn874, vatDetailedAvailability } from './il/pcn874/index.js';
import type { ChequeReturnReasonList } from './il/cheque-return-reasons.js';
import type { RepresentativeRateDeps } from './il/representative-rate.js';
import type { CollectionsRules } from '../collections/rules.js';


/**
 * MUT-741 (ADR-287): a jurisdiction pack: the rules the issuing core asks the issuer's country for. It holds only what a
 * pack answers today (Israel's); MUT-742 (schema), MUT-743 (the rules read) and MUT-744 (paper packs for ZATCA and
 * JoFotara) widen it when a second country needs more. Rules are data and functions here, never `if (country === …)` in the core.
 */
export interface JurisdictionPack {
  /** ISO 3166-1 alpha-2. */
  readonly country: string;
  /** The pack's own version, stamped with the core version when a document is issued. Bump when a rule here changes. */
  readonly version: string;
  /** The IANA zone "today" and a document's day are read in. */
  readonly timezone: string;
  readonly currency: {
    /** What a document is issued in and what a legal amount is expressed in (ISO 4217). */
    readonly base: string;
    readonly issuing: readonly string[];
    /** The refusal text's name for the list ("shekels (ILS)"). */
    readonly issuingLabel: string;
    /**
     * MUT-667 (ADR-544): the foreign currencies a document may also be issued in, with its shekel (base) equivalent at the
     * pack's official rate, behind the operator feature `issuing_foreign_currency`. Absent where the country has none.
     */
    readonly foreign?: {
      readonly currencies: readonly string[];
      /** The official rate's source, as stored on a document (Israel: BOI, the Bank of Israel representative rate). */
      readonly rateSource: string;
      /** The official rate for a document dated `date`: base per 1 unit of `currency`; null when there is none. */
      readonly rateOn: (deps: RepresentativeRateDeps, date: string, currency: string) => Promise<{ rate: string; publishedOn: string } | null>;
    };
  };
  readonly taxId: {
    /** The stored form of a person's or company's tax number, or null when it is not a valid one. */
    readonly normalize: (raw: string) => string | null;
    /** Names how the stored number is read (Israel: `IL_TAX_ID`, the Israeli VAT, company or ID number with its check digit); kept with it (MUT-742). */
    readonly scheme: string;
    /** The regular expression (source) a typed number must match, and its longest length: what a form masks input with (the server's check is the authority, MUT-743). */
    readonly pattern: string;
    readonly maxLength: number;
  };
  /** What each core document type is under this country's law, and what its form asks of the person (MUT-743). */
  readonly documentTypes: Readonly<Record<IssuedDocType, DocumentTypeFacts>>;
  /** The languages a document may be printed in and the one a new business starts with (MUT-743). Values come from the core's closed list. */
  readonly languages: { readonly available: readonly string[]; readonly default: string };
  readonly dealer: {
    /** The business types this country offers, in the order shown. Values come from the core's closed list; a pack may offer fewer, never a new one (MUT-743). */
    readonly types: readonly DealerRule[];
    /** A dealer with no VAT to charge (Israel: עוסק פטור). */
    readonly exemptFromVat: (dealer: DealerType) => boolean;
    /** Why this dealer may not issue this document, or null when it may. */
    readonly refusal: (dealer: DealerType, docType: IssuedDocType) => { readonly reason: string; readonly message: string } | null;
    /** MUT-1406 (ADR-474 d2): the dealer type a profile's business type issues and files VAT as (Israel: a partnership as licensed). */
    readonly vatTypeOf: (businessType: BusinessType) => DealerType;
  };
  /**
   * MUT-1853 (ADR-541): what issuing asks of the parties, read only while TAX_DETAILS_REQUIRED is on. Data, so a decision
   * changes one line here, never the core.
   */
  readonly issuing: {
    /** The document types a BUSINESS customer of this country gets only with its number (Israel: the tax documents). */
    readonly customerTaxIdRequiredFor: readonly IssuedDocType[];
    /** MUT-2767: a business may mark income Not for invoice. A country that requires a document for every sale answers false. */
    readonly notForInvoiceAllowed: boolean;
  };
  readonly taxIdentity: {
    /** MUT-2639: whether Israel's registration fields (company, VAT file, ID and withholding numbers, tax track) exist for this business. */
    readonly registrationNumbers: boolean;
    /**
     * What a business profile's tax identity must hold before it issues: the `fields` always, and the registration number
     * its business type carries (`numberByType`: `idNumber` is met by the sealed ID or the VAT file number). The income-tax
     * track is not one of them (Basel, MUT-1853 Q3).
     */
    readonly requiredForIssuing: TaxIdentityIssuingRule;
  };
  readonly vat: {
    /** MUT-2639: the country sets the standard rate (`rateOn`); false under the core rules, where the business sets its own. */
    readonly statutory: boolean;
    /** The standard rate in basis points on a document date (YYYY-MM-DD). */
    readonly rateOn: (date: string) => number;
    /** Whether a single line of a document may be marked VAT-exempt (MUT-743). */
    readonly perLineExemption: boolean;
    /**
     * MUT-1866 (ADR-544): the VAT treatments a VAT-bearing document may be issued under, in the order shown, with the key
     * of the legend it prints (null: none). STANDARD always; ZERO_RATED_EXPORT where the country zero-rates export.
     */
    readonly treatments: readonly { readonly value: 'STANDARD' | 'ZERO_RATED_EXPORT'; readonly legendKey: string | null }[];
    /** MUT-782: the periods a client files VAT for (Israel: monthly, 2-monthly, yearly) and what each business type starts with. */
    readonly periods: {
      /** False under the core rules: nobody files a VAT period, whatever was chosen before. */
      readonly filed: boolean;
      readonly defaultKind: typeof defaultVatPeriodKind;
      readonly latestEnded: typeof latestEndedVatPeriod;
      readonly fromKey: typeof vatPeriodFromKey;
      readonly dueDate: typeof vatFilingDueDate;
    };
  };
  /** MUT-911 (ADR-785): what exists only where a country's own law or software made it. All false under the core rules. */
  readonly offers: {
    /** The payroll file: this country's hiring and leaving checklist and forms (Israel: Form 101, the 102 month). */
    readonly payroll: boolean;
    /** The accountant's cards and the file for this country's bookkeeping software (Israel: חשבשבת, רווחית). */
    readonly accountingExport: boolean;
    /** MUT-2420: tax the payer holds back and certifies (Israel: withholding at source). */
    readonly withholding: boolean;
    /** MUT-2420: the country's list of banks, picked by code. */
    readonly bankList: boolean;
    /** Ledger accounts carry the line of the country's tax form (Israel: Form 6111). */
    readonly taxFormLines: boolean;
  };
  readonly retention: {
    /** Years an issued document is kept from its date. */
    readonly years: number;
  };
  /**
   * MUT-745: every dated table of rates or thresholds the pack reads by date, by the dates each step starts. The pack
   * contract flags a table with no step in force on the current date (a rate that ran out, or one not started yet).
   */
  readonly datedTables: readonly DatedTable[];
  /**
   * What a purchase invoice's number-for-the-buyer rule asks of the expense side (Israel: the allocation number, MUT-557).
   * Every pack answers; a country without the rule answers false.
   */
  readonly expense: {
    readonly allocationNumberRequired: typeof allocationNumberRequired;
    readonly aboveAllocationThreshold: typeof aboveAllocationThreshold;
    /** What a write stores; null where the country has no such number. */
    readonly normalizeAllocationNumber: (raw: string) => ReturnType<typeof normalizeAllocationNumber> | null;
  };
  /**
   * The tax authority's pre-issue clearance (Israel: the allocation number, ADR-264). Absent where the country has none.
   * Israel-shaped until MUT-742/743 generalise it (the neutral `clearance` plan feature).
   */
  readonly clearance?: { readonly kind: string } & Pick<typeof TaxAuthorityService, 'needsAllocation' | 'allocationAmountsQualify' | 'allocationInvoiceId' | 'approvalRequest' | 'allocator' | 'manualAllocator' | 'DEFAULT_MANUAL_ALLOCATION_URL' | 'statusOf'>;
  /**
   * MUT-1481 (L5, ADR-534): the most cash one document should take, per payer kind, in `currency`. A warning only, never a
   * refusal. Absent where the country has no such law (no warning).
   */
  readonly cashLimits?: CashLimits;
  /** MUT-2799, MUT-2800: what an issued document may still need or give afterwards (Israel: a late allocation number, a certified copy). Absent where the country has neither. */
  readonly afterIssue?: AfterIssueRules;
  /** MUT-2057: why a bank returns a cheque in this country (Israel: Bank of Israel appendix 305 section A). Absent where there is no list: a reason is then free text only. */
  readonly chequeReturnReasons?: ChequeReturnReasonList;
  /** The file the authority takes on request (Israel: the uniform file, מבנה אחיד 1.31). Absent where there is none. */
  readonly statutoryFile?: {
    readonly mime: string;
    readonly housePlaceholder: UniformFileHouse;
    /**
     * MUT-875 (TD-323): the file for the documents `source` pages through, ready to stream: what the response headers carry,
     * INI, and the zip and BKMVDATA as chunks (each reads the source again). A 422 `UNIFORM_FILE_AMOUNT_TOO_LARGE` here,
     * before any byte, when a document will not fit.
     */
    readonly build: (input: {
      house: UniformFileHouse;
      coreVersion: string;
      issuer: IssuerDetailsRecord;
      source: UniformFileSource;
      range: { from: string; to: string };
      now: Date;
      lang: 'ar' | 'en' | 'he';
      /** MUT-1156: the bookkeeping module's records (the journal); absent = documents only. */
      books?: UniformFileStreamBooks | null;
      /** MUT-1289: the profile's stored books, in place of `books`. */
      ledger?: UniformFileLedger | null | undefined;
    }) => Promise<StatutoryFileBuild>;
  };
  /**
   * MUT-1323: the detailed VAT report for one VAT period, for the accountant (Israel: PCN874, דוח מע"מ מפורט). Who may
   * have it (`availability`) and the file (`build`). Absent where the country has none (the download is then never offered).
   */
  readonly vatDetailedReport?: {
    readonly availability: typeof vatDetailedAvailability;
    readonly build: typeof buildPcn874;
  };
  /**
   * MUT-2322 (epic MUT-2321): chasing a late customer: default stages, spacing, quiet hours and the review record (MUT-2326).
   * Absent where the country has none: Collections is then not offered to its profiles.
   */
  readonly collections?: CollectionsRules;
}

/** MUT-875: a statutory file ready to stream (see `JurisdictionPack.statutoryFile.build`). */
export interface StatutoryFileBuild {
  /** How many documents the range holds. */
  documents: number;
  /** Every BKMVDATA record. */
  totalRecords: number;
  /** INI.TXT. */
  ini: Uint8Array;
  /** BKMVDATA.TXT in chunks (reads the documents again). */
  bkmv(): AsyncGenerator<Uint8Array, void, undefined>;
  /** The download's zip in chunks (reads the documents again). */
  zip(): AsyncGenerator<Uint8Array, void, undefined>;
}

/** MUT-1853: a tax identity field a pack may require before issuing (the names the 409's `taxIdentityFields` carries). */
export type TaxIdentityIssuingField = 'businessType' | 'legalName' | 'companyNumber' | 'idNumber';

/** MUT-1853 (ADR-541): the tax identity a business profile needs to issue, per the pack. */
export interface TaxIdentityIssuingRule {
  readonly fields: readonly Extract<TaxIdentityIssuingField, 'businessType' | 'legalName'>[];
  readonly numberByType: Readonly<Record<BusinessType, Extract<TaxIdentityIssuingField, 'companyNumber' | 'idNumber'> | null>>;
}

/** One core document type under a country's law (MUT-741), and what its form asks of the person (MUT-743). */
export interface DocumentTypeFacts {
  /** The authority's code; null for a type it never files (MUT-1975: a quote), which stays out of every statutory output. */
  readonly code: number | null;
  readonly vatBearing: boolean;
  readonly taxDocument: boolean;
  /** The form asks how the money came in. */
  readonly takesPayment: boolean;
  /** The form asks for a due date. */
  readonly hasDueDate: boolean;
  /** MUT-1975: the form asks until when the document stands (a quote's valid-until date). */
  readonly hasValidUntil: boolean;
  /** The form needs a client. */
  readonly needsCustomer: boolean;
  /** MUT-2143 (ADR-639): prices may be left out (a delivery note): the document then has no totals. */
  readonly pricesOptional: boolean;
  /** MUT-2143: each line carries a unit of measure. */
  readonly hasUnit: boolean;
  /** MUT-2143: the form asks when the goods left (HH:mm, optional). */
  readonly hasExitTime: boolean;
}

/** One business type a country offers (MUT-743): what it may issue, and what the issue drawer starts with. */
export interface DealerRule {
  readonly value: DealerType;
  /** The key the client looks its label up by (the copy stays in the clients' own translations), `<country>.<value>`. */
  readonly labelKey: string;
  /** The document types it may issue, in the order shown; `dealer.refusal` refuses every other. */
  readonly issues: readonly IssuedDocType[];
  readonly exemptFromVat: boolean;
  /** What the drawer opens on. */
  readonly defaultType: IssuedDocType;
  /** What an entry that is already recorded may become: an Owed one, a Received one. */
  readonly entryTypes: { readonly owed: readonly IssuedDocType[]; readonly received: readonly IssuedDocType[] };
  /** MUT-1975 (ADR-627): what a quote of this business type converts into, in the order offered. Empty when it issues no quote. */
  readonly quoteTargets: readonly IssuedDocType[];
  /**
   * MUT-2152 (ADR-637): the flow map, the legal next steps of each document this business type issues, in the order
   * offered. `issuing/document-flow.ts` reads it; the pack contract refuses a step to a type outside `issues`, an
   * exempt dealer's step to a tax document, and Issue from quote to anything but `quoteTargets`.
   */
  readonly nextSteps: readonly NextStepRule[];
}

/** MUT-2152: what a next step does: issue a document, record a payment and issue its money document, or issue from a quote. */
export const NEXT_STEP_ACTIONS = ['ISSUE', 'RECORD_PAYMENT', 'ISSUE_FROM_QUOTE'] as const;
export type NextStepAction = (typeof NEXT_STEP_ACTIONS)[number];

/**
 * MUT-2152 (ADR-637): one row of the flow map. `when` OPEN: the document still has something to do (a quote with a
 * remainder, a transaction invoice or tax invoice with money to collect); a document with nothing left has no step.
 * `main`: true is the main step; BY_PREFERENCE makes the row main when its type is the one the client's documents
 * preference points at (one per document); absent, an other step. A payment recorded elsewhere is not a row: its step
 * comes from `documentsDue`, so it never disagrees with To issue.
 */
export const NEXT_STEP_WHENS = ['OPEN', 'WITHOUT_TAX_DOCUMENT'] as const;
export type NextStepWhen = (typeof NEXT_STEP_WHENS)[number];

export interface NextStepRule {
  readonly from: IssuedDocType;
  /** MUT-2167 (ADR-642): WITHOUT_TAX_DOCUMENT: a receipt whose money stands on its own and no tax invoice documents yet. */
  readonly when: NextStepWhen;
  readonly action: NextStepAction;
  readonly to: IssuedDocType;
  readonly main?: true | 'BY_PREFERENCE';
}

/**
 * MUT-1975 (ADR-627): the document types the pack's authority files (those with a code), in core order. The uniform
 * file, the journal, the detailed VAT report and the period pack read only these; a quote has no code. MUT-2143: a
 * delivery note has one (200) but no money: the money readers among them skip `isNoMoneyDocType` too.
 */
export function statutoryTypes(pack: Pick<JurisdictionPack, 'documentTypes'>): IssuedDocType[] {
  return ISSUED_DOC_TYPES.filter((t) => pack.documentTypes[t].code !== null);
}

/** MUT-745: one dated table of a pack: its name (`vat.standardRate`) and the YYYY-MM-DD each step starts on, ascending. */
export interface DatedTable {
  readonly name: string;
  readonly starts: readonly string[];
}

/** What `composeDocument` needs from a pack. */
export type ComposePack = Pick<JurisdictionPack, 'currency' | 'documentTypes' | 'dealer' | 'vat'>;

/** MUT-1481 (L5): a country's cash limits, in minor units of `currency`. */
export interface CashLimits {
  readonly currency: string;
  /** The payer is a business. */
  readonly businessMinor: bigint;
  /** The payer is a private person, or a walk-in with no customer. */
  readonly privatePersonMinor: bigint;
  /** The law the figures come from. */
  readonly source: string;
  /** False until Basel or the accountant confirms the figures against the official source. */
  readonly verified: boolean;
}
