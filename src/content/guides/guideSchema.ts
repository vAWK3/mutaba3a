import { isHelpFeature } from './features.ts';
import type { Guide, GuideSurface } from './types';

export type { Guide, GuideSource, GuideStep, GuideSurface, LocalizedText } from './types';

/**
 * MUT-674 (D3): the one door a guide file passes through. Hand-rolled like `releaseNotes.ts` (the portal chunk takes no
 * schema library for ~40 lines of checks). It never throws: it returns every problem, so a bad file shows up in CI
 * (`guides.test.ts`) with its line named, and the viewer shows its unreachable state instead of a blank drawer.
 */

export type ParseResult = { ok: true; guide: Guide } | { ok: false; problems: string[] };

/** A guide id is a lower-case slug; the same shape `?guide=` accepts (`parseProfileDrawer`). */
export const GUIDE_ID_SHAPE = /^[a-z0-9-]{1,40}$/;

const SURFACES: readonly GuideSurface[] = ['portal', 'phone', 'web'];
const GUIDE_KEYS = ['id', 'surfaces', 'features', 'title', 'lead', 'hero', 'steps', 'note', 'ifStuck', 'source', 'availability'];
const STEP_KEYS = ['text', 'scene'];
const SOURCE_KEYS = ['url', 'label', 'reviewedAt'];
const TEXT_KEYS = ['ar', 'en', 'he'];

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isLine = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function unknownKeys(at: string, raw: Raw, allowed: readonly string[]): string[] {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${at}: "${key}" is not part of the format`);
}

function textProblems(at: string, raw: unknown): string[] {
  if (!isObject(raw)) return [`${at}: needs { ar, en }`];
  const problems = unknownKeys(at, raw, TEXT_KEYS);
  for (const lang of ['ar', 'en']) if (!isLine(raw[lang])) problems.push(`${at}: needs a non-empty ${lang} line`);
  if (raw.he !== undefined && !isLine(raw.he)) problems.push(`${at}: the he line is empty`);
  return problems;
}

function sceneProblems(at: string, raw: unknown): string[] {
  return isLine(raw) ? [] : [`${at}: needs a scene name`];
}

/** MUT-2608: a phone-only guide may leave a picture out until it is drawn; the portal and the web pages always show one. */
const isPhoneOnly = (surfaces: unknown): boolean => Array.isArray(surfaces) && surfaces.length === 1 && surfaces[0] === 'phone';

function pictureProblems(at: string, raw: unknown, optional: boolean): string[] {
  return optional && raw === undefined ? [] : sceneProblems(at, raw);
}

function stepProblems(at: string, raw: unknown, pictureOptional: boolean): string[] {
  if (!isObject(raw)) return [`${at}: needs { text, scene }`];
  return [...unknownKeys(at, raw, STEP_KEYS), ...textProblems(`${at}.text`, raw.text), ...pictureProblems(`${at}.scene`, raw.scene, pictureOptional)];
}

function isHttps(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

const isIsoDate = (value: unknown): boolean => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

/** A Tax Authority rule is cited from gov.il: such a source must say when it was last checked (MUT-1243 AC6). */
function isTaxAuthorityUrl(url: unknown): boolean {
  if (!isHttps(url)) return false;
  const host = new URL(url as string).hostname;
  return host === 'gov.il' || host.endsWith('.gov.il');
}

function featureProblems(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['features: needs at least one feature, or leave the key out'];
  return raw.filter((f) => !isHelpFeature(f)).map((f) => `features: "${String(f)}" is not in HELP_FEATURES`);
}

function sourceProblems(raw: unknown): string[] {
  if (!isObject(raw)) return ['source: needs { url, label }'];
  const problems = [...unknownKeys('source', raw, SOURCE_KEYS), ...textProblems('source.label', raw.label)];
  if (!isHttps(raw.url)) problems.push('source: url must be an https link');
  if (raw.reviewedAt !== undefined && !isIsoDate(raw.reviewedAt)) problems.push('source: reviewedAt must be a YYYY-MM-DD date');
  else if (raw.reviewedAt === undefined && isTaxAuthorityUrl(raw.url)) problems.push('source: a Tax Authority page needs reviewedAt (the date it was last checked)');
  return problems;
}

function surfaceProblems(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return ['surfaces: needs at least one of portal, phone, web'];
  return raw.filter((s) => !SURFACES.includes(s as GuideSurface)).map((s) => `surfaces: "${String(s)}" is not portal, phone or web`);
}

/** Every `{ ar, en, he? }` line of a guide, with its path. */
function textsOf(raw: Raw): Array<[string, unknown]> {
  const texts: Array<[string, unknown]> = [['title', raw.title], ['lead', raw.lead]];
  if (Array.isArray(raw.steps)) raw.steps.forEach((step, i) => isObject(step) && texts.push([`steps[${i}].text`, step.text]));
  for (const key of ['note', 'ifStuck']) if (raw[key] !== undefined) texts.push([key, raw[key]]);
  if (isObject(raw.source)) texts.push(['source.label', raw.source.label]);
  return texts;
}

/**
 * MUT-678: a guide with any Hebrew has it on every text, so the website never shows half a page in Hebrew. A guide with
 * none is Arabic and English only.
 */
function hebrewProblems(raw: Raw): string[] {
  const texts = textsOf(raw).filter((entry): entry is [string, Raw] => isObject(entry[1]));
  if (!texts.some(([, text]) => text.he !== undefined)) return [];
  return texts.filter(([, text]) => text.he === undefined).map(([at]) => `${at}: this guide has Hebrew, so every text needs a he line`);
}

function problemsOf(raw: unknown, fileId: string): string[] {
  if (!isObject(raw)) return ['a guide is a JSON object'];
  const problems = unknownKeys('guide', raw, GUIDE_KEYS);
  if (!GUIDE_ID_SHAPE.test(fileId)) problems.push(`id: the file name "${fileId}" is not a lower-case slug (a-z, 0-9, -, up to 40)`);
  if (raw.id !== fileId) problems.push(`id: "${String(raw.id)}" must equal the file name "${fileId}"`);
  problems.push(...surfaceProblems(raw.surfaces), ...textProblems('title', raw.title), ...textProblems('lead', raw.lead), ...pictureProblems('hero', raw.hero, isPhoneOnly(raw.surfaces)));
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) problems.push('steps: needs at least one step');
  else raw.steps.forEach((step, i) => problems.push(...stepProblems(`steps[${i}]`, step, isPhoneOnly(raw.surfaces))));
  if (raw.features !== undefined) problems.push(...featureProblems(raw.features));
  if (raw.note !== undefined) problems.push(...textProblems('note', raw.note));
  if (raw.ifStuck !== undefined) problems.push(...textProblems('ifStuck', raw.ifStuck));
  if (raw.source !== undefined) problems.push(...sourceProblems(raw.source));
  if (raw.availability !== undefined && raw.availability !== 'on-request') problems.push('availability: only "on-request" is known');
  problems.push(...hebrewProblems(raw));
  return problems;
}

/** Checks `raw` against the format; `fileId` is the file's name without `.json`, which the id must equal. */
export function parseGuide(raw: unknown, fileId: string): ParseResult {
  const problems = problemsOf(raw, fileId);
  return problems.length === 0 ? { ok: true, guide: raw as Guide } : { ok: false, problems };
}
