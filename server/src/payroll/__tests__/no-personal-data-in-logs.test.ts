import { describe, expect, it } from 'vitest';
import { createLogger, redactPaths } from '../../logger.js';
import { scrubEvent } from '../../observability/sentry-scrub.js';

/**
 * MUT-992 AC4 (ADR-396 d5): an employee's names, ID or passport number, candidate numbers and file names never reach a
 * log line, at any depth the service logs, and Sentry never receives a payroll request's body.
 */
const PII_KEYS = ['idNumber', 'candidates', 'firstName', 'lastName', 'filename'];

describe('payroll personal data in logs', () => {
  it.each(PII_KEYS)('redactPaths() names %s at depths 0 to 3', (key) => {
    const paths = redactPaths();
    expect(paths).toContain(key);
    expect(paths).toContain(`*.${key}`);
    expect(paths).toContain(`*.*.${key}`);
    expect(paths).toContain(`*.*.*.${key}`);
  });

  it('a logged payroll body carries none of it', () => {
    const lines: string[] = [];
    const logger = createLogger('trace', { write: (line: string) => void lines.push(line) });
    logger.warn({ request: { body: { firstName: 'Lina', lastName: 'Khoury', idNumber: '123456782', candidates: ['039337423'] }, file: { filename: 'teudat-zehut-lina.pdf' } }, employeeId: 'e1' }, 'payroll write failed');
    expect(lines).toHaveLength(1);
    for (const secret of ['Lina', 'Khoury', '123456782', '039337423', 'teudat-zehut']) expect(lines[0]).not.toContain(secret);
    expect(lines[0]).toContain('"employeeId":"e1"');
  });

  it('Sentry drops a payroll request body and keeps the path without its query', () => {
    const event = scrubEvent({ request: { url: 'https://api.example.test/v1/profiles/p/payroll/employees?x=1', method: 'POST', data: { firstName: 'Lina', idNumber: '123456782' } } } as never, 'server' as never);
    const text = JSON.stringify(event);
    expect(text).not.toContain('Lina');
    expect(text).not.toContain('123456782');
    expect(text).toContain('/v1/profiles/p/payroll/employees');
    expect(text).not.toContain('x=1');
  });
});
