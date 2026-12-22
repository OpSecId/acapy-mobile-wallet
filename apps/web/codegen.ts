import {addTypenameSelectionDocumentTransform, type ClientPresetConfig} from '@graphql-codegen/client-preset';
import type {CodegenConfig} from '@graphql-codegen/cli';

const config: CodegenConfig = {
  schema: '../server/schema.graphql',
  documents: ['src/**/*.{ts,tsx}', '!src/gql/**'],
  ignoreNoDocuments: false,
  generates: {
    './src/gql/': {
      preset: 'client',
      presetConfig: {
        // Writes persisted-documents.json (hash -> operation text) for the
        // server, and puts each operation's hash on its document as __meta__.
        persistedDocuments: true,
        fragmentMasking: false
      } satisfies ClientPresetConfig,
      config: {
        scalars: {DateTime: 'string'},
        enumsAsTypes: true,
        useTypeImports: true
      },
      // Apollo's cache adds __typename to every selection before sending, so
      // the persisted documents must include it too or the hashes differ.
      documentTransforms: [addTypenameSelectionDocumentTransform]
    }
  }
};

export default config;
