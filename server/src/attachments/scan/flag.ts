import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * MUT-56: the whole malware scan sits behind `ATTACHMENT_SCAN` (default off). Off, a file is served as before the scan existed
 * and the API never reports `scanStatus`, so the portal shows Download. The flag is per app, so it travels with the request:
 * the serializers (which have no request in hand) read it from here.
 */
const scanContext = new AsyncLocalStorage<{ enabled: boolean }>();

export const runWithScanFlag = <T>(enabled: boolean, run: () => T): T => scanContext.run({ enabled }, run);

/** True outside a request too (a store or a test serializing on its own): the field is reported when the record has it. */
export const scanReporting = (): boolean => scanContext.getStore()?.enabled ?? true;
