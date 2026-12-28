import { OpenAPIHono, type RouteConfig } from '@hono/zod-openapi';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import * as R from './declare.js';

/** MUT-2505 / MUT-2506: the business setup routes. Off (BUSINESS_SETUP), every one is 404 before a credential is read. */
export function partnerSetupRoutes(options: { on: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const unbuilt = () => {
    throw new ApiError('NOT_FOUND', options.on ? 'Not built yet' : 'Not found');
  };
  // Published and answered by hand: `openapi()` over a list of declarations runs the compiler out of memory, and a
  // route that answers nothing has no input to check. Each handler takes `openapi()` for its route as it lands.
  const unbuiltRoutes: (RouteConfig & { getRoutingPath(): string })[] = [
    R.rightsRoute, R.employeesRoute, R.addEmployeeRoute, R.changeEmployeeRoute, R.employeeIdNumberRoute, R.businessRoute, R.imageRoute,
    R.changeNameRoute, R.changeLegalRoute, R.changeAddressRoute, R.changeContactRoute, R.changeOwnerIdRoute, R.moneyRoute, R.changeBankRoute,
    R.changeTermsRoute, R.addAccountantRoute, R.removeAccountantRoute, R.accountantAccessRoute, R.peopleEditorsRoute, R.addPeopleEditorRoute,
    R.removePeopleEditorRoute,
  ];
  for (const route of unbuiltRoutes) {
    app.openAPIRegistry.registerPath(route);
    app.on(route.method.toUpperCase(), route.getRoutingPath(), unbuilt);
  }
  return app;
}
