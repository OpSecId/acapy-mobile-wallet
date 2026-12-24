import {pino, type DestinationStream, type Logger, type LoggerOptions} from 'pino';

export type {Logger};

/**
 * Fields that never reach the logs, at the top level or one level down.
 * Tokens, keys and secrets are credentials; a push endpoint is a capability
 * URL; cookies carry sessions.
 */
const SECRET_FIELDS = [
  'token', 'tenantToken', 'walletKey', 'privateKey', 'secret', 'webhookSecret', 'adminApiKey', 'apiKey',
  'endpoint', 'cookie', 'authorization', 'x-api-key', 'p256dh', 'auth', 'sessionToken', 'ceremonyToken', 'authToken'
];

export const REDACT_PATHS = SECRET_FIELDS.flatMap(field => {
  const key = /^[A-Za-z_$][\w$]*$/.test(field) ? field : `["${field}"]`;
  const join = key.startsWith('[') ? '' : '.';
  return [key, `*${join}${key}`];
});

export interface LogSettings {
  /** pino level: trace, debug, info, warn, error, fatal or silent. */
  level: string;
  /** Human-readable output (pino-pretty), for development. */
  pretty: boolean;
}

/**
 * The server's root logger: structured JSON, or readable lines in
 * development. Modules take a child: `logger.child({module: 'push'})`.
 */
export function createLogger({level, pretty}: LogSettings, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level,
    base: {service: 'acapy-mobile-wallet'},
    redact: {paths: REDACT_PATHS, censor: '[redacted]'},
    ...(pretty && !destination ? {transport: {target: 'pino-pretty', options: {translateTime: 'SYS:HH:MM:ss.l'}}} : {})
  };
  return destination ? pino(options, destination) : pino(options);
}

/** A logger that writes nothing, for tests and for callers that pass none. */
export const silentLogger = (): Logger => pino({level: 'silent'});

/** An error's message, for log fields and stored summaries. Never its stack or extra fields. */
export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
