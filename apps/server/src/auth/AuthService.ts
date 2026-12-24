import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse,
  verifyRegistrationResponse, type AuthenticationResponseJSON, type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON, type RegistrationResponseJSON
} from '@simplewebauthn/server';
import {GraphQLError} from 'graphql';
import {randomBytes, randomUUID} from 'node:crypto';
import type {TenantService} from '../acapy/TenantService';
import {SERVER_WIDE, type RateLimiter} from '../limits/RateLimiter';
import {inTransaction, withSession, type Store} from '../store';
import {
  CATEGORY, type AccountRecord, type CeremonyRecord, type PasskeyRecord, type SessionRecord, type TenantRecord
} from './records';
import {inviteInvalid, type InviteService} from './InviteService';
import {generateWalletName} from './names';
import {newToken, tokenId} from './tokens';

export interface AuthSettings {
  /** WebAuthn relying party ID: the site's domain, such as "wallet.example.org". */
  rpId: string;
  rpName: string;
  /** The web app's origin, such as "https://wallet.example.org". */
  origin: string;
  sessionTtlMs: number;
  ceremonyTtlMs: number;
}

/**
 * Who can create a wallet: anyone (open), people with an invite code
 * (invite), or no one (closed). Existing users can always sign in.
 */
export type RegistrationMode = 'open' | 'invite' | 'closed';

export const REGISTRATION_MODES: readonly RegistrationMode[] = ['open', 'invite', 'closed'];

/** Who can create a wallet, and how many wallets the server creates. */
export interface RegistrationPolicy {
  mode: RegistrationMode;
  invites: InviteService;
  /** Counts new wallets against the server-wide limit. */
  limiter: RateLimiter;
}

/** A new session's cookie token and the account it belongs to. */
export interface StartedSession {
  token: string;
  account: AccountRecord;
}

/** What a valid session cookie resolves to. */
export interface ResolvedSession {
  account: AccountRecord;
  tenant: TenantRecord;
  tenantToken: string;
}

export function authError(message: string, code = 'UNAUTHENTICATED'): GraphQLError {
  return new GraphQLError(message, {extensions: {code}});
}

const now = () => new Date().toISOString();

const MAX_NAME_LENGTH = 64;

/** How long a confirmation with a passkey lets the user change their passkeys. */
export const STEP_UP_TTL_MS = 5 * 60 * 1000;

const FIRST_PASSKEY_NAME = 'Passkey 1';

function checkPasskeyName(name: string | null | undefined): string {
  const trimmed = (name ?? '').replace(/\s+/g, ' ').trim();
  if([...trimmed].length > MAX_NAME_LENGTH) {
    throw authError(`A passkey name can be at most ${MAX_NAME_LENGTH} characters.`, 'BAD_USER_INPUT');
  }
  return trimmed;
}

function checkName(displayName: string): string {
  const name = displayName.trim();
  if(name.length > MAX_NAME_LENGTH) {
    throw authError(`The name must be at most ${MAX_NAME_LENGTH} characters.`, 'BAD_USER_INPUT');
  }
  return name;
}

/** What the browser needs to update a passkey's name in the user's passkey manager. */
export interface PasskeyUserDetails {
  rpId: string;
  /** The WebAuthn user handle, base64url. */
  userId: string;
  name: string;
  displayName: string;
}

/**
 * Passkey registration and sign-in, and server-side sessions. Only hashes of
 * cookie tokens are stored. Ceremonies are single-use and expire.
 */
export class AuthService {
  constructor(
    private readonly store: Store,
    private readonly settings: AuthSettings,
    private readonly tenants: TenantService,
    private readonly registration: RegistrationPolicy
  ) {}

  get registrationMode(): RegistrationMode {
    return this.registration.mode;
  }

  /**
   * Starts creating an account. In invite mode `inviteCode` must name a live
   * invite; no use is taken until the account exists. Returns options for the
   * browser and a ceremony token for a cookie.
   */
  async beginRegistration(displayName: string, inviteCode?: string | null):
    Promise<{options: PublicKeyCredentialCreationOptionsJSON; ceremonyToken: string}> {
    this.checkRegistrationOpen();
    const name = checkName(displayName) || generateWalletName();
    const invite = this.registration.mode === 'invite' ?
      await this.registration.invites.check(inviteCode ?? '') :
      undefined;
    const webauthnUserId = randomBytes(32);
    const options = await generateRegistrationOptions({
      rpName: this.settings.rpName,
      rpID: this.settings.rpId,
      userName: name,
      userDisplayName: name,
      userID: webauthnUserId,
      attestationType: 'none',
      // A discoverable credential lets the browser offer it at sign-in
      // without the app remembering who the user is.
      authenticatorSelection: {residentKey: 'required', userVerification: 'required'}
    });
    const ceremony: CeremonyRecord = {
      kind: 'registration',
      challenge: options.challenge,
      account: {id: randomUUID(), displayName: name, webauthnUserId: webauthnUserId.toString('base64url')},
      ...invite && {invite}
    };
    return {options, ceremonyToken: await this.saveCeremony(ceremony)};
  }

  /** Verifies the new passkey, creates the account and signs it in. */
  async finishRegistration(ceremonyToken: string | undefined, response: RegistrationResponseJSON):
    Promise<StartedSession> {
    this.checkRegistrationOpen();
    const ceremony = await this.takeCeremony(ceremonyToken, 'registration');
    const {invites, limiter, mode} = this.registration;
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: ceremony.challenge,
        expectedOrigin: this.settings.origin,
        expectedRPID: this.settings.rpId,
        requireUserVerification: true
      });
    } catch {
      throw authError('The passkey could not be verified.');
    }
    if(!verification.verified) {
      throw authError('The passkey could not be verified.');
    }
    const info = verification.registrationInfo;
    const account: AccountRecord = {...ceremony.account, createdAt: now()};
    const passkey: PasskeyRecord = {
      credentialId: info.credential.id,
      accountId: account.id,
      publicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
      counter: info.credential.counter,
      transports: info.credential.transports,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      name: FIRST_PASSKEY_NAME,
      createdAt: account.createdAt
    };
    // In invite mode, the invite must still be live; its use is taken below,
    // with the account.
    if(mode === 'invite' && !(ceremony.invite && await invites.isLive(ceremony.invite))) {
      throw inviteInvalid();
    }
    limiter.enforce('newWallet', SERVER_WIDE);
    // Create the ACA-Py subwallet first: if that fails, no account exists and
    // the user can simply try again.
    const tenant = await this.tenants.provision(account.id, account.displayName);
    try {
      await inTransaction(this.store, async session => {
        if(mode === 'invite') {
          await invites.take(session, ceremony.invite!);
        }
        await session.insert({category: CATEGORY.account, name: account.id, value: {...account}});
        await session.insert({
          category: CATEGORY.passkey, name: passkey.credentialId, value: {...passkey}, tags: {accountId: account.id}
        });
        await session.insert({
          category: CATEGORY.tenant, name: account.id, value: {...tenant.record},
          tags: {walletId: tenant.record.walletId}
        });
      });
    } catch(error) {
      await this.tenants.discard(tenant);
      throw error;
    }
    return {token: await this.createSession(account.id, tenant.token), account};
  }

  /** Starts a sign-in. Any of the user's passkeys for this site can answer. */
  async beginSignIn(): Promise<{options: PublicKeyCredentialRequestOptionsJSON; ceremonyToken: string}> {
    const options = await generateAuthenticationOptions({rpID: this.settings.rpId, userVerification: 'required'});
    return {options, ceremonyToken: await this.saveCeremony({kind: 'authentication', challenge: options.challenge})};
  }

  /** Verifies the passkey's signature and signs its account in. */
  async finishSignIn(ceremonyToken: string | undefined, response: AuthenticationResponseJSON):
    Promise<StartedSession> {
    const ceremony = await this.takeCeremony(ceremonyToken, 'authentication');
    const {account} = await this.verifyAssertion(ceremony.challenge, response);
    const tenant = await this.tenants.forAccount(account.id);
    if(!tenant) {
      throw authError('This account has no wallet.', 'INTERNAL_SERVER_ERROR');
    }
    return {token: await this.createSession(account.id, await this.tenants.newToken(tenant)), account};
  }

  /** The account's passkeys, oldest first. */
  async passkeys(accountId: string): Promise<PasskeyRecord[]> {
    const entries = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.passkey, tagFilter: {accountId}, isJson: true
    }));
    return entries.map(entry => entry.value as unknown as PasskeyRecord)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /**
   * Starts confirming with one of the account's own passkeys, which changes
   * to its passkeys need: a stolen session cookie alone cannot add one.
   */
  async beginStepUp(account: AccountRecord):
    Promise<{options: PublicKeyCredentialRequestOptionsJSON; ceremonyToken: string}> {
    const passkeys = await this.passkeys(account.id);
    const options = await generateAuthenticationOptions({
      rpID: this.settings.rpId, userVerification: 'required',
      allowCredentials: passkeys.map(p => ({id: p.credentialId, transports: p.transports}))
    });
    const ceremonyToken = await this.saveCeremony({kind: 'stepUp', challenge: options.challenge, accountId: account.id});
    return {options, ceremonyToken};
  }

  /** Verifies the confirmation and records it in the session. Returns until when it counts. */
  async finishStepUp(sessionToken: string | undefined, account: AccountRecord, ceremonyToken: string | undefined,
    response: AuthenticationResponseJSON): Promise<string> {
    const ceremony = await this.takeCeremony(ceremonyToken, 'stepUp');
    if(ceremony.accountId !== account.id) {
      throw authError('This confirmation was started by another account.', 'CEREMONY_EXPIRED');
    }
    const confirmed = await this.verifyAssertion(ceremony.challenge, response);
    if(confirmed.account.id !== account.id) {
      throw authError('Use a passkey of this wallet.', 'BAD_USER_INPUT');
    }
    const at = now();
    await this.updateSession(sessionToken, record => ({...record, steppedUpAt: at}));
    return new Date(Date.parse(at) + STEP_UP_TTL_MS).toISOString();
  }

  /** Starts adding a passkey to a verified account, after a recent confirmation. */
  async beginAddPasskey(sessionToken: string | undefined, account: AccountRecord, name?: string | null):
    Promise<{options: PublicKeyCredentialCreationOptionsJSON; ceremonyToken: string}> {
    await this.checkCanChangePasskeys(sessionToken, account);
    const passkeys = await this.passkeys(account.id);
    const passkeyName = checkPasskeyName(name) || `Passkey ${passkeys.length + 1}`;
    const options = await generateRegistrationOptions({
      rpName: this.settings.rpName,
      rpID: this.settings.rpId,
      userName: account.displayName,
      userDisplayName: account.displayName,
      // The account's user handle: passkey managers group the new passkey with the others.
      userID: Buffer.from(account.webauthnUserId, 'base64url'),
      attestationType: 'none',
      authenticatorSelection: {residentKey: 'required', userVerification: 'required'},
      // An authenticator that already holds one of the account's passkeys says so instead of adding another.
      excludeCredentials: passkeys.map(p => ({id: p.credentialId, transports: p.transports}))
    });
    const ceremonyToken = await this.saveCeremony({
      kind: 'addPasskey', challenge: options.challenge, accountId: account.id, name: passkeyName
    });
    return {options, ceremonyToken};
  }

  /** Verifies and saves the new passkey. */
  async finishAddPasskey(sessionToken: string | undefined, account: AccountRecord, ceremonyToken: string | undefined,
    response: RegistrationResponseJSON): Promise<PasskeyRecord> {
    const ceremony = await this.takeCeremony(ceremonyToken, 'addPasskey');
    if(ceremony.accountId !== account.id) {
      throw authError('This passkey was started by another account.', 'CEREMONY_EXPIRED');
    }
    await this.checkCanChangePasskeys(sessionToken, account);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: ceremony.challenge,
        expectedOrigin: this.settings.origin,
        expectedRPID: this.settings.rpId,
        requireUserVerification: true
      });
    } catch {
      throw authError('The passkey could not be verified.');
    }
    if(!verification.verified) {
      throw authError('The passkey could not be verified.');
    }
    const info = verification.registrationInfo;
    const passkey: PasskeyRecord = {
      credentialId: info.credential.id,
      accountId: account.id,
      name: ceremony.name,
      publicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
      counter: info.credential.counter,
      transports: info.credential.transports,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      createdAt: now()
    };
    await inTransaction(this.store, async session => {
      if(await session.fetch({category: CATEGORY.passkey, name: passkey.credentialId})) {
        throw authError('This passkey is already registered.', 'BAD_USER_INPUT');
      }
      await session.insert({
        category: CATEGORY.passkey, name: passkey.credentialId, value: {...passkey}, tags: {accountId: account.id}
      });
    });
    return passkey;
  }

  /** Removes one of the account's passkeys, never the last. Returns the ones left. */
  async removePasskey(sessionToken: string | undefined, account: AccountRecord, credentialId: string):
    Promise<PasskeyRecord[]> {
    await this.checkCanChangePasskeys(sessionToken, account);
    await inTransaction(this.store, async session => {
      const entries = await session.fetchAll({category: CATEGORY.passkey, tagFilter: {accountId: account.id}});
      if(!entries.some(entry => entry.name === credentialId)) {
        throw new GraphQLError('No such passkey.', {extensions: {code: 'NOT_FOUND'}});
      }
      if(entries.length === 1) {
        throw authError('This is your only passkey: add another before removing it.', 'BAD_USER_INPUT');
      }
      await session.remove({category: CATEGORY.passkey, name: credentialId});
    });
    return this.passkeys(account.id);
  }

  /** What the browser needs to tell its passkey manager which passkeys still work (Signal API). */
  passkeySignal(account: AccountRecord): {rpId: string; userId: string} {
    return {rpId: this.settings.rpId, userId: account.webauthnUserId};
  }

  /**
   * The account for a session cookie, or null. Extends the session's expiry
   * when it was last extended more than an hour ago.
   */
  /**
   * Renames an account, and its subwallet's label, which new connections
   * see. Returns the details the browser needs to rename its passkey too.
   */
  async renameAccount(accountId: string, displayName: string):
    Promise<{account: AccountRecord; passkey: PasskeyUserDetails}> {
    const name = checkName(displayName);
    if(!name) {
      throw authError('The name cannot be empty.', 'BAD_USER_INPUT');
    }
    const account = await inTransaction(this.store, async session => {
      const entry = await session.fetch({category: CATEGORY.account, name: accountId, forUpdate: true, isJson: true});
      if(!entry) {
        throw authError('Not signed in.');
      }
      const updated: AccountRecord = {...entry.value as unknown as AccountRecord, displayName: name};
      await session.replace({category: CATEGORY.account, name: accountId, value: {...updated}});
      return updated;
    });
    // The new name is saved either way: if the agent cannot be reached, the
    // next rename sets its label.
    const tenant = await this.tenants.forAccount(accountId);
    if(tenant) {
      await this.tenants.setLabel(tenant.walletId, name).catch(() => {});
    }
    return {
      account,
      passkey: {rpId: this.settings.rpId, userId: account.webauthnUserId, name, displayName: name}
    };
  }

  async resolveSession(token: string | undefined): Promise<ResolvedSession | null> {
    if(!token) {
      return null;
    }
    return withSession(this.store, async session => {
      const name = tokenId(token);
      const entry = await session.fetch({category: CATEGORY.session, name, isJson: true});
      if(!entry) {
        return null;
      }
      const record = entry.value as unknown as SessionRecord;
      const account = await session.fetch({category: CATEGORY.account, name: record.accountId, isJson: true});
      const tenant = await session.fetch({category: CATEGORY.tenant, name: record.accountId, isJson: true});
      if(!account || !tenant) {
        return null;
      }
      if(Date.now() - Date.parse(record.lastSeenAt) > 60 * 60 * 1000) {
        await session.replace({
          category: CATEGORY.session, name, value: {...record, lastSeenAt: now()},
          expiryMs: this.settings.sessionTtlMs
        });
      }
      return {
        account: account.value as unknown as AccountRecord,
        tenant: tenant.value as unknown as TenantRecord,
        tenantToken: record.tenantToken
      };
    });
  }

  /** Replaces the tenant token stored in a session, after a refresh. */
  async saveTenantToken(token: string, tenantToken: string): Promise<void> {
    await withSession(this.store, async session => {
      const name = tokenId(token);
      const entry = await session.fetch({category: CATEGORY.session, name, isJson: true});
      if(entry) {
        await session.replace({
          category: CATEGORY.session, name, value: {...(entry.value as object), tenantToken},
          expiryMs: this.settings.sessionTtlMs
        });
      }
    });
  }

  async endSession(token: string | undefined): Promise<void> {
    if(!token) {
      return;
    }
    await withSession(this.store, async session => {
      const name = tokenId(token);
      if(await session.fetch({category: CATEGORY.session, name})) {
        await session.remove({category: CATEGORY.session, name});
      }
    });
  }

  /**
   * Checks a sign-in or step-up answer: the passkey exists, belongs to the
   * user handle reported, and signed the challenge. Saves its new counter.
   */
  private async verifyAssertion(challenge: string, response: AuthenticationResponseJSON):
    Promise<{passkey: PasskeyRecord; account: AccountRecord}> {
    const failed = () => authError('The passkey could not be verified.');
    const found = await withSession(this.store, async session => {
      const passkeyEntry = await session.fetch({category: CATEGORY.passkey, name: response.id, isJson: true});
      if(!passkeyEntry) {
        return undefined;
      }
      const passkey = passkeyEntry.value as unknown as PasskeyRecord;
      const accountEntry = await session.fetch({category: CATEGORY.account, name: passkey.accountId, isJson: true});
      return accountEntry ? {passkey, account: accountEntry.value as unknown as AccountRecord} : undefined;
    });
    if(!found) {
      // Deleted, or made for another wallet on this site: the user may want a new wallet.
      throw authError('This passkey isn\'t registered with this wallet.', 'PASSKEY_NOT_REGISTERED');
    }
    const {passkey, account} = found;
    // The passkey must belong to the user handle the authenticator reports.
    if(response.response.userHandle && response.response.userHandle !== account.webauthnUserId) {
      throw failed();
    }
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge,
        expectedOrigin: this.settings.origin,
        expectedRPID: this.settings.rpId,
        requireUserVerification: true,
        credential: {
          id: passkey.credentialId,
          publicKey: Buffer.from(passkey.publicKey, 'base64url'),
          counter: passkey.counter,
          transports: passkey.transports
        }
      });
    } catch {
      throw failed();
    }
    if(!verification.verified) {
      throw failed();
    }
    const updated: PasskeyRecord = {
      ...passkey,
      counter: verification.authenticationInfo.newCounter,
      backedUp: verification.authenticationInfo.credentialBackedUp,
      lastUsedAt: now()
    };
    await withSession(this.store, session => session.replace({
      category: CATEGORY.passkey, name: passkey.credentialId, value: {...updated}, tags: {accountId: account.id}
    }));
    return {passkey: updated, account};
  }

  /** Changing passkeys needs a verified account and a confirmation in the last few minutes. */
  private async checkCanChangePasskeys(sessionToken: string | undefined, account: AccountRecord): Promise<void> {
    if(!account.email && !account.phone) {
      throw authError('Verify your account with an email address or phone number first.', 'NOT_VERIFIED');
    }
    const session = sessionToken ? await withSession(this.store, async s => {
      const entry = await s.fetch({category: CATEGORY.session, name: tokenId(sessionToken), isJson: true});
      return entry?.value as unknown as SessionRecord | undefined;
    }) : undefined;
    const at = session?.steppedUpAt ? Date.parse(session.steppedUpAt) : 0;
    if(Date.now() - at > STEP_UP_TTL_MS) {
      throw authError('Confirm with your passkey to continue.', 'STEP_UP_REQUIRED');
    }
  }

  private async updateSession(token: string | undefined, change: (record: SessionRecord) => SessionRecord):
    Promise<void> {
    if(!token) {
      throw authError('Not signed in.');
    }
    await inTransaction(this.store, async session => {
      const name = tokenId(token);
      const entry = await session.fetch({category: CATEGORY.session, name, forUpdate: true, isJson: true});
      if(!entry) {
        throw authError('Not signed in.');
      }
      await session.replace({
        category: CATEGORY.session, name, value: {...change(entry.value as unknown as SessionRecord)},
        expiryMs: this.settings.sessionTtlMs
      });
    });
  }

  private checkRegistrationOpen(): void {
    if(this.registration.mode === 'closed') {
      throw authError('This wallet isn\'t accepting new accounts.', 'REGISTRATION_CLOSED');
    }
  }

  private async createSession(accountId: string, tenantToken: string): Promise<string> {
    const token = newToken();
    const record: SessionRecord = {accountId, createdAt: now(), lastSeenAt: now(), tenantToken};
    await withSession(this.store, session => session.insert({
      category: CATEGORY.session, name: tokenId(token), value: {...record}, expiryMs: this.settings.sessionTtlMs
    }));
    return token;
  }

  private async saveCeremony(ceremony: CeremonyRecord): Promise<string> {
    const token = newToken();
    await withSession(this.store, session => session.insert({
      category: CATEGORY.ceremony, name: tokenId(token), value: {...ceremony}, expiryMs: this.settings.ceremonyTtlMs
    }));
    return token;
  }

  /** Fetches and deletes a ceremony, so a challenge can be answered only once. */
  private async takeCeremony<K extends CeremonyRecord['kind']>(token: string | undefined, kind: K):
    Promise<Extract<CeremonyRecord, {kind: K}>> {
    const expired = () => authError('This sign-in attempt has expired. Please start again.', 'CEREMONY_EXPIRED');
    if(!token) {
      throw expired();
    }
    const ceremony = await inTransaction(this.store, async session => {
      const name = tokenId(token);
      const entry = await session.fetch({category: CATEGORY.ceremony, name, forUpdate: true, isJson: true});
      if(!entry) {
        return undefined;
      }
      await session.remove({category: CATEGORY.ceremony, name});
      return entry.value as unknown as CeremonyRecord;
    });
    if(!ceremony || ceremony.kind !== kind) {
      throw expired();
    }
    return ceremony as Extract<CeremonyRecord, {kind: K}>;
  }
}
