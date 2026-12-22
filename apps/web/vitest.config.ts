import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    server: {
      deps: {
        // One copy of "graphql" for the server under test and its schema; see
        // apps/server/vitest.config.ts.
        inline: ['graphql-yoga', /@graphql-yoga\//, /@graphql-tools\//, /@envelop\//, /@pothos\//]
      }
    }
  }
});
