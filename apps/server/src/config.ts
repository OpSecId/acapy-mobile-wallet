import {fileURLToPath} from 'node:url';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if(!value) {
    throw new Error(`${name} is not set. For local development, run "pnpm setup:env" to create .env.`);
  }
  return value;
}

/** Server settings, from CLOUD_WALLET_* environment variables. */
export function loadConfig() {
  const origin = process.env.CLOUD_WALLET_ORIGIN ?? 'http://localhost:5173';
  return {
    host: process.env.CLOUD_WALLET_HOST ?? '127.0.0.1',
    port: Number(process.env.CLOUD_WALLET_PORT ?? 4000),
    persistedDocumentsPath: process.env.CLOUD_WALLET_PERSISTED_DOCUMENTS ??
      `${SERVER_DIR}../web/src/gql/persisted-documents.json`,
    store: {
      uri: process.env.CLOUD_WALLET_STORE_URI ?? `sqlite://${SERVER_DIR}data/wallet.db`,
      key: required('CLOUD_WALLET_STORE_KEY')
    },
    auth: {
      rpId: process.env.CLOUD_WALLET_RP_ID ?? new URL(origin).hostname,
      rpName: process.env.CLOUD_WALLET_RP_NAME ?? 'ACA-Py Cloud Wallet',
      origin,
      sessionTtlMs: Number(process.env.CLOUD_WALLET_SESSION_TTL_DAYS ?? 30) * 24 * 60 * 60 * 1000,
      ceremonyTtlMs: 5 * 60 * 1000
    },
    acapy: {
      adminUrl: process.env.CLOUD_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020',
      adminApiKey: required('CLOUD_WALLET_ACAPY_ADMIN_API_KEY'),
      walletLabel: process.env.CLOUD_WALLET_WALLET_LABEL ?? 'ACA-Py Cloud Wallet'
    },
    webhooks: {
      secret: required('CLOUD_WALLET_WEBHOOK_SECRET'),
      baseUrl: process.env.CLOUD_WALLET_WEBHOOK_BASE_URL ?? 'http://host.docker.internal:4000'
    },
    secureCookies: origin.startsWith('https://')
  };
}

export type Config = ReturnType<typeof loadConfig>;
