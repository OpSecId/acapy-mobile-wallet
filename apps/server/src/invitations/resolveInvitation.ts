import {InvitationError, parseInvitation, type InvitationMessage} from '../acapy/invitations';
import {PublicFetchError, type PublicFetcher} from './publicFetch';

/** Requests one scanned code may make, redirects and interaction hops included. */
const MAX_REQUESTS = 5;
/** `interact` entries one interaction may pass through (VCALM interaction protocols). */
const MAX_INTERACT_HOPS = 2;

const INTERACTION_SCHEME = /^(?:web\+)?interaction:/i;

const hasInvitation = (url: URL) =>
  url.searchParams.has('oob') || url.searchParams.has('c_i') || url.searchParams.has('d_m');

/**
 * Reads the out-of-band invitation behind what a user scanned or pasted:
 * - invitation JSON, or a URL with the invitation in its `oob` parameter;
 * - a VCALM interaction URL (`?iuv=1`, optionally behind `interaction:` or
 *   `web+interaction:`), whose `didcomm` protocol gives the invitation URL
 *   and whose `interact` protocol points to another interaction URL;
 * - any other https URL, as an RFC 0434 short link: it answers JSON with the
 *   invitation, or redirects to the long invitation URL.
 * Every fetch goes through `fetcher`, which keeps to public https addresses.
 */
export async function resolveInvitation(input: string, fetcher: PublicFetcher): Promise<InvitationMessage> {
  const text = input.trim();
  if(!text || text.startsWith('{') || text.startsWith('[')) {
    return parseInvitation(text);
  }
  const forcedInteraction = INTERACTION_SCHEME.test(text);
  let url: URL;
  try {
    url = new URL(text.replace(INTERACTION_SCHEME, ''));
  } catch {
    return parseInvitation(text); // says it is not an invitation link
  }
  if(!forcedInteraction && hasInvitation(url)) {
    return parseInvitation(url.href);
  }
  const resolver = new Resolver(fetcher);
  return forcedInteraction || url.searchParams.get('iuv') === '1' ?
    resolver.interaction(url, 0) :
    resolver.shortLink(url);
}

class Resolver {
  private requests = 0;

  constructor(private readonly fetcher: PublicFetcher) {}

  /** An interaction URL: its protocols, then the `didcomm` invitation URL. */
  async interaction(url: URL, hops: number): Promise<InvitationMessage> {
    const response = await this.get(url);
    if(response.redirect) {
      return this.interaction(response.redirect, hops);
    }
    return this.protocols(response.json, url, hops);
  }

  /** A short link: JSON with the invitation, or a redirect to the long URL. */
  async shortLink(url: URL): Promise<InvitationMessage> {
    const response = await this.get(url);
    const next = response.redirect;
    if(next) {
      if(hasInvitation(next)) {
        return parseInvitation(next.href);
      }
      return next.searchParams.get('iuv') === '1' ? this.interaction(next, 0) : this.shortLink(next);
    }
    const body = response.json;
    if(isObject(body) && typeof body['@type'] === 'string') {
      return parseInvitation(JSON.stringify(body));
    }
    if(isObject(body) && isObject(body.protocols)) {
      return this.protocols(body, url, 0); // an interaction URL without its iuv parameter
    }
    throw new InvitationError('This link has no invitation in it.');
  }

  private async protocols(body: unknown, base: URL, hops: number): Promise<InvitationMessage> {
    const protocols = isObject(body) && isObject(body.protocols) ? body.protocols : null;
    if(!protocols) {
      throw new InvitationError('This interaction link did not say how to connect.');
    }
    if(typeof protocols.didcomm === 'string') {
      const invitationUrl = this.url(protocols.didcomm, base);
      return hasInvitation(invitationUrl) ? parseInvitation(invitationUrl.href) : this.shortLink(invitationUrl);
    }
    if(typeof protocols.interact === 'string' && hops < MAX_INTERACT_HOPS) {
      return this.interaction(this.url(protocols.interact, base), hops + 1);
    }
    throw new InvitationError('This code starts a kind of interaction this wallet doesn\'t support yet.');
  }

  private url(value: string, base: URL): URL {
    try {
      return new URL(value.replace(INTERACTION_SCHEME, ''), base);
    } catch {
      throw new InvitationError('This interaction link is damaged.');
    }
  }

  /** One GET: a redirect to follow, or a JSON body. */
  private async get(url: URL): Promise<{redirect: URL; json?: undefined} | {redirect: null; json: unknown}> {
    if(++this.requests > MAX_REQUESTS) {
      throw new InvitationError('This link redirects too many times.');
    }
    let response;
    try {
      response = await this.fetcher(url, 'application/json');
    } catch(error) {
      throw new InvitationError(error instanceof PublicFetchError ? error.message : 'This link could not be opened.');
    }
    if(response.status >= 300 && response.status < 400) {
      if(!response.location) {
        throw new InvitationError('This link could not be opened.');
      }
      return {redirect: this.url(response.location, url)};
    }
    if(response.status === 404 || response.status === 410) {
      throw new InvitationError('This invitation link has expired or does not exist.');
    }
    if(response.status !== 200) {
      throw new InvitationError('This link could not be opened.');
    }
    try {
      return {redirect: null, json: JSON.parse(response.body)};
    } catch {
      throw new InvitationError('This link has no invitation in it.');
    }
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
