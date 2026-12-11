import type { PrismaClient } from '@prisma/client';

/**
 * MUTABA3A-API-4 (2026-12-09): Postgres closed an idle pooled connection and the next requests on it failed
 * with P1017 ("Server has closed the connection") until Prisma dropped it: four 500s in five seconds, then
 * nothing. A read can be asked again on a fresh connection, so it is retried once.
 */
export const CLOSED_CONNECTION_CODE = 'P1017';

/** One pause lets the pool discard the dead connection before the retry takes a live one. */
export const RETRY_DELAY_MS = 50;

/**
 * Only reads. A write that fails with P1017 may have committed before the connection closed, so asking
 * again could apply it twice; its caller sees the error, as before.
 */
export const READ_OPERATIONS: readonly string[] = ['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy'];

interface ReadCall {
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<unknown>;
}

const isClosedConnection = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'PrismaClientKnownRequestError' && (error as { code?: unknown }).code === CLOSED_CONNECTION_CODE;

const pause = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

/** One retry of a read after P1017; the second error, if any, is thrown as it is. */
export async function retryReadOnClosedConnection({ operation, args, query }: ReadCall, options: { delayMs?: number } = {}): Promise<unknown> {
  try {
    return await query(args);
  } catch (error) {
    if (!READ_OPERATIONS.includes(operation) || !isClosedConnection(error)) throw error;
    await pause(options.delayMs ?? RETRY_DELAY_MS);
    return query(args);
  }
}

/**
 * The client with that retry on every model's reads. A read inside an interactive transaction is retried
 * too, but its transaction died with the connection, so that second attempt fails and the error still surfaces.
 */
export function withReadRetry(client: PrismaClient): PrismaClient {
  const extended = client.$extends({
    query: { $allModels: { $allOperations: ({ operation, args, query }) => retryReadOnClosedConnection({ operation, args, query }) } },
  });
  return extended as unknown as PrismaClient;
}
