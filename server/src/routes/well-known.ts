import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { AndroidAssetLinksSchema, AppleAppSiteAssociationSchema } from '../schemas.js';

export interface AppAssociationConfig {
  appleTeamId: string;
  appleBundleId: string;
  androidPackageName: string;
  androidSha256Fingerprints: string[];
}

/**
 * The portal paths iOS/Android are allowed to open natively (MUT-111).
 * Deliberately excludes /sign-in, /clients*, /documents*, /receivables*,
 * /v1/* and /assets/* — those must keep opening in Safari/Chrome, not the app.
 */
// MUT-575: the accountant invite link opens in the app. Never /share* or /client-books*: link visitors and the desk
// stay on the web. MUT-580: a partner's /join/<code> link opens Create an account in the app (MUT-584 consumes it).
// MUT-1098: a co-owner invite (/owner-invite#token) opens in the app (MUT-1100). Apple's CDN caches this ~1 day: deploy
// the API before the phone release that relies on it. MUT-2052: a campaign mail's /go/<token> link opens in the app (MUT-2385).
export const ALLOWED_APPLINKS_PATHS = ['/p/*/expenses*', '/p/*/payments*', '/capture*', '/accountant-invite*', '/join/*', '/owner-invite*', '/go/*'];
// MUT-2528: a firm member's invite opens in the app only with PHONE_NAV on: a phone without the route would swallow the link.
export const PHONE_NAV_APPLINKS_PATHS = ['/firm-invite*'];

/**
 * iOS/Android app-association files (MUT-111, hosted-portal.md §9-adjacent):
 * unauthenticated, no redirect, registered ahead of the portal's SPA fallback
 * in app.ts. Outside /v1/*, so outside the ADR-037 route-security matrix.
 */
export function wellKnownRoutes(config: AppAssociationConfig, flags: { phoneNav?: boolean } = {}): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const appId = `${config.appleTeamId}.${config.appleBundleId}`;
  const fingerprints = config.androidSha256Fingerprints.map((fp) => fp.trim()).filter((fp) => fp.length > 0);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/.well-known/apple-app-site-association',
      tags: ['App association'],
      summary: 'iOS universal links and saved-password trust (MUT-111)',
      responses: {
        200: { description: 'AASA document', content: { 'application/json': { schema: AppleAppSiteAssociationSchema } } },
      },
    }),
    (c) =>
      c.json(
        {
          applinks: { details: [{ appID: appId, paths: flags.phoneNav ? [...ALLOWED_APPLINKS_PATHS, ...PHONE_NAV_APPLINKS_PATHS] : ALLOWED_APPLINKS_PATHS }] },
          webcredentials: { apps: [appId] },
        },
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/.well-known/assetlinks.json',
      tags: ['App association'],
      summary: 'Android App Links and credential sharing (MUT-111)',
      responses: {
        200: { description: 'Digital Asset Links document', content: { 'application/json': { schema: AndroidAssetLinksSchema } } },
      },
    }),
    (c) =>
      c.json(
        [
          {
            relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
            target: {
              namespace: 'android_app' as const,
              package_name: config.androidPackageName,
              sha256_cert_fingerprints: fingerprints,
            },
          },
        ],
        200,
      ),
  );

  return app;
}

/** MUT-2244 (RFC 9116): where to report a vulnerability. Valid for a year from `now`, so a stale file is noticed. */
export function securityTxt(contact: string, now: Date): string {
  const expires = new Date(now.getTime() + 365 * 86_400_000).toISOString();
  return [`Contact: mailto:${contact}`, `Expires: ${expires}`, 'Preferred-Languages: en, ar, he', ''].join('\n');
}
