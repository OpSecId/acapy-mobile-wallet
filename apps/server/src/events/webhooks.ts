import {createHmac, timingSafeEqual} from 'node:crypto';
import type {WalletEvent} from './bus';

/**
 * The webhook key for one tenant: HMAC-SHA256 of its wallet ID under the
 * server's webhook secret. ACA-Py sends it back as X-API-Key with every
 * webhook for that wallet, so a leaked key exposes one tenant only.
 */
export function tenantWebhookKey(secret: string, walletId: string): string {
  return createHmac('sha256', secret).update(walletId).digest('base64url');
}

/** The webhook URL to register for a tenant. ACA-Py turns the fragment into X-API-Key. */
export function tenantWebhookUrl(baseUrl: string, secret: string, walletId: string): string {
  return `${baseUrl.replace(/\/$/, '')}/webhooks#${tenantWebhookKey(secret, walletId)}`;
}

function keysMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The field holding each topic's own record ID. Payloads often carry other
 * IDs too: an out_of_band record also has a connection_id.
 */
const ID_FIELD: Record<string, string> = {
  connections: 'connection_id',
  out_of_band: 'oob_id',
  issue_credential_v2_0: 'cred_ex_id',
  present_proof_v2_0: 'pres_ex_id',
  basicmessages: 'message_id'
};

/** For other topics: the first of these that is present. */
const FALLBACK_ID_FIELDS = ['connection_id', 'oob_id', 'cred_ex_id', 'pres_ex_id', 'message_id', 'thread_id'];

function recordId(topic: string, body: Record<string, unknown>): string | null {
  const fields = ID_FIELD[topic] ? [ID_FIELD[topic]] : FALLBACK_ID_FIELDS;
  const id = fields.map(field => body[field]).find(value => typeof value === 'string');
  return (id as string | undefined) ?? null;
}

function summarize(topic: string, body: Record<string, unknown>): WalletEvent {
  return {
    topic,
    state: typeof body.state === 'string' ? body.state : null,
    recordId: recordId(topic, body),
    receivedAt: new Date()
  };
}

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Handles POST /webhooks/topic/{topic}/ from ACA-Py: checks the tenant's key
 * in constant time, then hands a summary of the event to `deliver`.
 */
export function createWebhookHandler({secret, deliver}: {
  secret: string;
  deliver: (walletId: string, event: WalletEvent) => void;
}) {
  return async (request: Request, topic: string): Promise<Response> => {
    if(request.method !== 'POST') {
      return new Response(null, {status: 405});
    }
    const walletId = request.headers.get('x-wallet-id');
    const key = request.headers.get('x-api-key');
    if(!walletId || !key || !keysMatch(tenantWebhookKey(secret, walletId), key)) {
      return new Response(null, {status: 401});
    }
    if(Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
      return new Response(null, {status: 413});
    }
    let body: unknown;
    try {
      // Content-Length is absent for chunked bodies, so check the size read too.
      const text = await request.text();
      if(Buffer.byteLength(text) > MAX_BODY_BYTES) {
        return new Response(null, {status: 413});
      }
      body = JSON.parse(text);
    } catch {
      return new Response(null, {status: 400});
    }
    if(typeof body !== 'object' || body === null) {
      return new Response(null, {status: 400});
    }
    deliver(walletId, summarize(topic, body as Record<string, unknown>));
    return new Response(null, {status: 204});
  };
}
