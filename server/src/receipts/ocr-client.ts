import { z } from 'zod';
import type { OcrLine } from './extract/types.js';

/**
 * MUT-441: the API's side of the `receipt-ocr` sidecar (server/ocr). The contract, version 1:
 *
 *   POST ${OCR_URL}/v1/read
 *     body          the receipt's original bytes
 *     Content-Type  the receipt's MIME type
 *     X-Capture-Hint  `scanned` (the phone's Scan, already cleaned) or `photo` (everything else: full preprocessing)
 *     X-First-Page   MUT-791: the PDF page (1-based) to read from, two pages at most; absent = 1 (a receipt)
 *     X-Ai-Image     MUT-1009: `only` = no OCR: the decoded pages as one downscaled JPEG for the AI reader (`aiImage`),
 *                    or a text-layer PDF's text (`pdfText`, never an image); absent = the OCR read, as before
 *     Authorization  `Bearer <Google ID token, audience OCR_URL>` in production; none against a local http sidecar
 *
 *   200  { engine, lines: [{ text, conf 0..1, box [x0, y0, x1, y1], script?, page? }], pdfText?, pages, pageTotal?, qr? }
 *        pageTotal, page: MUT-791, how many pages the file has and the page each line was read on (absent from an older sidecar)
 *        qr: MUT-557, the QR payloads it decoded (at most 8, each at most 4,096 chars); absent from an older sidecar = []
 *        aiImage: MUT-1009, with X-Ai-Image: only, { mime: 'image/jpeg', base64 } (long edge 1,400 px, at most 1.5 MB)
 *        engine pdf-text: pdfText is the text layer, and lines (MUT-590) the same layer placed on the page at conf 1;
 *        lines are [] past the run cap, on a pdfium error, or from an older sidecar (the API then reads pdfText by line)
 *   422  { error: 'unreadable' }   undecodable, or over the pixel or page caps (terminal, R3)
 *   413  { error: 'too_large' }    (terminal)
 *   504  { error: 'timeout' }      the sidecar's own deadline (worth retrying)
 *
 * R10 #3: every failure, whatever threw it (fetch, JSON.parse, Zod, the extractor, a store call on the read path), leaves here as an
 * `OcrReadError(code)` with a fixed message and no `cause`, so no receipt text can reach a log line or Sentry.
 */

export const OCR_READ_PATH = '/v1/read';
/** MUT-1009: the AI image's bound (1.5 MB of JPEG, base64). */
export const AI_IMAGE_MAX_BASE64 = 2_000_000;
/** F10: under Cloud Tasks' 60 s dispatch deadline, and the 90 s lease. */
export const OCR_TIMEOUT_MS = 35_000;

export type CaptureHintHeader = 'scanned' | 'photo';

export type OcrReadErrorCode = 'unreadable' | 'too_large' | 'timeout' | 'unavailable' | 'malformed' | 'missing' | 'extract_failed' | 'store_failed';

/** Codes a retry can't fix: the receipt becomes FAILED at once. The rest leave it PENDING for the next attempt. */
const TERMINAL: ReadonlySet<OcrReadErrorCode> = new Set(['unreadable', 'too_large', 'missing', 'extract_failed']);

const MESSAGES: Record<OcrReadErrorCode, string> = {
  unreadable: 'The OCR service could not read the file',
  too_large: 'The file is over the OCR service limits',
  timeout: 'The OCR service timed out',
  unavailable: 'The OCR service is unavailable',
  malformed: 'The OCR service answered with an unexpected body',
  missing: 'The receipt file is not in storage',
  extract_failed: 'Reading the fields failed',
  // A store call on the read path (the vendor lookup, saving the suggestion, the claim) threw. Its own message (a
  // Prisma validation error can echo the vendor name or the amount it was given) is dropped here.
  store_failed: 'Saving the reading failed',
};

/** A fixed message per code and never a `cause`: nothing a receipt says can ride an error into logs or Sentry. */
export class OcrReadError extends Error {
  readonly code: OcrReadErrorCode;
  constructor(code: OcrReadErrorCode) {
    super(MESSAGES[code]);
    this.name = 'OcrReadError';
    this.code = code;
  }
  get terminal(): boolean {
    return TERMINAL.has(this.code);
  }
}

const OcrLineSchema = z.object({
  text: z.string().max(2_000),
  conf: z.number().min(0).max(1),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  // A script this side doesn't know is simply unknown, not a broken answer.
  script: z.enum(['arab', 'hebr', 'latn']).optional().catch(undefined),
  page: z.number().int().min(1).max(1_000).optional().catch(undefined),
});

export const OcrResultSchema = z.object({
  engine: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/),
  lines: z.array(OcrLineSchema).max(5_000),
  pdfText: z.string().max(200_000).optional(),
  pages: z.number().int().min(0).max(100),
  pageTotal: z.number().int().min(0).max(1_000).optional().catch(undefined),
  // MUT-557 (A3): an older sidecar sends none, and a QR list this side can't take is no QR, never a failed read.
  qr: z.array(z.string().min(1).max(4_096)).max(8).default([]).catch([]),
  // MUT-1009: only when asked for (X-Ai-Image: only). 1.5 MB of JPEG is 2,000,000 base64 characters.
  aiImage: z
    .object({ mime: z.literal('image/jpeg'), base64: z.string().min(4).max(AI_IMAGE_MAX_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/) })
    .optional(),
});
/** MUT-1009: the AI reader's copy of the receipt image, from the OCR service (no image decoding in the API). */
export interface AiImage {
  mime: 'image/jpeg';
  base64: string;
}
export type OcrResult = { engine: string; lines: OcrLine[]; pdfText?: string | undefined; pages: number; pageTotal?: number | undefined; qr?: string[] | undefined; aiImage?: AiImage | undefined };

const OcrRefusalSchema = z.object({ error: z.enum(['unreadable', 'too_large', 'timeout']) });

export interface OcrReadInput {
  body: ReadableStream<Uint8Array> | Uint8Array;
  contentType: string;
  hint: CaptureHintHeader;
  /** MUT-791: read a PDF from this page (1-based); absent = from the first. */
  firstPage?: number | undefined;
  /** MUT-1009: `only` asks for the AI reader's image (or a text PDF's text) instead of an OCR read. */
  aiImage?: 'only' | undefined;
}

export interface OcrClient {
  read(input: OcrReadInput): Promise<OcrResult>;
}

export interface HttpOcrClientOptions {
  /** OCR_URL, e.g. https://receipt-ocr-….run.app, or http://127.0.0.1:8090 for a local sidecar (server/ocr/run_local.sh). */
  baseUrl: string;
  /** Production: a Google ID token for the audience `baseUrl`. Absent: no Authorization header (a local sidecar). */
  authHeaders?: () => Promise<Record<string, string>>;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Run `work`; whatever it throws becomes `OcrReadError(code)` (an OcrReadError passes through as it is). */
export async function scrubbed<T>(code: OcrReadErrorCode, work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof OcrReadError) throw err;
    throw new OcrReadError(code);
  }
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

export class HttpOcrClient implements OcrClient {
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: HttpOcrClientOptions) {
    this.url = `${options.baseUrl.replace(/\/+$/, '')}${OCR_READ_PATH}`;
    this.timeoutMs = options.timeoutMs ?? OCR_TIMEOUT_MS;
    this.fetchFn = options.fetch ?? fetch;
  }

  async read(input: OcrReadInput): Promise<OcrResult> {
    const auth = await scrubbed('unavailable', () => this.options.authHeaders?.() ?? {});
    let res: Response;
    try {
      res = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': input.contentType, 'x-capture-hint': input.hint, ...(input.firstPage && input.firstPage > 1 ? { 'x-first-page': String(input.firstPage) } : {}), ...(input.aiImage ? { 'x-ai-image': input.aiImage } : {}), ...auth },
        // Node's and the DOM's BodyInit differ on Uint8Array's buffer type; tsconfig.hosted-export checks this file under the DOM lib.
        body: input.body as unknown as NonNullable<RequestInit['body']>,
        signal: AbortSignal.timeout(this.timeoutMs),
        // Node's fetch needs this to send a stream body.
        ...({ duplex: 'half' } as object),
      });
    } catch (err) {
      throw new OcrReadError(isTimeout(err) ? 'timeout' : 'unavailable');
    }
    const text = await scrubbed('unavailable', () => res.text());
    if (res.ok) {
      const body = await scrubbed('malformed', () => JSON.parse(text) as unknown);
      return scrubbed('malformed', () => OcrResultSchema.parse(body) as OcrResult);
    }
    // A refusal names its reason; anything else (a proxy's HTML 503, say) is judged by its status alone.
    const refusal = await scrubbed('unavailable', () => {
      try {
        return OcrRefusalSchema.safeParse(JSON.parse(text));
      } catch {
        return null;
      }
    });
    if (refusal?.success) throw new OcrReadError(refusal.data.error);
    throw new OcrReadError(res.status === 413 ? 'too_large' : res.status === 504 ? 'timeout' : 'unavailable');
  }
}
