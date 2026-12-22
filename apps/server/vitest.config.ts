import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    server: {
      deps: {
        // Load the GraphQL server packages through Vitest's resolver, like our
        // own code. Otherwise they get a different copy of "graphql" than the
        // schema, Yoga's `instanceof GraphQLError` check fails, and every
        // resolver error is masked as INTERNAL_SERVER_ERROR in tests only.
        inline: ['graphql-yoga', /@graphql-yoga\//, /@graphql-tools\//, /@envelop\//, /@pothos\//]
      }
    }
  }
});
