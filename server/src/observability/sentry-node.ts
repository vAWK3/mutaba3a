import { readFileSync } from 'node:fs';
import * as Sentry from '@sentry/node-core/light';
import { SENTRY_EU_DSN } from '../config.js';
import { ApiError, SigningFailureCause } from '../errors.js';
import { NOOP_REPORTER, type ErrorReporter } from './reporter.js';
import { SENTRY_RULES } from './sentry-rules.js';
import { scrubEvent } from './sentry-scrub.js';
import { parseTelemetryFlag, SENTRY_ENABLED_FLAG, serverSentryEnabled } from './telemetry-gate.js';

/**
 * The only file that imports the Sentry SDK (ADR-091, MUT-148). `@sentry/node-core/light` runs without
 * OpenTelemetry (D2): errors only, no tracing, no auto-instrumentation.
 */
export type SentryTransportFactory = NonNullable<Parameters<typeof Sentry.init>[0]>['transport'];

export interface SentryReporterOptions {
  /** Unset = the no-op reporter: dev, tests and CI send nothing. Callers pass it only when `serverSentryEnabled` (ADR-236). */
  dsn: string | undefined;
  environment: string;
  release: string;
  /** Tests capture events here instead of sending them. */
  transport?: SentryTransportFactory;
}

const SURFACE = 'api';
/** A fixed name: the SDK would otherwise send the host name, which on an operator's laptop is a person's. */
const SERVER_NAME = 'mutaba3a-api';

/**
 * Default integrations are off (they include http, console and local-variable capture). An unhandled
 * rejection still ends the process, as Node 22 does without Sentry, once its event is sent ('strict').
 */
export const SENTRY_INTEGRATIONS = [
  Sentry.eventFiltersIntegration(),
  Sentry.functionToStringIntegration(),
  Sentry.linkedErrorsIntegration(),
  Sentry.dedupeIntegration(),
  Sentry.contextLinesIntegration(),
  Sentry.nodeContextIntegration(),
  Sentry.onUncaughtExceptionIntegration(),
  Sentry.onUnhandledRejectionIntegration({ mode: 'strict' }),
];

/** `mutaba3a-api@<package version>+<git SHA>`, so an event matches the deployed image and its pino lines. */
export const apiRelease = (packageVersion: string, serviceVersion: string) => `mutaba3a-api@${packageVersion}+${serviceVersion}`;

/** The server's package.json version: `dist/observability` and `src/observability` both sit two levels below it. */
export function serverPackageVersion(): string {
  const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  return (JSON.parse(raw) as { version: string }).version;
}

/**
 * The reporter for the operator scripts deploy.sh runs through the proxy (pre-roll, post-roll). They read
 * no full Config, so the DSN gets the server config's EU-region check here.
 */
export function createScriptReporter(env: NodeJS.ProcessEnv = process.env, transport?: SentryTransportFactory): ErrorReporter {
  const dsn = env.SENTRY_DSN;
  if (dsn !== undefined && !SENTRY_EU_DSN.test(dsn)) throw new Error('SENTRY_DSN must be an https DSN on the EU region (ingest.de.sentry.io)');
  const environment = env.SENTRY_ENVIRONMENT ?? env.NODE_ENV ?? 'development';
  // ADR-236: deploy.sh files these under SENTRY_ENVIRONMENT=production; anywhere else they send nothing unless forced
  const enabled = serverSentryEnabled({ runtimeEnv: environment, flag: parseTelemetryFlag(SENTRY_ENABLED_FLAG, env[SENTRY_ENABLED_FLAG]), dsn });
  return createSentryReporter({
    dsn: enabled ? dsn : undefined,
    environment,
    release: apiRelease(serverPackageVersion(), env.SERVICE_VERSION ?? '0.0.0-dev'),
    ...(transport ? { transport } : {}),
  });
}

const PRISMA_CODE = /^P\d{4}$/;
const MAX_PRISMA_REASON = 300;

/**
 * MUTABA3A-API-4: Prisma's message starts with a blank line, and the scrubber keeps only an exception's first
 * line (ADR-091), so Sentry showed an empty message and never the `code`. The copy leads with
 * `<code>: <reason>`: the last line of a minimal-format message, which names the failure and never the query input
 * (`serverPrismaErrorFormat`). It keeps the original's type and stack.
 */
function prismaRequestFailure(error: unknown): { error: Error; type: string; code: string } | undefined {
  if (!(error instanceof Error) || error.name !== 'PrismaClientKnownRequestError') return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code !== 'string' || !PRISMA_CODE.test(code)) return undefined;
  const reason = error.message.split('\n').map((line) => line.trim()).filter(Boolean).pop()?.slice(0, MAX_PRISMA_REASON);
  // A real Error: the SDK reads the stack of an Error, not of an object that only inherits from one.
  const copy = new Error(reason ? `${code}: ${reason}` : code);
  copy.name = error.name;
  if (error.stack) copy.stack = error.stack;
  return { error: copy, type: error.name, code };
}

export function createSentryReporter(options: SentryReporterOptions): ErrorReporter {
  if (!options.dsn) return NOOP_REPORTER;
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    serverName: SERVER_NAME,
    sendDefaultPii: SENTRY_RULES.sdk.sendDefaultPii,
    sampleRate: SENTRY_RULES.sdk.sampleRate,
    tracesSampleRate: SENTRY_RULES.sdk.tracesSampleRate,
    includeLocalVariables: SENTRY_RULES.sdk.includeLocalVariables,
    defaultIntegrations: false,
    integrations: SENTRY_INTEGRATIONS,
    initialScope: { tags: { surface: SURFACE } },
    beforeBreadcrumb: (breadcrumb) => (breadcrumb.category === 'console' ? null : breadcrumb),
    beforeSend: (event) => scrubEvent(event, SURFACE),
    ...(options.transport ? { transport: options.transport } : {}),
  });
  return {
    enabled: true,
    captureException: (error, context = {}) => {
      const tags = {
        ...(context.requestId ? { request_id: context.requestId } : {}),
        ...(context.route ? { route: context.route } : {}),
      };
      // MUT-863: a signing failure groups by where it failed (KMS, time-stamp, certificate), not by the one 503 message.
      const cause = error instanceof ApiError && error.cause instanceof SigningFailureCause ? error.cause : undefined;
      const prisma = prismaRequestFailure(error);
      if (prisma) {
        // MUTABA3A-API-4: group by Prisma's code (P1017 is a dropped connection, P2002 a duplicate), not by the one type name.
        Sentry.captureException(prisma.error, { tags, fingerprint: [prisma.type, prisma.code] });
        return;
      }
      Sentry.captureException(error, { tags, ...(cause && error instanceof ApiError ? { fingerprint: [error.code, cause.stage, cause.code] } : {}) });
    },
    captureMessage: (level, message, tags = {}) => {
      Sentry.captureMessage(message, { level, tags });
    },
    flush: (timeoutMs) => Sentry.flush(timeoutMs),
  };
}
