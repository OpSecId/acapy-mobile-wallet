/** Reading out-of-band invitations that users paste or scan. */

/** An invitation that cannot be used, with a message fit to show the user. */
export class InvitationError extends Error {}

const MAX_LENGTH = 32 * 1024;
const OOB_TYPE = /^(https:\/\/didcomm\.org|did:sov:BzCbsNYhMrjHiqZDTUASHg;spec)\/out-of-band\/1\.[01]\/invitation$/;

export type InvitationMessage = Record<string, unknown> & {'@type': string; services: unknown[]};

function decodeParam(value: string): unknown {
  // URLSearchParams turns "+" into a space; Node's base64 reads both alphabets.
  const text = Buffer.from(value.replace(/ /g, '+'), 'base64').toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new InvitationError('The invitation in this link is damaged.');
  }
}

/**
 * Reads an out-of-band invitation from an invitation URL (any scheme, with
 * the invitation in its `oob` parameter) or from invitation JSON. Short links
 * that must be fetched are not followed.
 */
export function parseInvitation(input: string): InvitationMessage {
  const text = input.trim();
  if(text.length === 0) {
    throw new InvitationError('Paste or scan an invitation.');
  }
  if(text.length > MAX_LENGTH) {
    throw new InvitationError('This invitation is too long.');
  }

  let value: unknown;
  if(text.startsWith('{') || text.startsWith('[')) {
    try {
      value = JSON.parse(text);
    } catch {
      throw new InvitationError('This is not a valid invitation.');
    }
  } else {
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      throw new InvitationError('This is not an invitation link.');
    }
    const oob = url.searchParams.get('oob');
    if(oob) {
      value = decodeParam(oob);
    } else if(url.searchParams.has('c_i') || url.searchParams.has('d_m')) {
      throw new InvitationError('This invitation uses an older protocol that this wallet does not support.');
    } else {
      throw new InvitationError('This link has no invitation in it.');
    }
  }

  const message = value as Partial<InvitationMessage> | null;
  if(typeof message !== 'object' || message === null || Array.isArray(message) ||
    typeof message['@type'] !== 'string' || !OOB_TYPE.test(message['@type'])) {
    throw new InvitationError('This is not an out-of-band invitation.');
  }
  if(!Array.isArray(message.services) || message.services.length === 0) {
    throw new InvitationError('This invitation does not say how to reach the other party.');
  }
  return message as InvitationMessage;
}
