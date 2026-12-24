import {GraphQLError} from 'graphql';

/** At most `limit` calls per `windowMs`. */
export interface RateRule {
  limit: number;
  windowMs: number;
}

/** The limits on account creation and sign-in. */
export interface RateLimitSettings {
  /** Starting to create a wallet, per client address. */
  beginRegistration: RateRule;
  /** Finishing creating a wallet, per client address. */
  finishRegistration: RateRule;
  /** Starting a sign-in, per client address. */
  beginSignIn: RateRule;
  /** New wallets on the whole server. */
  newWallet: RateRule;
  /** Reading short invitation links, per client address. */
  shortLink: RateRule;
  /** Creating invitations, per wallet. */
  createInvitation: RateRule;
  /** Verification codes sent, per account. */
  accountVerificationCode: RateRule;
  /** Verification codes sent, per email address or phone number. */
  accountVerificationTarget: RateRule;
  /** Text messages sent by the whole server: they cost money. */
  sms: RateRule;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const DEFAULT_RATE_LIMITS: RateLimitSettings = {
  beginRegistration: {limit: 10, windowMs: HOUR},
  finishRegistration: {limit: 3, windowMs: HOUR},
  beginSignIn: {limit: 30, windowMs: 10 * MINUTE},
  newWallet: {limit: 100, windowMs: HOUR},
  shortLink: {limit: 60, windowMs: MINUTE},
  createInvitation: {limit: 30, windowMs: 10 * MINUTE},
  accountVerificationCode: {limit: 5, windowMs: HOUR},
  accountVerificationTarget: {limit: 3, windowMs: HOUR},
  sms: {limit: 100, windowMs: HOUR}
};

export type RateLimitName = keyof RateLimitSettings;

/** The key for limits on the whole server, not one client. */
export const SERVER_WIDE = '*';

// Look for windows that have ended at most this often.
const SWEEP_INTERVAL_MS = MINUTE;

/**
 * Fixed-window counters, in memory. Each server process counts on its own,
 * and a restart starts every count again.
 */
export class RateLimiter {
  private readonly windows = new Map<string, {start: number; count: number; windowMs: number}>();
  private lastSweep: number;

  constructor(
    private readonly settings: RateLimitSettings = DEFAULT_RATE_LIMITS,
    private readonly now: () => number = Date.now
  ) {
    this.lastSweep = now();
  }

  /**
   * Counts one call under `name` for `key`. Returns 0 when it is allowed, or
   * the milliseconds until the window ends when the limit is reached.
   */
  take(name: RateLimitName, key: string): number {
    const {limit, windowMs} = this.settings[name];
    const time = this.now();
    this.sweep(time);
    const id = `${name}\u0000${key}`;
    let window = this.windows.get(id);
    if(!window || time - window.start >= windowMs) {
      window = {start: time, count: 0, windowMs};
      this.windows.set(id, window);
    }
    if(window.count >= limit) {
      return window.start + windowMs - time;
    }
    window.count++;
    return 0;
  }

  /** Like `take`, but throws a RATE_LIMITED error when the limit is reached. */
  enforce(name: RateLimitName, key: string): void {
    const waitMs = this.take(name, key);
    if(waitMs > 0) {
      throw rateLimited(waitMs);
    }
  }

  /** How many windows are being counted. */
  get size(): number {
    return this.windows.size;
  }

  private sweep(time: number): void {
    if(time - this.lastSweep < SWEEP_INTERVAL_MS) {
      return;
    }
    this.lastSweep = time;
    for(const [id, window] of this.windows) {
      if(time - window.start >= window.windowMs) {
        this.windows.delete(id);
      }
    }
  }
}

/** The error for a call over its limit, with when to try again. */
export function rateLimited(waitMs: number): GraphQLError {
  const retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1000));
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return new GraphQLError(`Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`, {
    extensions: {code: 'RATE_LIMITED', retryAfterSeconds}
  });
}
