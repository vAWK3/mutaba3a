import { isIsoDate } from '../help/helpPageSchema.ts';

/**
 * MUT-2256 (ADR-660): the one door a places file (`src/content/places/<slug>.json`) passes through. Data only, no
 * page reads it yet (the places module is MUT-2273). A fact is stated only with an official source and a check date;
 * a place with fewer than `MIN_VERIFIED_FACTS` fresh facts is `listed: false` and is never named in structured data
 * or on a page. Never throws: it returns every problem. Pure and dependency-free, so `node --test` loads it as is.
 */

export const PLACE_LANGUAGES = ['ar', 'he', 'en'] as const;
export type PlaceLanguage = (typeof PLACE_LANGUAGES)[number];
export const FACT_KEYS = ['assessingOffice', 'vatOffice', 'niBranch', 'licensingUrl', 'population'] as const;
export type FactKey = (typeof FACT_KEYS)[number];
/** Official hosts only: the government's own sites (Tax Authority, National Insurance, CBS) and municipal sites. */
export const OFFICIAL_HOSTS: readonly string[] = ['gov.il', 'muni.il'];
export const MIN_VERIFIED_FACTS = 3;
export const FACT_VALID_MONTHS = 12;
/** Facts only the Central Bureau of Statistics may state. */
const CBS_ONLY: readonly FactKey[] = ['population'];
/** Wording that needs a CBS source or is not ours to say (ticket rule 4). */
const FORBIDDEN_WORDING = /arab[- ]majority|mixed city|muslim|christian|druze|أغلبية عربية|مدينة مختلطة|רוב ערבי|עיר מעורבת/i;

export type PlaceText = Readonly<Record<PlaceLanguage, string>>;
export interface PlaceFact {
  value: PlaceText;
  source: string;
  checkedOn: string;
  /** Jurisdiction depends on the file (residence vs business address): the fact says so and links the finder. */
  dependsOnFile?: boolean;
}
export interface Place {
  id: string;
  names: PlaceText;
  authority: PlaceText;
  facts: Partial<Record<FactKey, PlaceFact>>;
  listed: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLine = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

export function isOfficialSource(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && OFFICIAL_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function addMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** A fact counts only while its check is at most 12 months old. */
export function isFresh(fact: PlaceFact, today: string): boolean {
  return isIsoDate(fact.checkedOn) && addMonths(fact.checkedOn, FACT_VALID_MONTHS) >= today;
}

export function verifiedCount(place: Pick<Place, 'facts'>, today: string): number {
  return Object.values(place.facts).filter((f): f is PlaceFact => f !== undefined && isFresh(f, today)).length;
}

function textProblems(at: string, value: unknown): string[] {
  if (!isObject(value)) return [`${at}: needs ar, he and en`];
  const problems: string[] = [];
  for (const language of PLACE_LANGUAGES) {
    const line = value[language];
    if (!isLine(line)) problems.push(`${at}.${language}: missing`);
    else if (FORBIDDEN_WORDING.test(line)) problems.push(`${at}.${language}: wording needs a CBS source or is not neutral`);
  }
  return problems;
}

/** Every problem in one places file, or none. `today` is YYYY-MM-DD. */
export function placeProblems(id: string, raw: unknown, today: string): string[] {
  if (!isObject(raw)) return [`${id}: not an object`];
  const problems = [...textProblems(`${id}.names`, raw.names), ...textProblems(`${id}.authority`, raw.authority)];
  if (typeof raw.listed !== 'boolean') problems.push(`${id}.listed: true or false`);
  if (!isObject(raw.facts)) return [...problems, `${id}.facts: needs an object`];
  for (const [key, fact] of Object.entries(raw.facts)) {
    const at = `${id}.facts.${key}`;
    if (!(FACT_KEYS as readonly string[]).includes(key)) problems.push(`${at}: unknown fact`);
    if (!isObject(fact)) {
      problems.push(`${at}: needs value, source and checkedOn`);
      continue;
    }
    problems.push(...textProblems(`${at}.value`, fact.value));
    if (!isOfficialSource(fact.source)) problems.push(`${at}.source: an https link on ${OFFICIAL_HOSTS.join(' or ')}`);
    else if ((CBS_ONLY as readonly string[]).includes(key) && !String(fact.source).includes('cbs.gov.il')) problems.push(`${at}.source: only cbs.gov.il`);
    if (!isIsoDate(fact.checkedOn)) problems.push(`${at}.checkedOn: needs a date, YYYY-MM-DD`);
    else if (!isFresh(fact as unknown as PlaceFact, today)) problems.push(`${at}.checkedOn: older than ${FACT_VALID_MONTHS} months`);
  }
  if (problems.length === 0) {
    const verified = verifiedCount({ facts: raw.facts as Place['facts'] }, today);
    const mayList = verified >= MIN_VERIFIED_FACTS;
    if (raw.listed === true && !mayList) problems.push(`${id}.listed: ${verified} verified facts, needs ${MIN_VERIFIED_FACTS}`);
  }
  return problems;
}

/** The places that may be named: `listed` and still holding enough fresh facts. */
export function listedPlaces(places: readonly Place[], today: string): Place[] {
  return places.filter((p) => p.listed && verifiedCount(p, today) >= MIN_VERIFIED_FACTS);
}
