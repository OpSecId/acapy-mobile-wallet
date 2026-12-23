import {randomBytes} from 'node:crypto';
import {CATEGORY, type TenantRecord} from '../auth/records';
import {withSession, type Store} from '../store';
import {tenantWebhookUrl} from '../events/webhooks';
import {AcapyError, type AcapyAdmin} from './AcapyAdmin';

export interface TenantSettings {
  /** Label ACA-Py gives each subwallet. */
  label: string;
  webhookBaseUrl: string;
  webhookSecret: string;
}

/** A provisioned subwallet, before it is saved with the account. */
export interface ProvisionedTenant {
  record: TenantRecord;
  token: string;
}

/** Creates ACA-Py subwallets for accounts and issues their tokens. */
export class TenantService {
  constructor(
    private readonly store: Store,
    private readonly acapy: AcapyAdmin,
    private readonly settings: TenantSettings
  ) {}

  /**
   * Creates a subwallet for a new account and points its webhooks here. The
   * caller saves the returned record together with the account. If that
   * fails, call `discard` so the subwallet does not linger in ACA-Py.
   */
  async provision(accountId: string): Promise<ProvisionedTenant> {
    const walletKey = randomBytes(32).toString('base64url');
    const {walletId, token} = await this.acapy.createWallet({
      walletName: `mobile-wallet-${accountId}`, walletKey, label: this.settings.label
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

  async discard(tenant: ProvisionedTenant): Promise<void> {
    await this.acapy.removeWallet(tenant.record.walletId, tenant.record.walletKey).catch(() => {});
  }

  async forAccount(accountId: string): Promise<TenantRecord | null> {
    const entry = await withSession(this.store,
      session => session.fetch({category: CATEGORY.tenant, name: accountId, isJson: true}));
    return entry ? entry.value as unknown as TenantRecord : null;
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
