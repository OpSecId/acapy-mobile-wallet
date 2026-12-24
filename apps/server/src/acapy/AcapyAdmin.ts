/** An error response from ACA-Py's admin API. */
export class AcapyError extends Error {
  constructor(readonly status: number, readonly path: string, detail: string) {
    super(`ACA-Py ${path} returned ${status}${detail ? `: ${detail}` : ''}`);
  }
}

export interface AcapyAdminOptions {
  /** Base URL of the admin API, such as "http://127.0.0.1:8020". */
  adminUrl: string;
  apiKey: string;
  /** For tests: a fake ACA-Py. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface CreatedWallet {
  walletId: string;
  token: string;
}

/**
 * The calls this server makes to ACA-Py's admin API. Admin calls use the
 * admin API key; tenant calls use the tenant's bearer token. Neither ever
 * leaves the server.
 */
export class AcapyAdmin {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: AcapyAdminOptions) {
    this.fetchFn = options.fetch ?? fetch;
  }

  /** Creates a subwallet in "managed" key mode, so ACA-Py can process its messages while the user is away. */
  async createWallet({walletName, walletKey, label}: {walletName: string; walletKey: string; label: string}):
    Promise<CreatedWallet> {
    const body = await this.admin<{wallet_id: string; token: string}>('POST', '/multitenancy/wallet', {
      wallet_name: walletName,
      wallet_key: walletKey,
      wallet_type: 'askar-anoncreds',
      label
    });
    return {walletId: body.wallet_id, token: body.token};
  }

  /** Points a subwallet's webhooks at this server. */
  async setWebhookUrl(walletId: string, url: string): Promise<void> {
    await this.admin('PUT', `/multitenancy/wallet/${encodeURIComponent(walletId)}`, {
      wallet_webhook_urls: [url],
      wallet_dispatch_type: 'default'
    });
  }

  /**
   * Sets a subwallet's label: the name its connections see, in its
   * invitations and its connection requests.
   */
  async setLabel(walletId: string, label: string): Promise<void> {
    await this.admin('PUT', `/multitenancy/wallet/${encodeURIComponent(walletId)}`, {label});
  }

  /** A new bearer token for a subwallet. */
  async getToken(walletId: string, walletKey: string): Promise<string> {
    const body = await this.admin<{token: string}>('POST',
      `/multitenancy/wallet/${encodeURIComponent(walletId)}/token`, {wallet_key: walletKey});
    return body.token;
  }

  async removeWallet(walletId: string, walletKey: string): Promise<void> {
    await this.admin('POST', `/multitenancy/wallet/${encodeURIComponent(walletId)}/remove`, {wallet_key: walletKey});
  }

  /** A call to the tenant API with a tenant's bearer token. */
  tenant<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
    return this.request<T>(method, path, body, {authorization: `Bearer ${token}`});
  }

  private admin<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    return this.request<T>(method, path, body, {'x-api-key': this.options.apiKey});
  }

  private async request<T>(method: string, path: string, body: unknown, auth: Record<string, string>): Promise<T> {
    const response = await this.fetchFn(new URL(path, this.options.adminUrl), {
      method,
      headers: {...auth, ...(body === undefined ? {} : {'content-type': 'application/json'})},
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000)
    });
    const text = await response.text();
    if(!response.ok) {
      throw new AcapyError(response.status, path, text.slice(0, 300));
    }
    return (text ? JSON.parse(text) : {}) as T;
  }
}
