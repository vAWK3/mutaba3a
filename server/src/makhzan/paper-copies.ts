import { z } from 'zod';
import { idOf, makhzanTransport, MAKHZAN_FILE_TIMEOUT_MS, type MakhzanConfig } from './transport.js';

/**
 * MUT-2496 (ADR-822): the copies of business papers Makhzan keeps (its kept-files contract 1.2), beside the requests'
 * client and by the same rules. Our paper id is the file's id there; one id is one set of bytes. Neither an answer nor an
 * error carries a name: Makhzan's list is read for ids, sha256, kind, dates and state only.
 */
export type PaperState = 'current' | 'replaced' | 'removed';

export interface PaperMeta {
  /** Up with every change here, so an older sending never replaces a newer one. */
  revision: number;
  /** Lower-case hex of the bytes. */
  sha256: string;
  kind: string;
  /** A custom type's name. */
  name: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  state: PaperState;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().transform((d) => d ?? null);
const KeptPaperSchema = z.object({
  fileId: z.string().min(1).max(128),
  revision: z.number().int().positive(),
  kind: z.string().max(64),
  state: z.enum(['current', 'replaced', 'removed']),
  issuedOn: day,
  expiresOn: day,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  scan: z.enum(['clean', 'checking', 'infected']),
});
export type KeptPaper = z.infer<typeof KeptPaperSchema>;
const ErasedSchema = z.object({ erased: z.number().int().min(0) });
const ListSchema = z.object({ files: z.array(KeptPaperSchema).max(500), next: z.string().min(1).max(500).nullable() });

export interface PaperCopies {
  /** Without `bytes` when Makhzan has them (it refuses FILE_NEEDED when it doesn't). What it answers is what it keeps, which may be newer. */
  put(orgId: string, paperId: string, meta: PaperMeta, bytes: Uint8Array | null): Promise<KeptPaper>;
  /** Repeatable, also for a paper Makhzan never saw; the id is refused from then on. */
  erase(orgId: string, paperId: string): Promise<void>;
  /** Everything kept for the business and its saved document types' names, not its document requests. Repeatable. */
  eraseAll(orgId: string): Promise<void>;
  list(orgId: string, cursor: string | null): Promise<{ files: KeptPaper[]; next: string | null }>;
}

export function createPaperCopies(config: MakhzanConfig): PaperCopies {
  const { json } = makhzanTransport(config);
  const files = (orgId: string) => `${idOf(orgId)}/files`;
  return {
    async put(orgId, paperId, { name, issuedOn, expiresOn, ...meta }, bytes) {
      const form = new FormData();
      form.set('meta', JSON.stringify({ ...meta, category: 'business_paper', ...(name ? { name } : {}), ...(issuedOn ? { issuedOn } : {}), ...(expiresOn ? { expiresOn } : {}) }));
      // Makhzan judges a file by its content and keeps no name.
      if (bytes) form.set('file', new Blob([bytes.slice().buffer as ArrayBuffer]), 'file');
      return json(KeptPaperSchema, `${files(orgId)}/${idOf(paperId)}`, { method: 'PUT', form, ...(bytes ? { timeoutMs: config.fileTimeoutMs ?? MAKHZAN_FILE_TIMEOUT_MS } : {}) });
    },
    erase: async (orgId, paperId) => void (await json(ErasedSchema, `${files(orgId)}/${idOf(paperId)}`, { method: 'DELETE' })),
    eraseAll: async (orgId) => void (await json(ErasedSchema, `${files(orgId)}/erase`, { method: 'POST', body: { all: true } })),
    list: async (orgId, cursor) => json(ListSchema, `${files(orgId)}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  };
}
