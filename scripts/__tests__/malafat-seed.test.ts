// @vitest-environment node
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

/** MUT-2662: on a seeded database the firm's create answers 409 (its slug is taken) before the bind is reached. */
describe('qa/stubs/malafat-seed.mjs run a second time', () => {
  it('says the database is seeded and exits 0, writing nothing more', async () => {
    const asked: string[] = [];
    const server = createServer((req, res) => {
      asked.push(`${req.method} ${req.url}`);
      res.writeHead(409, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'CONFLICT', message: 'Already in use' } }));
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    try {
      const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const { stdout } = await promisify(execFile)(process.execPath, ['qa/stubs/malafat-seed.mjs', '--api', api]);
      expect(stdout).toContain('this database is seeded');
      expect(asked).toEqual(['POST /admin/v1/users', 'POST /admin/v1/organizations']);
    } finally {
      server.close();
    }
  });
});
