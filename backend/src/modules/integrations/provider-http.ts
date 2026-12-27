import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';

export interface ProviderHttpOptions {
  timeoutMs?: number;
  /**
   * Opt-in: extracts a short, human-readable validation message from a rejected response body.
   * Providers without this hook keep the status-only behaviour (bodies may echo credentials or personal data).
   */
  describeError?: (body: unknown) => string | undefined;
}

/** Credentials never enter errors or logs. Mutations are never automatically retried. */
export class ProviderHttp {
  constructor(
    private readonly provider: string,
    private readonly baseUrl: string | undefined,
    private readonly headers: Record<string, string | undefined>,
    private readonly transport: typeof fetch = fetch,
    private readonly options: ProviderHttpOptions = {},
  ) {}

  async request(path: string, method = 'GET', body?: unknown): Promise<unknown> {
    if (!this.baseUrl?.trim() || Object.values(this.headers).some((value) => !value?.trim())) {
      // NOT_SENT: nothing reached the provider, so a creation attempt can be released and retried safely.
      throw AppError.serviceUnavailable(`${this.provider} credentials/base URL are not configured`, { outcome: 'NOT_SENT', reason: 'PROVIDER_NOT_CONFIGURED' });
    }
    // Only the path is logged: never headers, query secrets or bodies.
    const logPath = path.split('?')[0];
    let response: Response;
    try {
      response = await this.transport(`${this.baseUrl.trim().replace(/\/$/, '')}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...this.trimmedHeaders() },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 15_000),
        redirect: 'error',
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      logger.warn(`${this.provider} ${method} ${logPath} ${timedOut ? 'timed out' : 'failed'}`);
      throw AppError.serviceUnavailable(`${this.provider} request ${timedOut ? 'timed out' : 'failed'}`,
        { outcome: 'UNKNOWN', ...(timedOut && { reason: 'TIMEOUT' }) });
    }
    if (!response.ok) {
      const detail = this.options.describeError ? this.redact(this.options.describeError(await this.readJson(response))) : undefined;
      logger.warn(`${this.provider} ${method} ${logPath} rejected with HTTP ${response.status}`);
      throw AppError.serviceUnavailable(
        `${this.provider} rejected the request (HTTP ${response.status})${detail ? `: ${detail}` : ''}`, {
          providerStatus: response.status,
          ...(detail && { providerMessage: detail }),
          outcome: response.status >= 500 ? 'UNKNOWN' : 'FAILED',
        });
    }
    try {
      return await response.json();
    } catch {
      throw AppError.serviceUnavailable(`${this.provider} returned an invalid JSON response`, { outcome: 'UNKNOWN' });
    }
  }

  private trimmedHeaders(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.headers).map(([key, value]) => [key, (value ?? '').trim()]));
  }

  private async readJson(response: Response): Promise<unknown> {
    try { return await response.json(); } catch { return undefined; }
  }

  /** Strips any credential value the provider might echo back, then bounds the length. */
  private redact(message: string | undefined): string | undefined {
    if (!message) return undefined;
    let safe = message;
    for (const value of Object.values(this.headers)) {
      const secret = value?.trim();
      if (secret) safe = safe.split(secret).join('[redacted]');
    }
    safe = safe.replace(/\s+/g, ' ').trim().slice(0, 200);
    return safe || undefined;
  }
}
