import { issuedUnderCore } from '../jurisdictions/core.js';
import { hasPack, packFor, type JurisdictionPack } from '../jurisdictions/index.js';
import { isLive } from './jurisdictions.js';
import { issuingCurrenciesOf } from './foreign-currency.js';
import type { NextStepAction, NextStepWhen } from '../jurisdictions/pack.js';
import { ISSUED_DOC_TYPES, type DealerType, type IssuedDocType } from './types.js';
import { isTypeOn, type DocumentTypeSetting } from './document-switches.js';

/**
 * MUT-743 (ADR-287): what the clients show and ask for in the invoicing setup and the issue drawer, from the issuer's
 * jurisdiction pack, so they stop hard-coding Israel. The pack may offer fewer values than the core's closed lists
 * (dealer types, document types, languages), relabel and reorder them, and change the currency, the tax-ID mask and the
 * clearance; a genuinely new value is a server and schema change plus a client release. Display data only: the server
 * keeps refusing what the pack refuses (`EXEMPT_DEALER_TAX_INVOICE`, `CURRENCY_NOT_SUPPORTED`, `VAT_ID_INVALID`).
 */
export interface IssuingRules {
  country: string;
  live: boolean;
  /** The pack's version; null when the country is not live (nothing to read). */
  rulesVersion: string | null;
  /** Null when the country is not live: the client shows "not available yet". */
  rules: {
    /** MUT-667 (ADR-544): `foreign` is what issuing also takes with its shekel equivalent, while the owner's gate is on (else empty); `rateSource` names the official rate (BOI), null with none. */
    currency: { base: string; issuing: string[]; foreign: string[]; rateSource: string | null };
    languages: { available: string[]; default: string };
    taxId: { scheme: string; pattern: string; maxLength: number };
    /** MUT-2419: `setByBusiness`: no statutory rate; the business names its tax and its rate, and a line may change it. */
    vat: { perLineExemption: boolean; setByBusiness: boolean };
    documentTypes: Array<{ type: IssuedDocType; vatBearing: boolean; takesPayment: boolean; hasDueDate: boolean; hasValidUntil: boolean; needsCustomer: boolean; pricesOptional: boolean; hasUnit: boolean; hasExitTime: boolean }>;
    dealerTypes: Array<{
      value: DealerType;
      labelKey: string;
      issues: IssuedDocType[];
      exemptFromVat: boolean;
      defaultType: IssuedDocType;
      entryTypes: { owed: IssuedDocType[]; received: IssuedDocType[] };
      /** MUT-1975: what a quote converts into; empty while the `quotes` flag is off. */
      quoteTargets: IssuedDocType[];
      /** MUT-2152 (ADR-637): the flow map, display only; absent while `document_flow` is off. Issue from quote rows only while quotes are on. */
      nextSteps?: Array<{ from: IssuedDocType; when: NextStepWhen; action: NextStepAction; to: IssuedDocType; main: true | 'BY_PREFERENCE' | null }>;
    }>;
    /** The tax authority's pre-issue clearance, or null where the country has none. */
    clearance: { kind: string } | null;
    /** MUT-1866 (ADR-544): the VAT treatments a VAT-bearing document may take, with the legend key it prints; STANDARD only while the owner's gate is off. */
    vatTreatments: Array<{ value: 'STANDARD' | 'ZERO_RATED_EXPORT'; legendKey: string | null }>;
    /** MUT-2143 (ADR-639, pick C): each switchable type's setting and where the issue form offers it; absent while DELIVERY_NOTES is off. */
    documentTypeSettings?: DocumentTypeSetting[];
  } | null;
}

/** The pack of a country, or undefined when there is none. */
export type PackFinder = (country: string) => JurisdictionPack | undefined;
const registered: PackFinder = (country) => (hasPack(country) ? packFor(country) : undefined);

/** `live` is the server's INVOICING_JURISDICTIONS: a country answers only when it is on that list AND has a pack. */
/**
 * MUT-667: `foreignOn` is the profile owner's `issuing_foreign_currency` gate. MUT-1975: `quotesOn` is the QUOTES flag; off,
 * the quote is hidden. MUT-2152: `flowOn` is DOCUMENT_FLOW; on, each business type carries its flow map. MUT-2143:
 * `documentTypes` is the profile's document-type settings while DELIVERY_NOTES is on (undefined while off): a switchable
 * type shows only while enabled (offer CHIP or MORE; HIDDEN is gone everywhere).
 */
export function rulesFor(country: string, live: readonly string[], find: PackFinder = registered, foreignOn = false, quotesOn = false, flowOn = false, documentTypes?: readonly DocumentTypeSetting[], chosen: readonly string[] = []): IssuingRules {
  const pack = isLive(live, country) ? find(country) : undefined;
  if (!pack) return { country, live: false, rulesVersion: null, rules: null };
  const shown = (type: IssuedDocType) => (quotesOn || type !== 'QUOTE') && (type !== 'DELIVERY_NOTE' || (documentTypes !== undefined && isTypeOn(type, documentTypes)));
  return {
    country,
    live: true,
    rulesVersion: pack.version,
    rules: {
      currency: {
        base: pack.currency.base,
        // MUT-2773: under the core rules only the business's chosen ones are offered. Offered, never refused: a receipt
        // or credit note on an older document keeps its currency.
        issuing: issuingCurrenciesOf(pack, foreignOn).filter((c) => !issuedUnderCore(pack.version) || chosen.length === 0 || c === pack.currency.base || chosen.includes(c)),
        foreign: foreignOn ? [...(pack.currency.foreign?.currencies ?? [])] : [],
        rateSource: foreignOn ? (pack.currency.foreign?.rateSource ?? null) : null,
      },
      languages: { available: [...pack.languages.available], default: pack.languages.default },
      taxId: { scheme: pack.taxId.scheme, pattern: pack.taxId.pattern, maxLength: pack.taxId.maxLength },
      vat: { perLineExemption: pack.vat.perLineExemption, setByBusiness: !pack.vat.statutory },
      documentTypes: ISSUED_DOC_TYPES.filter(shown).map((type) => {
        const t = pack.documentTypes[type];
        return { type, vatBearing: t.vatBearing, takesPayment: t.takesPayment, hasDueDate: t.hasDueDate, hasValidUntil: t.hasValidUntil, needsCustomer: t.needsCustomer, pricesOptional: t.pricesOptional, hasUnit: t.hasUnit, hasExitTime: t.hasExitTime };
      }),
      dealerTypes: pack.dealer.types.map((d) => ({
        value: d.value,
        labelKey: d.labelKey,
        issues: d.issues.filter(shown),
        exemptFromVat: d.exemptFromVat,
        defaultType: d.defaultType,
        entryTypes: { owed: [...d.entryTypes.owed], received: [...d.entryTypes.received] },
        quoteTargets: quotesOn ? [...d.quoteTargets] : [],
        ...(flowOn ? { nextSteps: d.nextSteps.filter((s) => shown(s.from) && shown(s.to)).map((s) => ({ from: s.from, when: s.when, action: s.action, to: s.to, main: s.main ?? null })) } : {}),
      })),
      clearance: pack.clearance ? { kind: pack.clearance.kind } : null,
      vatTreatments: pack.vat.treatments.filter((t) => foreignOn || t.value === 'STANDARD').map((t) => ({ value: t.value, legendKey: t.legendKey })),
      ...(documentTypes ? { documentTypeSettings: documentTypes.map((s) => ({ ...s })) } : {}),
    },
  };
}
