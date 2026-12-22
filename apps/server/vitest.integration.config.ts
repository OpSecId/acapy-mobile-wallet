import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';
import {serverDeps} from './vitest.config';

// The dev agent's settings, from the .env that "pnpm setup:env" writes.
const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
if(existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.test.ts'],
    testTimeout: 30_000,
    server: serverDeps
  }
});
