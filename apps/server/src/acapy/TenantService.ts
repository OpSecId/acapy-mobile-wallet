import {randomBytes} from 'node:crypto';
import {CATEGORY, type TenantRecord} from '../auth/records';
import {withSession, type Store} from '../store';
import {tenantWebhookUrl} from '../events/webhooks';
import {AcapyError, type AcapyAdmin} from './AcapyAdmin';

export interface TenantSettings {
  /** Label for a subwallet when the account has no name. */
  label: string;
  webhookBaseUrl: string;
  webhookSecret: string;
}

/** A provisioned subwallet, before it is saved with the account. */
export interface ProvisionedTenant {
  record: TenantRecord;
  token: string;
}

/** Calls one tenant's ACA-Py API. */
export type TenantCall = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** Creates ACA-Py subwallets for accounts and issues their tokens. */
export class TenantService {
  /** Tokens for work without a session, such as webhook handling. Memory only. */
  private readonly backgroundTokens = new Map<string, string>();

  constructor(
    private readonly store: Store,
    private readonly acapy: AcapyAdmin,
    private readonly settings: TenantSettings
  ) {}

  /**
   * Creates a subwallet for a new account and points its webhooks here. The
   * caller saves the returned record together with the account. If that
   * fails, call `discard` so the subwallet does not linger in ACA-Py.
   * `label` is the account's name, which its connections see.
   */
  async provision(accountId: string, label?: string): Promise<ProvisionedTenant> {
    const walletKey = randomBytes(32).toString('base64url');
    const {walletId, token} = await this.acapy.createWallet({
      walletName: `mobile-wallet-${accountId}`, walletKey, label: label || this.settings.label
    });
    try {
      // The webhook key derives from the wallet ID, which exists only now.
      await this.acapy.setWebhookUrl(walletId,
        tenantWebhookUrl(this.settings.webhookBaseUrl, this.settings.webhookSecret, walletId));
    } catch(error) {
      await this.acapy.removeWallet(walletId, walletKey).catch(() => {});
      throw error;
    }
    return {record: {accountId, walletId, walletKey, createdAt: new Date().toISOString()}, token};
  }

  /** Renames a subwallet as its connections see it. */
  async setLabel(walletId: string, label: string): Promise<void> {
    await this.acapy.setLabel(walletId, label || this.settings.label);
  }

  async discard(tenant: ProvisionedTenant): Promise<void> {
    await this.acapy.removeWallet(tenant.record.walletId, tenant.record.walletKey).catch(() => {});
  }

  async forAccount(accountId: string): Promise<TenantRecord | null> {
    const entry = await withSession(this.store,
      session => session.fetch({category: CATEGORY.tenant, name: accountId, isJson: true}));
    return entry ? entry.value as unknown as TenantRecord : null;
  }

  async forWallet(walletId: string): Promise<TenantRecord | null> {
    const [entry] = await withSession(this.store, session => session.fetchAll({
      category: CATEGORY.tenant, tagFilter: {walletId}, limit: 1, isJson: true
    }));
    return entry ? entry.value as unknown as TenantRecord : null;
  }

  /**
   * A wallet's tenant API for work without a signed-in session, such as
   * handling its webhooks. Looks the tenant up and fetches a token on first
   * use; the token stays in memory and is refreshed when ACA-Py rejects it.
   */
  apiForWallet(walletId: string): TenantCall {
    return async <T>(method: string, path: string, body?: unknown) => {
      const tenant = await this.forWallet(walletId);
      if(!tenant) {
        throw new Error('No tenant for this wallet.');
      }
      let token = this.backgroundTokens.get(walletId);
      if(!token) {
        token = await this.newToken(tenant);
        this.backgroundTokens.set(walletId, token);
      }
      return this.call<T>(tenant, token, async fresh => {
        this.backgroundTokens.set(walletId, fresh);
      }, method, path, body);
    };
  }

  async newToken(tenant: TenantRecord): Promise<string> {
    return this.acapy.getToken(tenant.walletId, tenant.walletKey);
  }

  /**
   * Calls the tenant API, fetching a fresh token and retrying once if ACA-Py
   * rejects the current one. `saveToken` stores the fresh token in the session.
   */
  async call<T>(
    tenant: TenantRecord, token: string, saveToken: (token: string) => Promise<void>,
    method: string, path: string, body?: unknown
  ): Promise<T> {
    try {
      return await this.acapy.tenant<T>(token, method, path, body);
    } catch(error) {
      if(!(error instanceof AcapyError) || error.status !== 401) {
        throw error;
      }
      const fresh = await this.newToken(tenant);
      await saveToken(fresh);
      return this.acapy.tenant<T>(fresh, method, path, body);
    }
  }
}
