import type { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { ProviderHttp } from '../integrations/provider-http.js';
import {
  branchSchema,
  branchesEnvelopeSchema,
  categoriesEnvelopeSchema,
  categorySchema,
  pageEnvelopeSchema,
  productSchema,
  stockItemSchema,
  storeSchema,
  type FetchedPages,
  type InbucoBranch,
  type InbucoCategory,
  type InbucoProduct,
  type InbucoStockItem,
  type InbucoStore,
  type ValidatedList,
} from './inbuco.types.js';

export const PRODUCT_PAGE_SIZE = 100;
export const STOCK_PAGE_SIZE = 200;
const MAX_PAGES = 5_000;

export interface InbucoClientOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** The read operations the synchronisation needs; implemented by the real client and by test doubles. */
export interface InbucoCatalogSource {
  store(): Promise<InbucoStore>;
  branches(): Promise<ValidatedList<InbucoBranch>>;
  categories(): Promise<FetchedPages<InbucoCategory>>;
  products(updatedSince?: string): Promise<FetchedPages<InbucoProduct>>;
  stock(): Promise<FetchedPages<InbucoStockItem>>;
}

/** Read-only INBUCO storefront client: one place for HTTP, retries, pagination and payload validation. */
export class InbucoCatalogClient implements InbucoCatalogSource {
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly http: ProviderHttp,
    options: InbucoClientOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  static fromEnvironment(source: NodeJS.ProcessEnv = process.env): InbucoCatalogClient {
    return new InbucoCatalogClient(
      new ProviderHttp('Inbuco', source.INBUCO_BASE_URL, { 'x-api-key': source.INBUCO_STORE_API_KEY ?? source.INBUCO_API_KEY }, fetch, {
        timeoutMs: 30_000,
      }),
    );
  }

  async store(): Promise<InbucoStore> {
    const parsed = storeSchema.safeParse(await this.get('/storefront/store'));
    if (!parsed.success) throw AppError.serviceUnavailable('Inbuco store response does not match the contract');
    return parsed.data;
  }

  async branches(): Promise<ValidatedList<InbucoBranch>> {
    const envelope = branchesEnvelopeSchema.safeParse(await this.get('/storefront/branches'));
    if (!envelope.success) throw AppError.serviceUnavailable('Inbuco branches response does not match the contract');
    return this.validateRecords(envelope.data, branchSchema);
  }

  /**
   * Categories: INBUCO's sample shows the paged envelope ({ data, page, pageSize, total, serverTime }) while the list is
   * documented as ONE response ("the whole list"), so both shapes are accepted: a bare array, or an envelope whose
   * page/total/serverTime are optional. Later pages are followed only when INBUCO says the list is longer than one page.
   */
  async categories(): Promise<FetchedPages<InbucoCategory>> {
    const first = await this.get('/storefront/categories?page=1&pageSize=200');
    const records: unknown[] = [];
    let total: number | undefined;
    let serverTime = new Date().toISOString();
    const read = (body: unknown): boolean => {
      if (Array.isArray(body)) {
        records.push(...body);
        return false;
      }
      const envelope = categoriesEnvelopeSchema.safeParse(body);
      if (!envelope.success) throw AppError.serviceUnavailable('Inbuco /storefront/categories response does not match the contract');
      records.push(...envelope.data.data);
      total = envelope.data.total ?? total;
      if (envelope.data.serverTime) serverTime = envelope.data.serverTime;
      return envelope.data.data.length > 0 && total !== undefined && records.length < total;
    };
    let more = read(first);
    for (let page = 2; more && page <= MAX_PAGES; page += 1) {
      const before = records.length;
      more = read(await this.get(`/storefront/categories?page=${page}&pageSize=200`));
      if (records.length === before) break;
    }
    const validated = this.validateRecords(records, categorySchema);
    return { ...validated, firstServerTime: serverTime, total: total ?? records.length };
  }

  products(updatedSince?: string): Promise<FetchedPages<InbucoProduct>> {
    return this.collectPages('/storefront/products', { ...(updatedSince && { updatedSince }) }, productSchema, PRODUCT_PAGE_SIZE);
  }

  stock(): Promise<FetchedPages<InbucoStockItem>> {
    return this.collectPages('/storefront/stock', {}, stockItemSchema, STOCK_PAGE_SIZE);
  }

  private async collectPages<S extends z.ZodType>(
    path: string,
    query: Record<string, string>,
    schema: S,
    pageSize: number,
  ): Promise<FetchedPages<z.infer<S>>> {
    const all: unknown[] = [];
    const seenRecordIds = new Set<string>();
    let firstServerTime: string | undefined;
    let total = 0;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const params = new URLSearchParams({ ...query, page: String(page), pageSize: String(pageSize) });
      const envelope = pageEnvelopeSchema.safeParse(await this.get(`${path}?${params.toString()}`));
      if (!envelope.success) throw AppError.serviceUnavailable(`Inbuco ${path} response does not match the contract`);
      if (envelope.data.page !== undefined && envelope.data.page !== page) {
        throw AppError.serviceUnavailable(`Inbuco returned the wrong page for ${path}`);
      }
      firstServerTime ??= envelope.data.serverTime;
      total = envelope.data.total;
      // A server that ignores `page` would repeat page 1 forever: stop as soon as nothing new arrives.
      const fresh = envelope.data.data.filter((record) => {
        const id = (record as { id?: unknown } | null)?.id;
        if (typeof id !== 'string') return true;
        if (seenRecordIds.has(id)) return false;
        seenRecordIds.add(id);
        return true;
      });
      all.push(...fresh);
      if (envelope.data.data.length === 0 || fresh.length === 0 || all.length >= total) break;
      if (page === MAX_PAGES) throw AppError.serviceUnavailable(`Inbuco ${path} exceeded the page limit`);
    }
    const validated = this.validateRecords(all, schema);
    return { ...validated, firstServerTime: firstServerTime as string, total };
  }

  private validateRecords<S extends z.ZodType>(records: unknown[], schema: S): ValidatedList<z.infer<S>> {
    const items: z.infer<S>[] = [];
    const invalid: ValidatedList<unknown>['invalid'] = [];
    const seenIds = new Set<string>();
    for (const record of records) {
      const id = typeof (record as { id?: unknown } | null)?.id === 'string' ? (record as { id: string }).id : null;
      if (id) seenIds.add(id);
      const parsed = schema.safeParse(record);
      if (parsed.success) items.push(parsed.data);
      else {
        const reason = parsed.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.') || '(record)'}: ${issue.message}`)
          .join('; ');
        invalid.push({ id, reason });
      }
    }
    return { items, invalid, seenIds };
  }

  /** GET with bounded retries for transient failures only (timeouts, network errors, HTTP 5xx/429). */
  private async get(path: string): Promise<unknown> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        return await this.http.request(path);
      } catch (error) {
        lastError = error;
        if (!this.isTransient(error) || attempt === this.maxAttempts) break;
        logger.warn(`Inbuco GET ${path.split('?')[0]} failed (attempt ${attempt}/${this.maxAttempts}); retrying`);
        await this.sleep(this.retryDelayMs * 2 ** (attempt - 1));
      }
    }
    throw lastError;
  }

  private isTransient(error: unknown): boolean {
    if (!(error instanceof AppError)) return false;
    const details = error.details as { outcome?: string; providerStatus?: number } | undefined;
    return details?.outcome === 'UNKNOWN' || details?.providerStatus === 429;
  }
}
