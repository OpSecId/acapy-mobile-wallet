/** An in-memory stand-in for ACA-Py's multitenancy admin API. */
import {randomUUID} from 'node:crypto';

export const FAKE_ADMIN_URL = 'http://acapy.test';
export const FAKE_ADMIN_KEY = 'test-admin-key';

export interface FakeWallet {
  walletId: string;
  walletName: string;
  walletKey: string;
  label: string;
  webhookUrls: string[];
  dispatchType?: string;
  tokens: string[];
  /** ACA-Py connection records, by ID. */
  connections: Map<string, Record<string, unknown>>;
  /** Invitations this wallet received. */
  received: unknown[];
  /** Basic messages the wallet handed to the agent for a ready connection. */
  sent: Array<{connectionId: string; content: unknown}>;
}

// ACA-Py's ConnRecord.is_ready; it answers 200 for other states but sends nothing.
const READY = new Set(['active', 'completed', 'response']);

export function createFakeAcapy() {
  const wallets = new Map<string, FakeWallet>();
  const calls: Array<{method: string; path: string}> = [];
  /**
   * Calls that answer 500, as "METHOD /path". An entry ending in "/" matches
   * every path below it.
   */
  const failing = new Set<string>();
  /** Tokens the tenant API rejects with 401. */
  const revoked = new Set<string>();

  const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), {
    status, headers: {'content-type': 'application/json'}
  });

  const issue = (wallet: FakeWallet) => {
    const token = `token-${randomUUID()}`;
    wallet.tokens.push(token);
    return token;
  };

  /** The tenant endpoints the wallet uses, enough to test its GraphQL API. */
  function tenantApi(wallet: FakeWallet, method: string, url: URL, body: Record<string, unknown>): Response {
    const {pathname} = url;
    if(method === 'POST' && pathname === '/out-of-band/receive-invitation') {
      wallet.received.push(body);
      if(!Array.isArray(body.handshake_protocols)) {
        return json(200, {oob_id: randomUUID(), state: 'done'});
      }
      const id = randomUUID();
      wallet.connections.set(id, {
        connection_id: id, state: 'request', their_label: body.label, created_at: '2026-12-22 21:18:57.123456Z'
      });
      return json(200, {oob_id: randomUUID(), state: 'prepare-response', connection_id: id});
    }
    if(method === 'GET' && pathname === '/connections') {
      return json(200, {results: [...wallet.connections.values()]});
    }
    const send = /^\/connections\/([^/]+)\/send-message$/.exec(pathname);
    if(method === 'POST' && send) {
      const id = decodeURIComponent(send[1]!);
      const record = wallet.connections.get(id);
      if(!record) {
        return json(404, {message: 'Record not found'});
      }
      if(READY.has(String(record.state))) {
        wallet.sent.push({connectionId: id, content: body.content});
      }
      return json(200, {});
    }
    const connection = /^\/connections\/([^/]+)$/.exec(pathname);
    if(connection) {
      const id = decodeURIComponent(connection[1]!);
      const record = wallet.connections.get(id);
      if(!record) {
        return json(404, {message: 'Record not found'});
      }
      if(method === 'GET') {
        return json(200, record);
      }
      if(method === 'DELETE') {
        wallet.connections.delete(id);
        return json(200, {});
      }
    }
    return json(200, {wallet_id: wallet.walletId, path: pathname});
  }

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const {pathname} = new URL(request.url);
    calls.push({method: request.method, path: pathname});
    const call = `${request.method} ${pathname}`;
    if([...failing].some(entry => entry === call || (entry.endsWith('/') && call.startsWith(entry)))) {
      return json(500, {message: 'Simulated failure'});
    }
    const body = request.body ? await request.json() as Record<string, unknown> : {};

    const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '');
    if(bearer) {
      const wallet = [...wallets.values()].find(w => w.tokens.includes(bearer));
      if(!wallet || revoked.has(bearer)) {
        return json(401, {message: 'Unauthorized'});
      }
      return tenantApi(wallet, request.method, new URL(request.url), body);
    }

    if(request.headers.get('x-api-key') !== FAKE_ADMIN_KEY) {
      return json(401, {message: 'Unauthorized'});
    }
    if(request.method === 'POST' && pathname === '/multitenancy/wallet') {
      const wallet: FakeWallet = {
        walletId: randomUUID(), walletName: String(body.wallet_name), walletKey: String(body.wallet_key),
        label: String(body.label), webhookUrls: [], tokens: [],
        connections: new Map(), received: [], sent: []
      };
      wallets.set(wallet.walletId, wallet);
      return json(200, {wallet_id: wallet.walletId, token: issue(wallet)});
    }
    const match = /^\/multitenancy\/wallet\/([^/]+)(\/token|\/remove)?$/.exec(pathname);
    const wallet = match ? wallets.get(decodeURIComponent(match[1]!)) : undefined;
    if(!match || !wallet) {
      return json(404, {message: 'Not found'});
    }
    if(request.method === 'PUT' && !match[2]) {
      wallet.webhookUrls = body.wallet_webhook_urls as string[];
      wallet.dispatchType = body.wallet_dispatch_type as string;
      return json(200, {});
    }
    if(body.wallet_key !== wallet.walletKey) {
      return json(401, {message: 'Invalid wallet key'});
    }
    if(match[2] === '/token') {
      return json(200, {token: issue(wallet)});
    }
    if(match[2] === '/remove') {
      wallets.delete(wallet.walletId);
      return json(200, {});
    }
    return json(404, {message: 'Not found'});
  };

  return {fetch, wallets, calls, failing, revoked};
}

export type FakeAcapy = ReturnType<typeof createFakeAcapy>;
