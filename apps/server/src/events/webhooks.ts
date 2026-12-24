import {createHmac, timingSafeEqual} from 'node:crypto';
import type {Logger} from '../log';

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

const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Handles POST /webhooks/topic/{topic}/ from ACA-Py: checks the tenant's key
 * in constant time, then hands the parsed body to `deliver`.
 */
export function createWebhookHandler({secret, deliver, log}: {
  secret: string;
  deliver: (walletId: string, topic: string, payload: Record<string, unknown>) => void;
  log: Logger;
}) {
  return async (request: Request, topic: string): Promise<Response> => {
    if(request.method !== 'POST') {
      return new Response(null, {status: 405});
    }
    const walletId = request.headers.get('x-wallet-id');
    const key = request.headers.get('x-api-key');
    if(!walletId || !key || !keysMatch(tenantWebhookKey(secret, walletId), key)) {
      log.warn({topic, walletId}, 'webhook rejected: missing or wrong tenant key');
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
        log.warn({topic, walletId}, 'webhook rejected: body too large');
        return new Response(null, {status: 413});
      }
      body = JSON.parse(text);
    } catch {
      log.warn({topic, walletId}, 'webhook rejected: body is not JSON');
      return new Response(null, {status: 400});
    }
    if(typeof body !== 'object' || body === null || Array.isArray(body)) {
      log.warn({topic, walletId}, 'webhook rejected: body is not a JSON object');
      return new Response(null, {status: 400});
    }
    deliver(walletId, topic, body as Record<string, unknown>);
    return new Response(null, {status: 204});
  };
}
