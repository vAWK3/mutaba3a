import type { OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../../auth/middleware.js';
import { ApiError } from '../../errors.js';
import type { DirectoryEmployeeRecord } from '../../repositories/ports.js';
import { directoryEmployeeView, PeopleService, type PeopleRequest } from '../people/service.js';
import type { IdNumberVault } from '../../payroll/id-number.js';
import { todayIn } from '../../dates.js';
import type { RateLimiter } from '../../rate-limit.js';
import * as R from './declare.js';
import { assertConfirmed, assertMay, assertWritable, setupCaller, setupEditorsApp, type SetupCaller, type SetupDoorOptions } from './door.js';
import { assertVersion, setupActor, setupVersion, setupWrite } from './writes.js';

export interface SetupPeopleOptions extends SetupDoorOptions {
  pepper: string;
  vault: IdNumberVault;
  /** Full ID reads per reader (ID_REVEAL_POLICY). */
  revealLimiter: RateLimiter;
}

/** MUT-2506 (Basel, 2026-12-27): at most 10 full ID numbers per reader per 10 minutes, one person per call. */
export const ID_REVEAL_POLICY = { max: 10, windowMs: 10 * 60_000 } as const;

const DEFAULT_JURISDICTION = 'IL';

/** MUT-2505: the employees as the setup page reads and writes them, and the apps' names for who manages them. */
export function setupPeopleRoutes(app: OpenAPIHono<AppEnv>, options: SetupPeopleOptions): void {
  const { store, pepper } = options;
  const service = new PeopleService({ store, vault: options.vault });

  const valuesOf = (e: { firstName: string; lastName: string; startOn: string; endOn: string | null }) => ({ firstName: e.firstName, lastName: e.lastName, startOn: e.startOn, endOn: e.endOn });
  const versionOf = (e: Parameters<typeof valuesOf>[0]) => setupVersion(pepper, valuesOf(e));
  const view = (e: ReturnType<typeof directoryEmployeeView>) => ({ id: e.id, firstName: e.firstName, lastName: e.lastName, idNumberLast4: e.idNumberLast4, startOn: e.startOn, endOn: e.endOn, status: e.status, version: versionOf(e) });
  const requestOf = (caller: SetupCaller, requestId: string | null): PeopleRequest => ({ actor: { organization: caller.organization, ...setupActor(caller, 'people') }, now: options.now(), requestId });
  const current = async (organization: SetupCaller['organization'], employeeId: string): Promise<DirectoryEmployeeRecord> => {
    const employee = await store.directory.get(organization.id, employeeId);
    if (!employee) throw new ApiError('NOT_FOUND', 'Not found');
    return employee;
  };

  app.openapi(R.employeesRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'people', 'read');
    const page = await service.list(requestOf(caller, c.get('requestId') ?? null), c.req.valid('query'));
    return c.json({ items: page.items.map(view), nextCursor: page.nextCursor, rights: caller.rights.people, mayRevealIdNumber: caller.rights.people.revealIdNumber }, 200);
  });

  app.openapi(R.addEmployeeRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'people', 'edit');
    await assertWritable(c, store, caller.organization, options.now());
    const body = c.req.valid('json');
    const request = requestOf(caller, c.get('requestId') ?? null);
    const { status, body: answer } = await setupWrite(
      c,
      { store, pepper, organizationId: profileId, uid: caller.person.claims.uid, operation: 'setup.employee.add', key: c.req.valid('header')['idempotency-key'], request: body, now: request.now },
      async () => {
        const made = await service.create(request, { ...body, jurisdiction: DEFAULT_JURISDICTION });
        return { status: 201, body: { id: made.id, version: versionOf(made), changed: Object.keys(body).sort() } };
      },
    );
    return c.json(answer, status as 201);
  });

  app.openapi(R.changeEmployeeRoute, async (c) => {
    const { provider, profileId, employeeId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'people', 'edit');
    await assertWritable(c, store, caller.organization, options.now());
    const body = c.req.valid('json');
    const headers = c.req.valid('header');
    const request = requestOf(caller, c.get('requestId') ?? null);
    const { status, body: answer } = await setupWrite(
      c,
      { store, pepper, organizationId: profileId, uid: caller.person.claims.uid, operation: 'setup.employee.change', key: headers['idempotency-key'], request: { employeeId, version: headers['if-match'], body }, now: request.now },
      async () => {
        const before = await current(caller.organization, employeeId);
        const seen = view(directoryEmployeeView(before, todayIn(caller.organization.timezone, request.now)));
        assertVersion(headers['if-match'], seen.version, { ...valuesOf(before), idNumberLast4: before.idNumberLast4 });
        const after = await service.update(request, employeeId, body);
        const was = valuesOf(before);
        const changed = Object.entries(valuesOf(after)).filter(([k, v]) => was[k as keyof typeof was] !== v).map(([k]) => k).sort();
        return { status: 200, body: { version: versionOf(after), changed } };
      },
    );
    return c.json(answer, status as 200);
  });

  // ---- Who manages employees there, as a connected app names them (Basel, 2026-12-28) -------------------------------

  const editorAudit = (organizationId: string, app: string, action: string, uid: string, requestId: string | null) =>
    store.audit.append({ organizationId, actorType: 'SYSTEM', actorId: null, action, entityType: 'setup_people_editor', entityId: null, metadata: { section: 'people', via: app, uid }, requestId });

  app.openapi(R.peopleEditorsRoute, async (c) => {
    const { provider, profileId } = c.req.valid('param');
    const { app: partner } = await setupEditorsApp(c, options, provider, profileId);
    return c.json({ uids: await store.businessSetup.listPeopleEditors(profileId, partner) }, 200);
  });

  app.openapi(R.addPeopleEditorRoute, async (c) => {
    const { provider, profileId, uid } = c.req.valid('param');
    const { app: partner } = await setupEditorsApp(c, options, provider, profileId);
    if (!(await store.businessSetup.listPeopleEditors(profileId, partner)).includes(uid)) {
      await store.businessSetup.addPeopleEditor({ organizationId: profileId, provider: partner, uid, at: options.now() });
      await editorAudit(profileId, partner, 'setup.people_editor.added', uid, c.get('requestId') ?? null);
    }
    return c.body(null, 204);
  });

  app.openapi(R.removePeopleEditorRoute, async (c) => {
    const { provider, profileId, uid } = c.req.valid('param');
    const { app: partner } = await setupEditorsApp(c, options, provider, profileId);
    if ((await store.businessSetup.listPeopleEditors(profileId, partner)).includes(uid)) {
      await store.businessSetup.removePeopleEditor({ organizationId: profileId, provider: partner, uid });
      await editorAudit(profileId, partner, 'setup.people_editor.removed', uid, c.get('requestId') ?? null);
    }
    return c.body(null, 204);
  });

  app.openapi(R.employeeIdNumberRoute, async (c) => {
    const { provider, profileId, employeeId } = c.req.valid('param');
    const caller = await setupCaller(c, options, provider, profileId);
    assertMay(caller, 'people', 'revealIdNumber');
    const now = options.now();
    assertConfirmed(caller, now);
    const budget = await options.revealLimiter.check(`setup-id-reveal:${caller.person.claims.uid}`, now);
    if (!budget.allowed) {
      c.header('Retry-After', String(budget.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many ID numbers; try again in a few minutes', { retryAfterSeconds: budget.retryAfterSeconds });
    }
    const employee = await current(caller.organization, employeeId);
    const idNumber = options.vault.open(employee.idNumberSealed)?.value ?? null;
    // Every read is recorded, never the number.
    await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: caller.person.userId, action: 'setup.employee.id_revealed', entityType: 'employee', entityId: employeeId, metadata: { section: 'people', via: caller.provider, uid: caller.person.claims.uid }, requestId: c.get('requestId') ?? null });
    c.header('Cache-Control', 'no-store');
    return c.json({ idNumber }, 200);
  });
}
