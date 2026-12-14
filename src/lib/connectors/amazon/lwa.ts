import { requestJson, type HttpOptions } from "../http";

/**
 * Login with Amazon: exchanges a long-lived refresh token for a 1-hour access
 * token. Both SP-API and the Ads API use it (with different app credentials).
 */
export class LwaTokenProvider {
  private token: { value: string; expiresAt: number } | null = null;
  constructor(
    private clientId: string,
    private clientSecret: string,
    private refreshToken: string,
    private http: HttpOptions = {},
    private endpoint = "https://api.amazon.com/auth/o2/token",
  ) {}

  async get(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: this.refreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });
    const res = await requestJson<{ access_token: string; expires_in: number }>(
      this.endpoint,
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body },
      this.http,
    );
    this.token = { value: res.access_token, expiresAt: Date.now() + res.expires_in * 1000 };
    return this.token.value;
  }
}
