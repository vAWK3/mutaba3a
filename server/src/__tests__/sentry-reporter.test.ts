import { addBreadcrumb } from '@sentry/node-core/light';
import { Prisma } from '@prisma/client';
import { ApiError, signingFailureCause } from '../errors.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOOP_REPORTER, runScript, SHUTDOWN_FLUSH_TIMEOUT_MS, shutdownAndFlush, type ErrorReporter } from '../observability/reporter.js';
import {
  apiRelease,
  createScriptReporter,
  createSentryReporter,
  SENTRY_INTEGRATIONS,
  serverPackageVersion,
  type SentryTransportFactory,
} from '../observability/sentry-node.js';

const DSN = 'https://publickey@o1.ingest.de.sentry.io/42';

/** A transport that keeps every event the SDK would have sent. */
function capturing(): { events: Array<Record<string, any>>; transport: SentryTransportFactory } { // eslint-disable-line @typescript-eslint/no-explicit-any
  const events: Array<Record<string, any>> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    events,
    transport: () => ({
      send: async (envelope) => {
        for (const [header, item] of envelope[1]) if (header.type === 'event') events.push(item as Record<string, unknown>);
        return {};
      },
      flush: async () => true,
    }),
  };
}

function reporterWith(transport: SentryTransportFactory): ErrorReporter {
  return createSentryReporter({ dsn: DSN, environment: 'production', release: 'mutaba3a-api@0.4.1+abc1234', transport });
}

afterEach(() => vi.restoreAllMocks());

describe('createSentryReporter (MUT-148)', () => {
  it('is the no-op reporter when no DSN is configured, so dev, tests and CI send nothing', () => {
    expect(createSentryReporter({ dsn: undefined, environment: 'test', release: 'r' })).toBe(NOOP_REPORTER);
    expect(NOOP_REPORTER.enabled).toBe(false);
  });

  it('sends an event carrying request_id, route, release, environment and surface', async () => {
    const sink = capturing();
    const reporter = reporterWith(sink.transport);
    reporter.captureException(new Error('insert failed'), { requestId: 'req_91c2', route: '/v1/income/:id' });
    await reporter.flush(1000);
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]).toMatchObject({
      release: 'mutaba3a-api@0.4.1+abc1234',
      environment: 'production',
      tags: { surface: 'api', request_id: 'req_91c2', route: '/v1/income/:id' },
      exception: { values: [{ type: 'Error', value: 'insert failed' }] },
    });
  });

  describe('a Prisma error (MUTABA3A-API-4: Sentry showed an empty message and no code)', () => {
    const prismaError = (code: string, message: string) => new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: '6.19.3' });

    it('carries its code and reason in the message, though Prisma starts its message with a blank line', async () => {
      const sink = capturing();
      const reporter = reporterWith(sink.transport);
      reporter.captureException(prismaError('P1017', '\nInvalid `prisma.session.findUnique()` invocation:\n\n\nServer has closed the connection.'));
      await reporter.flush(1000);
      const exception = sink.events[0]?.exception.values[0];
      expect(exception.type).toBe('PrismaClientKnownRequestError');
      expect(exception.value).toBe('P1017: Server has closed the connection.');
    });

    it('groups by code, so a dropped connection never joins an unrelated Prisma failure', async () => {
      const sink = capturing();
      const reporter = reporterWith(sink.transport);
      reporter.captureException(prismaError('P1017', 'Server has closed the connection.'));
      reporter.captureException(prismaError('P2002', 'Unique constraint failed on the fields: (`email`)'));
      await reporter.flush(1000);
      // The SDK finishes events asynchronously, so they can reach the transport in either order (MUT-1254).
      expect(sink.events.map((e) => (e.fingerprint as string[]).join('|')).sort()).toEqual(['PrismaClientKnownRequestError|P1017', 'PrismaClientKnownRequestError|P2002']);
    });

    it('keeps the original stack frames', async () => {
      const sink = capturing();
      const reporter = reporterWith(sink.transport);
      reporter.captureException(prismaError('P1017', 'Server has closed the connection.'));
      await reporter.flush(1000);
      expect(sink.events[0]?.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0);
    });

    it('leaves an error that is not a Prisma request error as it was', async () => {
      const sink = capturing();
      const reporter = reporterWith(sink.transport);
      reporter.captureException(new Error('insert failed'));
      await reporter.flush(1000);
      expect(sink.events[0]?.exception.values[0].value).toBe('insert failed');
      expect(sink.events[0]?.fingerprint).toBeUndefined();
    });
  });

  it('names the server mutaba3a-api, never the machine (post-roll runs on the operator laptop)', async () => {
    const sink = capturing();
    const reporter = reporterWith(sink.transport);
    reporter.captureException(new Error('x'));
    await reporter.flush(1000);
    expect(sink.events[0]?.server_name).toBe('mutaba3a-api');
  });

  it('runs the contract scrubber on every event before it leaves', async () => {
    const sink = capturing();
    const reporter = reporterWith(sink.transport);
    reporter.captureException(new Error('lookup failed email=owner@example.test'));
    await reporter.flush(1000);
    expect(sink.events[0]?.exception.values[0].value).toBe('lookup failed email=[Filtered]');
  });

  it('drops the errors the api surface ignores', async () => {
    const sink = capturing();
    const reporter = reporterWith(sink.transport);
    const aborted = new Error('This operation was aborted');
    aborted.name = 'AbortError';
    reporter.captureException(aborted);
    await reporter.flush(1000);
    expect(sink.events).toHaveLength(0);
  });

  it('sends no console breadcrumbs', async () => {
    const sink = capturing();
    const reporter = reporterWith(sink.transport);
    addBreadcrumb({ category: 'console', message: 'name: John Smith' });
    reporter.captureException(new Error('x'));
    await reporter.flush(1000);
    expect(JSON.stringify(sink.events[0]?.breadcrumbs ?? [])).not.toContain('John Smith');
  });

  it('installs only the integrations the contract allows, with no http, console or local-variable capture', () => {
    expect(SENTRY_INTEGRATIONS.map((integration) => integration.name).sort()).toEqual(
      ['Context', 'ContextLines', 'Dedupe', 'EventFilters', 'FunctionToString', 'LinkedErrors', 'OnUncaughtException', 'OnUnhandledRejection'].sort(),
    );
  });
});

describe('createScriptReporter (pre-roll and post-roll, run by deploy.sh on the operator machine)', () => {
  it('sends nothing without SENTRY_DSN', () => {
    expect(createScriptReporter({})).toBe(NOOP_REPORTER);
  });

  it('refuses a DSN outside the EU region, like the server config', () => {
    expect(() => createScriptReporter({ SENTRY_DSN: 'https://k@o1.ingest.us.sentry.io/2' })).toThrow(/SENTRY_DSN/);
  });

  it('files events under the release and environment deploy.sh passes', async () => {
    const sink = capturing();
    const reporter = createScriptReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'production', SERVICE_VERSION: '5119667b' }, sink.transport);
    reporter.captureException(new Error('backfill failed'));
    await reporter.flush(1000);
    expect(sink.events[0]).toMatchObject({ environment: 'production', release: `mutaba3a-api@${serverPackageVersion()}+5119667b` });
  });

  // ADR-236: release-only error reports
  it('sends nothing outside production, even with a DSN', () => {
    expect(createScriptReporter({ SENTRY_DSN: DSN })).toBe(NOOP_REPORTER);
    expect(createScriptReporter({ SENTRY_DSN: DSN, NODE_ENV: 'development' })).toBe(NOOP_REPORTER);
    expect(createScriptReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'staging' })).toBe(NOOP_REPORTER);
  });

  it('sends nothing in production with SENTRY_ENABLED=false, and sends anywhere with true', () => {
    expect(createScriptReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'production', SENTRY_ENABLED: 'false' })).toBe(NOOP_REPORTER);
    expect(createScriptReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'development', SENTRY_ENABLED: 'true' }, capturing().transport).enabled).toBe(true);
  });

  it('refuses a SENTRY_ENABLED that is not true or false', () => {
    expect(() => createScriptReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'production', SENTRY_ENABLED: 'yes' })).toThrow(/SENTRY_ENABLED/);
  });
});

describe('apiRelease', () => {
  it('joins the server package version and the deployed git SHA', () => {
    expect(apiRelease('0.4.1', '5119667b')).toBe('mutaba3a-api@0.4.1+5119667b');
  });
});

describe('shutdownAndFlush (MUT-148 AC6)', () => {
  it('stops taking requests, disconnects, then waits for pending reports before exiting', async () => {
    const order: string[] = [];
    const reporter: ErrorReporter = {
      enabled: true,
      captureException: () => undefined,
      captureMessage: () => undefined,
      flush: async (timeoutMs) => {
        order.push(`flush ${timeoutMs}`);
        return true;
      },
    };
    await shutdownAndFlush({
      stopAccepting: () => void order.push('close'),
      disconnect: async () => void order.push('disconnect'),
      reporter,
      exit: (code) => void order.push(`exit ${code}`),
    });
    expect(order).toEqual(['close', 'disconnect', `flush ${SHUTDOWN_FLUSH_TIMEOUT_MS}`, 'exit 0']);
  });

  it('still flushes and exits when the database disconnect fails', async () => {
    const order: string[] = [];
    const reporter: ErrorReporter = { enabled: true, captureException: () => undefined, captureMessage: () => undefined, flush: async () => (order.push('flush'), false) };
    await shutdownAndFlush({
      stopAccepting: () => undefined,
      disconnect: async () => {
        throw new Error('already closed');
      },
      reporter,
      exit: (code) => void order.push(`exit ${code}`),
      logError: (message) => void order.push(String(message)),
    });
    expect(order).toEqual(['shutdown: disconnect failed', 'flush', 'exit 0']);
  });
});

describe('runScript (MUT-148: post-roll and pre-roll report their crashes)', () => {
  const fake = () => {
    const captured: unknown[] = [];
    const reporter: ErrorReporter = {
      enabled: true,
      captureException: (error) => void captured.push(error),
      captureMessage: () => undefined,
      flush: vi.fn(async () => true),
    };
    return { captured, reporter };
  };

  it('reports a crash, flushes, and leaves exit code 1', async () => {
    const { captured, reporter } = fake();
    const failure = new Error('backfill failed');
    const exit: { code?: number } = {};
    const lines: unknown[][] = [];
    await runScript('post-roll', reporter, async () => {
      throw failure;
    }, { setExitCode: (code) => (exit.code = code), logError: (...args) => void lines.push(args) });
    expect(captured).toEqual([failure]);
    expect(reporter.flush).toHaveBeenCalledOnce();
    expect(exit.code).toBe(1);
    expect(lines[0]?.[0]).toBe('post-roll: failed');
  });

  it('reports nothing and keeps the exit code when the script succeeds', async () => {
    const { captured, reporter } = fake();
    const exit: { code?: number } = {};
    await runScript('pre-roll', reporter, async () => undefined, { setExitCode: (code) => (exit.code = code), logError: () => undefined });
    expect(captured).toEqual([]);
    expect(exit.code).toBeUndefined();
    expect(reporter.flush).toHaveBeenCalledOnce();
  });
});

describe('a signing failure (MUT-863)', () => {
  it('groups by code, stage and cause code, and sends the cause as a chained exception without the provider text', async () => {
    const { events, transport } = capturing();
    const reporter = reporterWith(transport);
    const provider = Object.assign(new Error('Cloud KMS refused: client name=Acme Ltd'), { code: 14 });
    for (const error of [provider, new Error('The time-stamp authority answered 502')]) {
      reporter.captureException(new ApiError('SIGNING_UNAVAILABLE', 'The document could not be signed', undefined, { cause: signingFailureCause(error) }));
    }
    await reporter.flush(2000);
    // MUT-1254: the SDK finishes each event's processors (context lines read files) asynchronously, so two events
    // captured back to back can reach the transport in either order. Compare them as a set, keyed by fingerprint.
    const fingerprints = events.map((event) => (event.fingerprint as string[]).join('|')).sort();
    expect(fingerprints).toEqual(['SIGNING_UNAVAILABLE|kms|14', 'SIGNING_UNAVAILABLE|timestamp|Error']);
    const kms = events.find((event) => (event.fingerprint as string[])[1] === 'kms')!;
    const values = kms.exception.values as Array<{ type: string; value: string }>;
    expect(values.map((value) => value.type)).toEqual(['SigningFailureCause', 'ApiError']);
    // Source-context lines of this test file carry the string; what the provider said is in the values only.
    expect(JSON.stringify(values.map((value) => value.value))).not.toMatch(/Acme|name=|refused/);
  });
});
