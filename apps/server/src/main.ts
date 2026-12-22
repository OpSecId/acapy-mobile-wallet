import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createApp} from './app';
import {config} from './config';

function loadManifest(path: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch(error) {
    console.error(
      `Cannot read the trusted documents manifest at ${path}.\n` +
      'Generate it with "pnpm --filter @acapy-cloud-wallet/web codegen", or set ' +
      'CLOUD_WALLET_PERSISTED_DOCUMENTS.');
    throw error;
  }
}

const persistedDocuments = loadManifest(config.persistedDocumentsPath);
const app = createApp({persistedDocuments});
const server = createServer(app);

server.listen(config.port, config.host, () => {
  console.log(
    `ACA-Py Cloud Wallet server on http://${config.host}:${config.port}${app.graphqlEndpoint} ` +
    `(${Object.keys(persistedDocuments).length} trusted documents)`);
});
