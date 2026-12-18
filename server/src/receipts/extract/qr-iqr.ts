import { currencyExponent, isSupportedCurrency, type Currency } from '../../money.js';
import type { QrFields } from './qr.js';

/**
 * MUT-2018 (epic MUT-2005, ADR-673): an iQR, the JSON QR an invoice or receipt carries (iCount's published convention plus
 * `alloc`, written by MTB3A's own documents since MUT-2017): `{ "provider": "…", "docnum": "…", "date": "…", "cur": "ILS",
 * "sum": "100.00", "vat": "18.00", … }`. A payload is an iQR when it is a JSON object with `docnum` and either `doctype` or
 * `provider`; anything else, JSON or not, returns null and the printed text reads as before. `sum` is before VAT: the total is
 * `sum` plus `vat`, except a receipt (doctype 400), whose `sum` is its total. A number that is not a plain decimal in the
 * currency's own digits drops that field only; the currency and rate stay with their money. Pure: the payload is never
 * logged or stored. The suggestion has no slot for the rate or the withholding amount, so those two are not read.
 */
const MAX_NAME_LENGTH = 60;
const MAX_DOC_NUMBER = 40;
const REGISTRATION_NO = /^\d{9,15}$/;
const ALLOCATION_NO = /^\d{9}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DECIMAL = /^(\d{1,15})(?:\.(\d+))?$/;
const RECEIPT_DOCTYPE = '400';

type Json = Record<string, unknown>;

const text = (v: unknown): string | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
};

function realDay(value: string | undefined): string | undefined {
  const m = DAY.exec(value ?? '');
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? value : undefined;
}

/** Minor units of a plain decimal with at most the currency's digits (`18.5` in ILS is 1850); null otherwise. */
function minorOf(amount: string | undefined, exponent: number): bigint | null {
  const m = DECIMAL.exec(amount ?? '');
  if (!m) return null;
  const fraction = m[2] ?? '';
  if (fraction.length > exponent) return null;
  return BigInt(m[1]! + fraction.padEnd(exponent, '0'));
}

function moneyOf(json: Json): QrFields {
  const cur = text(json['cur'])?.toUpperCase();
  const currency: Currency | null = cur === undefined ? 'ILS' : isSupportedCurrency(cur) ? cur : null;
  // A currency the API does not take: no amount is read in a currency it cannot hold.
  if (!currency) return {};
  const exponent = currencyExponent(currency);
  const sum = minorOf(text(json['sum']), exponent);
  if (sum === null) return {};
  const vatText = text(json['vat']);
  const vat = vatText === undefined ? null : minorOf(vatText, exponent);
  const receipt = text(json['doctype']) === RECEIPT_DOCTYPE;
  // A receipt's sum is its total; every other document's is before VAT, and without a readable VAT its total is not known.
  const total = receipt ? sum : vat === null ? null : sum + vat;
  if (total === null) return {};
  return { currency, totalMinor: total.toString(), ...(vat !== null ? { vatMinor: vat.toString() } : {}) };
}

/** An iQR's fields, or null when the payload is not one. */
export function parseIqr(payload: string): QrFields | null {
  const trimmed = payload.trim();
  if (!trimmed.startsWith('{')) return null;
  let json: unknown;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const doc = json as Json;
  const docnum = text(doc['docnum']);
  if (!docnum || (text(doc['doctype']) === undefined && text(doc['provider']) === undefined)) return null;

  const fields: QrFields = {};
  const name = text(doc['name']);
  if (name && name.length <= MAX_NAME_LENGTH) fields.vendorName = name;
  const vatId = text(doc['vat_id'])?.replace(/[\s-]/g, '');
  if (vatId && REGISTRATION_NO.test(vatId)) fields.registrationNo = vatId;
  if (docnum.length <= MAX_DOC_NUMBER) fields.documentNumber = docnum;
  const date = realDay(text(doc['date']));
  if (date) fields.date = date;
  const alloc = text(doc['alloc'])?.replace(/[\s-]/g, '');
  if (alloc && ALLOCATION_NO.test(alloc)) fields.allocationNumber = alloc;
  return { ...fields, ...moneyOf(doc) };
}
