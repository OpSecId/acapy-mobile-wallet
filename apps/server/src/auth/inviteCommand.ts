import {parseArgs} from 'node:util';
import type {InviteService} from './InviteService';

export const INVITE_USAGE = `Usage:
  pnpm invite [--uses N] [--expires 7d]   Create an invite (defaults: 1 use, 7 days)
  pnpm invite --list                      List live invites (codes are never shown again)
  pnpm invite --revoke <id>               Delete an invite

--expires takes minutes (30m), hours (12h) or days (7d).`;

const UNIT_MS = {m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000} as const;

/** "30m", "12h" or "7d" in milliseconds, or null. */
export function parseDuration(text: string): number | null {
  const match = /^(\d+)([mhd])$/.exec(text.trim());
  if(!match || Number(match[1]) === 0) {
    return null;
  }
  return Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
}

/** The link that opens the web app with an invite code filled in. */
export const inviteLink = (origin: string, code: string) => `${origin.replace(/\/$/, '')}/#/invite/${code}`;

/**
 * Runs `pnpm invite` with its arguments. Writes to `print`; returns the exit
 * code. Codes are printed only when an invite is created.
 */
export async function runInviteCommand(args: string[], {invites, origin, mode, print}: {
  invites: InviteService;
  origin: string;
  /** The server's registration mode, to warn when invites have no effect. */
  mode: string;
  print: (line: string) => void;
}): Promise<number> {
  let values;
  try {
    ({values} = parseArgs({
      args,
      options: {
        uses: {type: 'string', default: '1'},
        expires: {type: 'string', default: '7d'},
        list: {type: 'boolean', default: false},
        revoke: {type: 'string'},
        help: {type: 'boolean', short: 'h', default: false}
      },
      strict: true,
      allowPositionals: false
    }));
  } catch(error) {
    print(`${(error as Error).message}\n\n${INVITE_USAGE}`);
    return 2;
  }
  if(values.help) {
    print(INVITE_USAGE);
    return 0;
  }
  if(values.list) {
    const list = await invites.list();
    if(list.length === 0) {
      print('No live invites.');
      return 0;
    }
    for(const invite of list) {
      print(`${invite.id}  ${invite.usesLeft} of ${invite.uses} uses left  expires ${invite.expiresAt}`);
    }
    return 0;
  }
  if(values.revoke !== undefined) {
    if(await invites.revoke(values.revoke)) {
      print(`Revoked invite ${values.revoke}.`);
      return 0;
    }
    print(`No invite with ID ${values.revoke}.`);
    return 1;
  }
  const uses = Number(values.uses);
  const expiresInMs = parseDuration(values.expires);
  if(!Number.isInteger(uses) || uses < 1 || expiresInMs === null) {
    print(`--uses must be a whole number of at least 1, and --expires like 30m, 12h or 7d.\n\n${INVITE_USAGE}`);
    return 2;
  }
  const invite = await invites.create({uses, expiresInMs});
  print(`Invite ${invite.id}: ${uses} ${uses === 1 ? 'use' : 'uses'}, expires ${invite.expiresAt}`);
  print(`Code: ${invite.code}`);
  print(`Link: ${inviteLink(origin, invite.code)}`);
  print('The code is shown only now: it is not stored.');
  if(mode !== 'invite') {
    print(`Note: MOBILE_WALLET_REGISTRATION is "${mode}", so invites have no effect until it is "invite".`);
  }
  return 0;
}
