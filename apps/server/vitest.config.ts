import {defineConfig} from 'vitest/config';

/**
 * Load the GraphQL server packages through Vitest's resolver, like our own
 * code. Otherwise they get a different copy of "graphql" than the schema,
 * Yoga's `instanceof GraphQLError` check fails, and every resolver error is
 * masked as INTERNAL_SERVER_ERROR in tests only.
 */
export const serverDeps = {
  deps: {
    inline: ['graphql-yoga', /@graphql-yoga\//, /@graphql-tools\//, /@envelop\//, /@pothos\//]
  }
};

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Needs a running agent: run with "pnpm test:integration".
    exclude: ['test/integration/**'],
    server: serverDeps
  }
});
