/**
 * Creates or completes .env at the repository root for local development.
 * Every empty setting in .env.example gets a fresh random secret. Settings
 * already in .env are never changed. Prints setting names, never values.
 */
import {randomBytes} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {generateStoreKey} from '../src/store';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = `${root}.env`;
const template = readFileSync(`${root}.env.example`, 'utf8');
const existing = existsSync(target) ? readFileSync(target, 'utf8') : '';
const present = new Set([...existing.matchAll(/^([A-Z0-9_]+)=/gm)].map(m => m[1]));

const secret = (name: string) => name === 'MOBILE_WALLET_STORE_KEY' ? generateStoreKey() :
  randomBytes(32).toString('base64url');

const added: string[] = [];
const lines: string[] = [];
for(const line of template.split('\n')) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if(!match) {
    if(!existing) {
      lines.push(line); // keep comments when creating the file
    }
    continue;
  }
  const [, name, value] = match;
  if(present.has(name!)) {
    continue;
  }
  lines.push(`${name}=${value || secret(name!)}`);
  added.push(name!);
}

if(added.length === 0) {
  console.log('.env is complete; nothing to add.');
} else {
  const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
  writeFileSync(target, existing + prefix + lines.join('\n').replace(/\n*$/, '\n'), {mode: 0o600});
  console.log(`${existing ? 'Added to' : 'Created'} .env: ${added.join(', ')}`);
}
