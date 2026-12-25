import { defineConfig } from 'vitest/config';

/**
 * Timezone is pinned for the same reason as the frontend suite (MUT-17):
 * date-sensitive ledger rules must not depend on the developer's machine.
 */
const TZ = process.env.TZ || 'Asia/Jerusalem';

export default defineConfig({
  test: {
    environment: 'node',
    // Two statement suites start the app 500 times in one process, and @hono/zod-openapi's registry keeps every start
    // (about 8 MB each and growing with the API). Node's default heap, about 4 GB, stopped being enough on 2026-12-25.
    execArgv: ['--max-old-space-size=7168'],
    include: ['src/**/*.{test,spec}.ts'],
    env: { TZ },
    // MUT-2651: suites make bare firms as fixtures; the owner tests ask for the guard themselves.
    setupFiles: ['src/test/bare-firm-fixtures.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/scripts/**', 'src/index.ts', 'src/test/**'],
    },
  },
});
