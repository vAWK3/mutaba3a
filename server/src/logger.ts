import pino, { type DestinationStream, type Logger } from 'pino';

/**
 * Structured JSON logs to stdout (12-factor). Cloud Logging ingests them as-is.
 *
 * `redact` is the only place credential hygiene is enforced for logs. pino's
 * `*.x` wildcard matches exactly one level, so every sensitive key is spelled
 * out at depths 0–3 (deeper than any object this service logs); the request
 * cookie and response Set-Cookie headers are named explicitly. TD-039: pinned
 * by `__tests__/logger.test.ts`.
 */
const SENSITIVE_KEYS = [
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  'token',
  'secret',
  'apiKey',
  'key',
  'x-admin-token',
  'sessionToken',
  'stripe-signature',
  'x-job-token',
  // MUT-434 (D16): names that can only mean an OAuth credential. Not bare `code` or `state`: billing logs a Stripe error
  // `code`; the OAuth routes never log a body or a query string, so a code or state never reaches a logger at all.
  'code_verifier',
  'access_token',
  'refresh_token',
  'client_secret',
  'authorization_code',
  // MUT-992 (ADR-396 d5): an employee's personal data never reaches a log, whatever logs it by mistake: names, ID or
  // passport numbers (and MUT-997's candidate numbers), and file names (a scan of an ID card is often named after its owner).
  'idNumber',
  'candidates',
  'firstName',
  'lastName',
  'filename',
  // MUT-1606 (ADR-488 d5): the printed account's transfer details never reach a log, whatever logs them by mistake.
  'accountNumber',
  'iban',
  'holderName',
  'branchCode',
  'transferAccount',
  // MUT-2431 (ADR-780): an employee's hours and leave, and the body that carries them: the days nobody accounts for are sick
  // days. `days` and `minutes` are ordinary words elsewhere, so they are covered by `employees`, `perDay` and `figures`.
  'employees',
  'figures',
  'earlier',
  'figuresSealed',
  'perDay',
  'overtimeMinutes',
  'vacationDays',
  'vacationLeft',
  'sickDays',
  'sickLeft',
  'sickPeriods',
  'unpaidLeaveDays',
  'otherLeaveDays',
  'paidHolidayDays',
];
const MAX_DEPTH = 3;

function segment(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `["${key}"]`;
}

export function redactPaths(): string[] {
  const paths: string[] = [];
  for (const key of SENSITIVE_KEYS) {
    for (let depth = 0; depth <= MAX_DEPTH; depth++) {
      const prefix = Array.from({ length: depth }, () => '*').join('.');
      const seg = segment(key);
      paths.push(prefix ? `${prefix}${seg}` : seg.startsWith('.') ? seg.slice(1) : seg);
    }
  }
  return paths;
}

export function createLogger(level: string, destination?: DestinationStream): Logger {
  const options = {
    level,
    redact: { paths: redactPaths(), censor: '[redacted]' },
    base: { service: 'mutaba3a-api' },
  };
  return destination ? pino(options, destination) : pino(options);
}

export type { Logger };
