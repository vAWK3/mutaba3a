import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { isYou, memberProfilesOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-2456 (ADR-750 d6): puts `path` and everything under it on the caller's own You, and answers which profile that is.
 * Before any validation, so whoever may not see these learns nothing from the answer: 404. A request that names a profile
 * must name that You: a business, or another person's You, holds none of it.
 */
export function onOwnYou(app: OpenAPIHono<AppEnv>, store: LedgerStore, path: string, on: (c: Context<AppEnv>) => boolean): (c: Context<AppEnv>) => Organization {
  const yous = new WeakMap<object, Organization>();
  for (const p of [path, `${path}/*`]) {
    app.use(p, async (c, next) => {
      const identity = c.get('identity') as AppEnv['Variables']['identity'] | undefined;
      if (!on(c) || !identity || identity.via) throw new ApiError('NOT_FOUND', 'Not found');
      const you = (await memberProfilesOf(store, identity.user.id)).find(({ organization }) => isYou(organization, identity.user.id))?.organization;
      const named = c.req.header('x-mutaba3a-profile');
      if (!you || (named && named !== you.id)) throw new ApiError('NOT_FOUND', 'Not found');
      yous.set(c, you);
      await next();
    });
  }
  return (c) => yous.get(c)!;
}
