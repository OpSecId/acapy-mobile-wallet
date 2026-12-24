import type {Session} from '@openwallet-foundation/askar-shared';
import {GraphQLError} from 'graphql';
import {createHmac, randomInt, timingSafeEqual} from 'node:crypto';
import {CATEGORY, type AccountRecord, type VerifiedAddress} from '../auth/records';
import {SERVER_WIDE, type RateLimiter} from '../limits/RateLimiter';
import {errorMessage, type Logger} from '../log';
import {inTransaction, type Store} from '../store';
import {AddressError, normalizeAddress, type VerificationKind} from './addresses';
import type {EmailSender, SmsSender} from './senders';

/**
 * A code sent to an address, waiting to be typed in. Entry name: accountId
 * and kind, so a new code replaces the last. Expires.
 */
interface PendingVerification {
  accountId: string;
  kind: VerificationKind;
  value: string;
  /** HMAC of the code: the code itself is never stored. */
  codeHash: string;
  attempts: number;
  expiresAt: string;
}

/**
 * Which account holds a verified address. Entry name: HMAC of kind and
 * address, so an address verifies one account only.
 */
interface AddressClaim {
  accountId: string;
  kind: VerificationKind;
}

export interface AccountVerificationSettings {
  /** Keys the code and address hashes. */
  secret: string;
  /** The app's name, in messages. */
  appName: string;
  email?: EmailSender;
  sms?: SmsSender;
  codeTtlMs?: number;
  maxAttempts?: number;
}

const CODE_DIGITS = 6;

const userError = (message: string, code = 'BAD_USER_INPUT') => new GraphQLError(message, {extensions: {code}});

const NOUN: Record<VerificationKind, string> = {email: 'email address', phone: 'phone number'};

/** Confirms an account holder's email address and phone number with codes. */
export class AccountVerificationService {
  private readonly codeTtlMs: number;
  private readonly maxAttempts: number;

  constructor(
    private readonly store: Store,
    private readonly limiter: RateLimiter,
    private readonly logger: Logger,
    private readonly settings: AccountVerificationSettings
  ) {
    this.codeTtlMs = settings.codeTtlMs ?? 10 * 60 * 1000;
    this.maxAttempts = settings.maxAttempts ?? 5;
  }

  /** The kinds this server can send codes to. */
  get channels(): Record<VerificationKind, boolean> {
    return {email: Boolean(this.settings.email), phone: Boolean(this.settings.sms)};
  }

  /**
   * Sends a code to an address, replacing any code sent before for that kind.
   * Whether the address belongs to another account is told only once its
   * code is confirmed, so this does not reveal which addresses have wallets.
   */
  async start(account: AccountRecord, kind: VerificationKind, input: string): Promise<{value: string; expiresAt: string}> {
    if(!this.channels[kind]) {
      throw userError(`This server cannot verify ${NOUN[kind]}s.`, 'UNAVAILABLE');
    }
    let value: string;
    try {
      value = normalizeAddress(kind, input);
    } catch(error) {
      throw error instanceof AddressError ? userError(error.message) : error;
    }
    if(account[kind]?.value === value) {
      throw userError(`This ${NOUN[kind]} is already verified.`);
    }
    this.limiter.enforce('accountVerificationCode', account.id);
    this.limiter.enforce('accountVerificationTarget', this.hash(`target:${kind}:${value}`));
    if(kind === 'phone') {
      this.limiter.enforce('sms', SERVER_WIDE);
    }

    const code = randomInt(0, 10 ** CODE_DIGITS).toString().padStart(CODE_DIGITS, '0');
    const pending: PendingVerification = {
      accountId: account.id, kind, value, codeHash: this.codeHash(account.id, kind, code), attempts: 0,
      expiresAt: new Date(Date.now() + this.codeTtlMs).toISOString()
    };
    const name = pendingName(account.id, kind);
    await inTransaction(this.store, async session => {
      const existing = await session.fetch({category: CATEGORY.accountVerification, name, forUpdate: true});
      const entry = {category: CATEGORY.accountVerification, name, value: {...pending}, expiryMs: this.codeTtlMs};
      await (existing ? session.replace(entry) : session.insert(entry));
    });

    try {
      await this.send(kind, value, code);
    } catch(error) {
      this.logger.warn({kind, err: errorMessage(error)}, 'verification code not sent');
      await this.removePending(name);
      throw userError('The code could not be sent. Check the address and try again later.', 'UNAVAILABLE');
    }
    return {value, expiresAt: pending.expiresAt};
  }

  /** Checks a code and, when it is right, saves the address on the account. */
  async confirm(accountId: string, kind: VerificationKind, input: string): Promise<AccountRecord> {
    const code = input.replace(/\s/g, '');
    const name = pendingName(accountId, kind);
    const result = await inTransaction(this.store, async session => {
      const entry = await session.fetch({category: CATEGORY.accountVerification, name, forUpdate: true, isJson: true});
      const pending = entry?.value as unknown as PendingVerification | undefined;
      if(!pending || Date.parse(pending.expiresAt) <= Date.now()) {
        return {error: 'This code has expired. Ask for a new one.'};
      }
      if(!this.matches(pending.codeHash, this.codeHash(accountId, kind, code))) {
        const attempts = pending.attempts + 1;
        if(attempts >= this.maxAttempts) {
          await session.remove({category: CATEGORY.accountVerification, name});
          return {error: 'Too many wrong codes. Ask for a new one.'};
        }
        await session.replace({
          category: CATEGORY.accountVerification, name, value: {...pending, attempts},
          expiryMs: Math.max(1, Date.parse(pending.expiresAt) - Date.now())
        });
        return {error: 'That code is not right. Check it and try again.'};
      }
      await session.remove({category: CATEGORY.accountVerification, name});

      const claimName = this.claimName(kind, pending.value);
      const claim = await session.fetch({category: CATEGORY.verifiedAddress, name: claimName, isJson: true});
      if(claim && (claim.value as unknown as AddressClaim).accountId !== accountId) {
        return {error: `This ${NOUN[kind]} is already used by another wallet.`};
      }
      const accountEntry = await session.fetch({category: CATEGORY.account, name: accountId, forUpdate: true, isJson: true});
      if(!accountEntry) {
        throw userError('Not signed in.', 'UNAUTHENTICATED');
      }
      const account = accountEntry.value as unknown as AccountRecord;
      const previous = account[kind];
      if(previous && previous.value !== pending.value) {
        await this.release(session, kind, previous);
      }
      if(!claim) {
        await session.insert({
          category: CATEGORY.verifiedAddress, name: claimName, value: {accountId, kind} satisfies AddressClaim
        });
      }
      const updated: AccountRecord = {
        ...account, [kind]: {value: pending.value, verifiedAt: new Date().toISOString()} satisfies VerifiedAddress
      };
      await session.replace({category: CATEGORY.account, name: accountId, value: {...updated}});
      return {account: updated};
    });
    if('error' in result) {
      throw userError(result.error as string);
    }
    return result.account;
  }

  /** Takes a verified address off an account, freeing it for another. */
  async remove(accountId: string, kind: VerificationKind): Promise<AccountRecord> {
    return inTransaction(this.store, async session => {
      const entry = await session.fetch({category: CATEGORY.account, name: accountId, forUpdate: true, isJson: true});
      if(!entry) {
        throw userError('Not signed in.', 'UNAUTHENTICATED');
      }
      const account = entry.value as unknown as AccountRecord;
      const current = account[kind];
      if(!current) {
        return account;
      }
      await this.release(session, kind, current);
      const updated: AccountRecord = {...account, [kind]: null};
      await session.replace({category: CATEGORY.account, name: accountId, value: {...updated}});
      return updated;
    });
  }

  private async release(session: Session, kind: VerificationKind, address: VerifiedAddress): Promise<void> {
    const name = this.claimName(kind, address.value);
    if(await session.fetch({category: CATEGORY.verifiedAddress, name})) {
      await session.remove({category: CATEGORY.verifiedAddress, name});
    }
  }

  private async send(kind: VerificationKind, to: string, code: string): Promise<void> {
    const {appName} = this.settings;
    const minutes = Math.round(this.codeTtlMs / 60_000);
    if(kind === 'email') {
      await this.settings.email!({
        to,
        subject: 'Your verification code',
        text: `Your ${appName} verification code is ${code}.\n\n` +
          `It works for ${minutes} minutes. If you didn't ask for this, ignore it.\n`
      });
    } else {
      await this.settings.sms!({to, body: `${code} is your ${appName} code.`});
    }
  }

  private async removePending(name: string): Promise<void> {
    await inTransaction(this.store, async session => {
      if(await session.fetch({category: CATEGORY.accountVerification, name})) {
        await session.remove({category: CATEGORY.accountVerification, name});
      }
    });
  }

  private hash(text: string): string {
    return createHmac('sha256', this.settings.secret).update(text).digest('base64url');
  }

  private codeHash(accountId: string, kind: VerificationKind, code: string): string {
    return this.hash(`code:${accountId}:${kind}:${code}`);
  }

  private claimName(kind: VerificationKind, value: string): string {
    return this.hash(`claim:${kind}:${value}`);
  }

  private matches(expected: string, actual: string): boolean {
    const a = Buffer.from(expected);
    const b = Buffer.from(actual);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

const pendingName = (accountId: string, kind: VerificationKind) => `${accountId}:${kind}`;
