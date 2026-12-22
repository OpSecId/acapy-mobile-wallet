import {fileURLToPath} from 'node:url';

const DEFAULT_MANIFEST = fileURLToPath(new URL('../../web/src/gql/persisted-documents.json', import.meta.url));

/** Server settings, from CLOUD_WALLET_* environment variables. */
export const config = {
  host: process.env.CLOUD_WALLET_HOST ?? '127.0.0.1',
  port: Number(process.env.CLOUD_WALLET_PORT ?? 4000),
  persistedDocumentsPath: process.env.CLOUD_WALLET_PERSISTED_DOCUMENTS ?? DEFAULT_MANIFEST
};
