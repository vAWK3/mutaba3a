import { vi } from 'vitest';

/**
 * MUT-509: the inbox's PUT goes through XMLHttpRequest (for its progress). Tests stub `fetch` (harness.tsx), so this
 * stands an XMLHttpRequest in that hands the PUT to the stubbed `fetch` and reports progress 50 then 100.
 */
export function stubXhrViaFetch() {
  class FetchXhr {
    status = 0;
    withCredentials = false;
    upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private method = 'GET';
    private url = '';
    private headers: Record<string, string> = {};
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name: string, value: string) {
      this.headers[name] = value;
    }
    send(body: Blob) {
      void (async () => {
        try {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
          const response = await fetch(this.url, { method: this.method, headers: this.headers, body, credentials: 'omit' });
          this.status = response.status;
          this.onload?.();
        } catch {
          this.onerror?.();
        }
      })();
    }
  }
  vi.stubGlobal('XMLHttpRequest', FetchXhr);
}
