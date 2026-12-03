import { GoogleAuth } from 'google-auth-library';
import type { ScanVerdict } from '../../repositories/ports.js';

/**
 * MUT-56 (D4): the scanner takes bytes and returns a verdict; the API keeps the rows, the audit and the state machine.
 * A reply that is not a clean OK or a FOUND is an error, never CLEAN (fail closed).
 */
export interface MalwareScanner {
  scan(bytes: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<ScanVerdict>;
}

export class ScannerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScannerError';
  }
}

/** The standard anti-malware test string (EICAR). The fake scanner calls it infected, as a real engine does. */
export const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/** Dev and tests: no engine, but the same contract. Any bytes containing EICAR are INFECTED. */
export class FakeScanner implements MalwareScanner {
  /** Tests: set to make the next scans throw (a scanner outage) or hang. */
  failWith: Error | null = null;
  readonly scanned: number[] = [];

  async scan(bytes: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<ScanVerdict> {
    if (this.failWith) throw this.failWith;
    const chunks: Uint8Array[] = [];
    const reader = bytes.getReader();
    for (;;) {
      if (signal.aborted) throw new ScannerError('aborted');
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString('latin1');
    this.scanned.push(text.length);
    return text.includes(EICAR) ? { verdict: 'INFECTED', engine: 'fake', signatures: ['Eicar-Test-Signature'] } : { verdict: 'CLEAN', engine: 'fake', signatures: [] };
  }
}

/** Where the Cloud Run service's ID token comes from: google-auth-library's, in production (the API's own service account). */
export type IdTokenSource = (audience: string) => Promise<string>;

export function googleIdToken(auth: GoogleAuth = new GoogleAuth()): IdTokenSource {
  return async (audience) => {
    const client = await auth.getIdTokenClient(audience);
    const headers = await client.getRequestHeaders();
    const value = headers.get('Authorization') ?? '';
    return value.replace(/^Bearer /i, '');
  };
}

/** The ClamAV service on Cloud Run (server/scanner): POST /scan with the object's bytes, the API's ID token as the credential. */
export class CloudRunScanner implements MalwareScanner {
  constructor(
    private readonly url: string,
    private readonly idToken: IdTokenSource = googleIdToken(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async scan(bytes: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<ScanVerdict> {
    const origin = new URL(this.url).origin;
    const token = await this.idToken(origin);
    const response = await this.fetchImpl(`${origin}/scan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
      body: bytes,
      // Node's fetch needs this to send a stream.
      duplex: 'half',
      signal,
    } as RequestInit & { duplex: 'half' });
    if (!response.ok) throw new ScannerError(`scanner answered ${response.status}`);
    const body = (await response.json().catch(() => null)) as { verdict?: unknown; engine?: unknown; signatures?: unknown } | null;
    if (!body || (body.verdict !== 'CLEAN' && body.verdict !== 'INFECTED') || typeof body.engine !== 'string') throw new ScannerError('scanner answered something other than a verdict');
    const signatures = Array.isArray(body.signatures) ? body.signatures.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
    return { verdict: body.verdict, engine: body.engine, signatures };
  }
}
