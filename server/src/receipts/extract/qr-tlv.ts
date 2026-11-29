import { currencyExponent } from '../../money.js';
import type { QrFields } from './qr.js';

/**
 * MUT-490: the e-invoice QR of Saudi ZATCA and Jordan's JoFotara, a base64 TLV: tag (1 byte), length (1 byte, or BER
 * long form), value (UTF-8). Tags 1–5 are the seller's name, VAT no., invoice time, total with VAT and VAT amount.
 * Phase 2 tags (6–9: hash, signature, key) are skipped. The payload carries no currency, so the total and VAT are
 * read only when their decimals say which currency they are: three decimals is JOD, the only three-decimal currency
 * the API takes. A two-decimal total (SAR) is left out until the API takes that currency (MUT-278).
 * Pure: the payload is never logged or stored.
 */

const TAG_SELLER = 1;
const TAG_VAT_NUMBER = 2;
const TAG_TIMESTAMP = 3;
const TAG_TOTAL = 4;
const TAG_VAT = 5;
const REQUIRED_TAGS = [TAG_SELLER, TAG_VAT_NUMBER, TAG_TIMESTAMP, TAG_TOTAL, TAG_VAT] as const;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const AMOUNT = /^(\d+)\.(\d+)$/;
const TIMESTAMP_DATE = /^(\d{4})-(\d{2})-(\d{2})T/;
const REGISTRATION_NO = /^\d{9,15}$/;
/** The vendor name cap the printed-text reader uses (`readVendor`). */
const MAX_NAME_LENGTH = 60;
const JOD_DECIMALS = currencyExponent('JOD');

/** Tag → value bytes, the first occurrence of each tag. Null when a length runs past the end. */
function readTlv(bytes: Buffer): Map<number, Buffer> | null {
  const tags = new Map<number, Buffer>();
  let at = 0;
  while (at < bytes.length) {
    if (at + 2 > bytes.length) return null;
    const tag = bytes[at] ?? 0;
    let length = bytes[at + 1] ?? 0;
    at += 2;
    if (length & 0x80) {
      const width = length & 0x7f;
      if (width < 1 || width > 2 || at + width > bytes.length) return null;
      length = 0;
      for (let i = 0; i < width; i += 1) length = length * 256 + (bytes[at + i] ?? 0);
      at += width;
    }
    if (at + length > bytes.length) return null;
    if (!tags.has(tag)) tags.set(tag, bytes.subarray(at, at + length));
    at += length;
  }
  return tags;
}

function textOf(value: Buffer | undefined): string | undefined {
  const text = value?.toString('utf8').trim();
  return text ? text : undefined;
}

/** The calendar day a timestamp prints (`2026-11-20T10:30:00Z` → `2026-11-20`); undefined when it is not a real day. */
function dayOf(timestamp: string | undefined): string | undefined {
  const match = TIMESTAMP_DATE.exec(timestamp ?? '');
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  const real = check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  return real ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
}

/** The printed amount's decimal count, or null when it is not a plain decimal amount. */
function decimalsOf(amount: string | undefined): number | null {
  const match = AMOUNT.exec(amount ?? '');
  return match ? (match[2] ?? '').length : null;
}

/** Minor units of an amount whose decimals are the currency's: `15.000` → `15000`. */
function minorOf(amount: string): string {
  return BigInt(amount.replace('.', '')).toString();
}

/** The money reading, only when total and VAT print the same three decimals (JOD). */
function moneyOf(total: string | undefined, vat: string | undefined): QrFields {
  if (!total || !vat) return {};
  const decimals = decimalsOf(total);
  if (decimals !== JOD_DECIMALS || decimalsOf(vat) !== JOD_DECIMALS) return {};
  return { currency: 'JOD', totalMinor: minorOf(total), vatMinor: minorOf(vat) };
}

/** A ZATCA or JoFotara invoice's QR fields, or null when the payload is not one (OCR fields still fill). */
export function parseTlvQr(payload: string): QrFields | null {
  if (!BASE64.test(payload) || payload.length % 4 !== 0) return null;
  const tags = readTlv(Buffer.from(payload, 'base64'));
  if (!tags || !REQUIRED_TAGS.every((tag) => tags.has(tag))) return null;

  const fields: QrFields = {};
  const seller = textOf(tags.get(TAG_SELLER));
  if (seller && seller.length <= MAX_NAME_LENGTH) fields.vendorName = seller;
  const vatNumber = textOf(tags.get(TAG_VAT_NUMBER));
  if (vatNumber && REGISTRATION_NO.test(vatNumber)) fields.registrationNo = vatNumber;
  const day = dayOf(textOf(tags.get(TAG_TIMESTAMP)));
  if (day) fields.date = day;
  return { ...fields, ...moneyOf(textOf(tags.get(TAG_TOTAL)), textOf(tags.get(TAG_VAT))) };
}
