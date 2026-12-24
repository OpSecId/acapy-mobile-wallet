import {fileURLToPath} from 'node:url';
import {REGISTRATION_MODES, type RegistrationMode} from './auth/AuthService';
import {deriveVapidKeys, vapidSubject} from './push/vapid';
import {accountVerificationConfig} from './accountVerification/config';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if(!value) {
    throw new Error(`${name} is not set. For local development, run "pnpm setup:env" to create .env.`);
  }
  return value;
}

function registrationMode(): RegistrationMode {
  const value = (process.env.MOBILE_WALLET_REGISTRATION ?? 'open') as RegistrationMode;
  if(!REGISTRATION_MODES.includes(value)) {
    throw new Error(`MOBILE_WALLET_REGISTRATION must be ${REGISTRATION_MODES.join(', ')}; it is "${value}".`);
  }
  return value;
}

function trustedProxies(): number {
  const value = Number(process.env.MOBILE_WALLET_TRUSTED_PROXIES ?? 0);
  if(!Number.isInteger(value) || value < 0) {
    throw new Error('MOBILE_WALLET_TRUSTED_PROXIES must be a whole number: how many proxies are in front of the server.');
  }
  return value;
}

function shortLinkTtlMs(): number {
  const hours = Number(process.env.MOBILE_WALLET_SHORT_LINK_TTL_HOURS ?? 24);
  if(!Number.isFinite(hours) || hours <= 0) {
    throw new Error('MOBILE_WALLET_SHORT_LINK_TTL_HOURS must be a positive number of hours.');
  }
  return hours * 60 * 60 * 1000;
}

/** Server settings, from MOBILE_WALLET_* environment variables. */
export function loadConfig() {
  const origin = process.env.MOBILE_WALLET_ORIGIN ?? 'http://localhost:5173';
  const webhookSecret = required('MOBILE_WALLET_WEBHOOK_SECRET');
  return {
    host: process.env.MOBILE_WALLET_HOST ?? '127.0.0.1',
    port: Number(process.env.MOBILE_WALLET_PORT ?? 4000),
    persistedDocumentsPath: process.env.MOBILE_WALLET_PERSISTED_DOCUMENTS ??
      `${SERVER_DIR}../web/src/gql/persisted-documents.json`,
    store: {
      uri: process.env.MOBILE_WALLET_STORE_URI ?? `sqlite://${SERVER_DIR}data/wallet.db`,
      key: required('MOBILE_WALLET_STORE_KEY')
    },
    auth: {
      rpId: process.env.MOBILE_WALLET_RP_ID ?? new URL(origin).hostname,
      rpName: process.env.MOBILE_WALLET_RP_NAME ?? 'ACA-Py Mobile Wallet',
      origin,
      sessionTtlMs: Number(process.env.MOBILE_WALLET_SESSION_TTL_DAYS ?? 30) * 24 * 60 * 60 * 1000,
      ceremonyTtlMs: 5 * 60 * 1000
    },
    acapy: {
      adminUrl: process.env.MOBILE_WALLET_ACAPY_ADMIN_URL ?? 'http://127.0.0.1:8020',
      adminApiKey: required('MOBILE_WALLET_ACAPY_ADMIN_API_KEY'),
      walletLabel: process.env.MOBILE_WALLET_WALLET_LABEL ?? 'ACA-Py Mobile Wallet'
    },
    webhooks: {
      secret: webhookSecret,
      baseUrl: process.env.MOBILE_WALLET_WEBHOOK_BASE_URL ?? 'http://host.docker.internal:4000'
    },
    push: {
      ...deriveVapidKeys(webhookSecret),
      subject: vapidSubject(process.env.MOBILE_WALLET_VAPID_SUBJECT, origin)
    },
    registration: {
      mode: registrationMode(),
      trustedProxies: trustedProxies()
    },
    shortLinks: {baseUrl: origin, ttlMs: shortLinkTtlMs()},
    accountVerification: accountVerificationConfig(process.env, origin),
    // In development, scanned links may point at a wallet on this machine.
    links: {allowLocalhost: ['localhost', '127.0.0.1'].includes(new URL(origin).hostname)},
    log: {
      level: process.env.MOBILE_WALLET_LOG_LEVEL ?? 'info',
      pretty: process.env.MOBILE_WALLET_LOG_FORMAT === 'pretty'
    },
    secureCookies: origin.startsWith('https://')
  };
}

export type Config = ReturnType<typeof loadConfig>;
