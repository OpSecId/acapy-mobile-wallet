import {mkdirSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {createApp} from './app';
import {loadConfig} from './config';
import {openStore} from './store';

function loadManifest(path: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch(error) {
    console.error(
      `Cannot read the trusted documents manifest at ${path}.\n` +
      'Generate it with "pnpm --filter @acapy-mobile-wallet/web codegen", or set ' +
      'MOBILE_WALLET_PERSISTED_DOCUMENTS.');
    throw error;
  }
}

const config = loadConfig();
if(config.store.uri.startsWith('sqlite://') && !config.store.uri.includes(':memory:')) {
  mkdirSync(fileURLToPath(new URL('.', `file://${config.store.uri.slice('sqlite://'.length)}`)), {recursive: true});
}
const store = await openStore(config.store);
const persistedDocuments = loadManifest(config.persistedDocumentsPath);
const {handler} = createApp({
  persistedDocuments, store, auth: config.auth, acapy: config.acapy, webhooks: config.webhooks, push: config.push,
  secureCookies: config.secureCookies
});

createServer(handler).listen(config.port, config.host, () => {
  console.log(
    `ACA-Py Mobile Wallet server on http://${config.host}:${config.port}/graphql ` +
    `(${Object.keys(persistedDocuments).length} trusted documents, passkeys for ${config.auth.origin}, ` +
    `agent at ${config.acapy.adminUrl})`);
});
