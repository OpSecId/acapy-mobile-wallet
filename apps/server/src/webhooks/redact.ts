/** Field names that look secret: their values are replaced in stored payloads. */
const SECRET_KEY = /key|secret|token|jwt|seed|password|signature/i;

const MAX_DEPTH = 20;
export const REDACTED = '[redacted]';

/** Top-level payload fields that are private to the user, by topic: message text. */
const PRIVATE_FIELDS: Record<string, readonly string[]> = {
  basicmessages: ['content']
};

/** A copy of a webhook payload for the log: private fields of its topic and secret-looking fields replaced. */
export function redactWebhookPayload(topic: string, payload: unknown): unknown {
  const fields = PRIVATE_FIELDS[topic];
  if(fields && typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
    payload = Object.fromEntries(Object.entries(payload)
      .map(([key, value]) => [key, fields.includes(key) ? REDACTED : value]));
  }
  return redactPayload(payload);
}

/**
 * A copy of a webhook payload for the wallet's own log, with secret-looking
 * fields replaced. Keys, invitation keys and signatures count as secret;
 * labels and states do not.
 */
export function redactPayload(value: unknown, depth = 0): unknown {
  if(depth > MAX_DEPTH) {
    return '[too deep]';
  }
  if(Array.isArray(value)) {
    return value.map(item => redactPayload(item, depth + 1));
  }
  if(typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, child]) =>
      [key, SECRET_KEY.test(key) ? REDACTED : redactPayload(child, depth + 1)]));
  }
  return value;
}
