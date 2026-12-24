/**
 * Creates, lists and revokes invites to create a wallet, in the server's
 * store. Run with "pnpm invite --help".
 */
import {InviteService} from '../src/auth/InviteService';
import {runInviteCommand} from '../src/auth/inviteCommand';
import {loadConfig} from '../src/config';
import {openStore} from '../src/store';

const config = loadConfig();
const store = await openStore(config.store);
try {
  process.exitCode = await runInviteCommand(process.argv.slice(2), {
    invites: new InviteService(store),
    origin: config.auth.origin,
    mode: config.registration.mode,
    print: line => console.log(line)
  });
} finally {
  await store.close();
}
