import {mkdirSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {createApp} from './app';
import {loadConfig} from './config';
import {createLogger, errorMessage, type Logger} from './log';
import {openStore} from './store';
import {createAccountVerificationSenders} from './accountVerification/config';

function loadManifest(path: string, log: Logger): Record<string, string> {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
  } catch(error) {
    log.fatal({path},
      'Cannot read the trusted documents manifest. Generate it with ' +
      '"pnpm --filter @acapy-mobile-wallet/web codegen", or set MOBILE_WALLET_PERSISTED_DOCUMENTS.');
    throw error;
  }
}

const config = loadConfig();
const logger = createLogger(config.log);
if(config.store.uri.startsWith('sqlite://') && !config.store.uri.includes(':memory:')) {
  mkdirSync(fileURLToPath(new URL('.', `file://${config.store.uri.slice('sqlite://'.length)}`)), {recursive: true});
}
const store = await openStore(config.store);
const persistedDocuments = loadManifest(config.persistedDocumentsPath, logger);
const {handler, sender} = createApp({
  persistedDocuments, store, auth: config.auth, acapy: config.acapy, webhooks: config.webhooks, push: config.push,
  secureCookies: config.secureCookies, logger, registration: config.registration,
  shortLinks: config.shortLinks, links: config.links,
  accountVerification: createAccountVerificationSenders(
    config.accountVerification, logger.child({module: 'account-verification'}))
});

// Messages still pending when the server last stopped.
sender.resume().then(count => {
  if(count > 0) {
    logger.info({count}, 'resumed sending pending messages');
  }
}, error => logger.error({err: errorMessage(error)}, 'could not resume pending messages'));

createServer(handler).listen(config.port, config.host, () => {
  logger.info({
    url: `http://${config.host}:${config.port}/graphql`,
    trustedDocuments: Object.keys(persistedDocuments).length,
    passkeyOrigin: config.auth.origin,
    registration: config.registration.mode,
    agent: config.acapy.adminUrl,
    accountVerification: {
      email: config.accountVerification.email?.transport ?? 'off', sms: config.accountVerification.sms?.provider ?? 'off'
    }
  }, 'ACA-Py Mobile Wallet server listening');
});
