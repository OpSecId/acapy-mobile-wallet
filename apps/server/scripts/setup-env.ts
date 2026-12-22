/**
 * Creates .env at the repository root for local development, with fresh
 * random secrets. Refuses to overwrite an existing file. Prints no secrets.
 */
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {generateStoreKey} from '../src/store';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = `${root}.env`;
if(existsSync(target)) {
  console.log('.env already exists; leaving it unchanged.');
  process.exit(0);
}
const template = readFileSync(`${root}.env.example`, 'utf8');
writeFileSync(target, template.replace('CLOUD_WALLET_STORE_KEY=', `CLOUD_WALLET_STORE_KEY=${generateStoreKey()}`),
  {mode: 0o600});
console.log('Created .env with new development secrets.');
