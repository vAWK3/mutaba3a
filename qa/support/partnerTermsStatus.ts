import type { BrowserContext } from '@playwright/test';

/**
 * MUT-1065: /partner-terms asks the portal origin's public `GET /v1/partner-terms` whether the terms are in force. In
 * the `web` app that origin is production's, so every such request is answered here (DRAFT unless a spec says FINAL)
 * and no QA run reaches it. The answer carries `Access-Control-Allow-Origin: *` as the server's does (Chromium applies
 * CORS to fulfilled routes too), like the signup door (signupDoor.ts).
 */
export interface PartnerTermsStatusStub {
  /** DRAFT, or FINAL from this instant. */
  set(state: { state: 'DRAFT' } | { state: 'FINAL'; finalAt: string }): void;
  requests(): number;
}

const STATUS_PATH = '/v1/partner-terms';

export async function answerPartnerTermsStatus(context: BrowserContext, ownOrigin: string, version: string): Promise<PartnerTermsStatusStub> {
  let status: { state: 'DRAFT' } | { state: 'FINAL'; finalAt: string } = { state: 'DRAFT' };
  let asked = 0;
  await context.route(
    (url) => url.origin !== new URL(ownOrigin).origin && url.pathname === STATUS_PATH,
    async (route) => {
      asked += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        body: JSON.stringify({ version, state: status.state, finalAt: status.state === 'FINAL' ? status.finalAt : null }),
      });
    },
  );
  return { set: (next) => void (status = next), requests: () => asked };
}
