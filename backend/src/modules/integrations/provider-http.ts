import { AppError } from '../../common/errors/AppError.js';

/** Credentials never enter errors or logs. Mutations are never automatically retried. */
export class ProviderHttp {
  constructor(
    private readonly provider: string,
    private readonly baseUrl: string | undefined,
    private readonly headers: Record<string, string | undefined>,
    private readonly transport: typeof fetch = fetch,
  ) {}

  async request(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    if (!this.baseUrl || Object.values(this.headers).some((value) => !value)) {
      throw AppError.serviceUnavailable(`${this.provider} credentials/base URL are not configured`);
    }
    let response: Response;
    try {
      response = await this.transport(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...this.headers } as Record<string, string>,
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
    } catch {
      throw AppError.serviceUnavailable(`${this.provider} request failed or timed out`, { outcome: 'UNKNOWN' });
    }
    if (!response.ok) {
      // Provider bodies may echo credentials or personal data. Store status only.
      throw AppError.serviceUnavailable(`${this.provider} rejected the request (HTTP ${response.status})`, {
        providerStatus: response.status,
        outcome: response.status >= 500 ? 'UNKNOWN' : 'FAILED',
      });
    }
    try {
      return await response.json();
    } catch {
      throw AppError.serviceUnavailable(`${this.provider} returned an invalid JSON response`, { outcome: 'UNKNOWN' });
    }
  }
}
