import { OpenAPIHono, type RouteConfig } from '@hono/zod-openapi';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import * as R from './declare.js';
import { CONFIRM_GROUPS, CONFIRM_METHODS, CONFIRM_WINDOW_SECONDS } from './confirm.js';
import { setupCaller } from './door.js';
import { setupBusinessRoutes, type SetupBusinessOptions } from './business.js';
import { setupMoneyRoutes, type SetupMoneyOptions } from './money.js';
import { setupPaperRoutes, type SetupPaperOptions } from './papers.js';
import { setupPeopleRoutes, type SetupPeopleOptions } from './people.js';

export type SetupRoutesOptions = SetupPeopleOptions & SetupBusinessOptions & SetupMoneyOptions & SetupPaperOptions;

/** MUT-2505 / MUT-2506: the business setup routes. Null (BUSINESS_SETUP off): every one is 404 before a credential is read. */
export function partnerSetupRoutes(options: SetupRoutesOptions | null): OpenAPIHono<AppEnv> {
  // A validator's own words may repeat what was sent, so a body that doesn't fit answers with field names and codes only.
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) {
        throw new ApiError('VALIDATION_FAILED', 'Request validation failed', { fields: result.error.issues.map((i) => i.path.join('.')), reasons: result.error.issues.map((i) => i.code) });
      }
    },
  });
  // Published, and answered by hand with 404: a route that answers nothing has no input to check. Typed wide, since a
  // union of every declaration runs the compiler out of memory.
  const unanswered = (routes: (RouteConfig & { getRoutingPath(): string })[], words: string) => {
    for (const route of routes) {
      app.openAPIRegistry.registerPath(route);
      app.on(route.method.toUpperCase(), route.getRoutingPath(), () => {
        throw new ApiError('NOT_FOUND', words);
      });
    }
  };
  const business = [R.businessRoute, R.imageRoute, R.changeLogoRoute, R.changeNameRoute, R.changeLegalRoute, R.changeAddressRoute, R.changeContactRoute, R.changeOwnerIdRoute];
  const money = [R.moneyRoute, R.changeBankRoute, R.changeTermsRoute, R.addAccountantRoute, R.removeAccountantRoute, R.accountantAccessRoute, R.changeSignImageRoute, R.removeSignImageRoute];
  const papers = [R.papersRoute, R.savePaperRoute, R.removePaperRoute, R.openPaperRoute];
  if (!options) {
    unanswered([R.rightsRoute, R.employeesRoute, R.addEmployeeRoute, R.changeEmployeeRoute, R.peopleEditorsRoute, R.addPeopleEditorRoute, R.removePeopleEditorRoute, ...business, ...money, ...papers, R.employeeIdNumberRoute], 'Not found');
    return app;
  }

  app.openapi(R.rightsRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    const confirm = { windowSeconds: CONFIRM_WINDOW_SECONDS, methods: [...CONFIRM_METHODS], groups: [...CONFIRM_GROUPS] };
    return c.json({ profileId, ...caller.rights, confirm }, 200);
  });
  setupPeopleRoutes(app, options);
  setupBusinessRoutes(app, options);
  setupMoneyRoutes(app, options);
  setupPaperRoutes(app, options);
  return app;
}
