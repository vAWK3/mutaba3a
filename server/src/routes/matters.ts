import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { todayFor } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { lazyPostingOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { listMatters, serializeMatterFigures } from '../matters/list.js';
import { mattersViewOf } from '../matters/view.js';
import type { LedgerStore } from '../repositories/ports.js';
import { MatterListSchema } from '../schemas.js';
import { serializeProject } from '../serializers.js';
import { errorResponses } from './shared.js';

const PERSON_ONLY = [{ session: [] }, { deviceSession: [] }];

/** GET /v1/matters (MUT-2612, ADR-793): Malafat's matters, apart from projects, with their money. */
export function matterRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/matters',
      tags: ['Matters'],
      summary: 'Malafat matters with their fee, collected, to collect and expenses',
      description:
        'MUT-2612 (ADR-793). Every matter of the profile (active and archived) with its figures per currency, never summed. `state` null = this profile has no matters and the list is empty. `url` opens the matter in Malafat: only for a member, while connected, on a matter Malafat has, once Malafat sent its address. An accountant reads the list under their grant (expenses as they see them elsewhere) with `url` null. Since 1.628.0-mut2612.',
      security: PERSON_ONLY,
      middleware: [requireScope('projects:read'), requireScope('summaries:read'), requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The matters', content: { 'application/json': { schema: MatterListSchema } } }, ...errorResponses },
    }),
    async (c) => {
      const { organization, access } = sessionAuth(c);
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const malafat = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
      const view = await mattersViewOf(store, organization, malafat, now);
      if (!view) return c.json({ asOf: today, state: null, disconnectedOn: null, items: [] }, 200);
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      // MUT-2657: the link opens the firm's own Malafat, so an accountant (outside the firm) is never handed it.
      const template = view.state === 'CONNECTED' && access === 'member' ? await store.integrations.matterLinkOf(organization.id, 'MALAFAT') : null;
      const rows = await listMatters(store, organization, today);
      return c.json(
        {
          asOf: today,
          state: view.state,
          disconnectedOn: view.disconnectedOn,
          items: rows.map(({ project, customerName, reference, figures }) => ({
            ...serializeProject(project, reference),
            customerName,
            inMalafat: reference !== null,
            url: template && reference ? template.replaceAll('{id}', encodeURIComponent(reference.externalId)) : null,
            byCurrency: figures.map(serializeMatterFigures),
          })),
        },
        200,
      );
    },
  );
  return app;
}
