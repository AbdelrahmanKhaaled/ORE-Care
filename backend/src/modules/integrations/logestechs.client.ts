import { AppError } from '../../common/errors/AppError.js';
import type { ProviderHttp } from './provider-http.js';

export type PackageIdentifier = { id: string } | { barcode: string } | { invoice: string };

/** Normalized provider location / reference item. IDs are the provider's numeric IDs. */
export interface ShippingOption {
  id: number;
  name: string;
  arabicName: string | null;
  regionId?: number | null;
  cityId?: number | null;
}
export interface ParcelTypeOption extends ShippingOption {
  weight: number | null; length: number | null; width: number | null; height: number | null;
}
export interface VillagePage { items: ShippingOption[]; page: number; pageSize: number; hasMore: boolean }
export interface VillageQuery { search?: string; page: number; pageSize: number; cityId?: number; regionId?: number }

/**
 * Body of POST /secure/integration/packages/cost, restricted to fields of the documented example
 * that ORE Care can supply from verified data. Undocumented enums (shipmentType, paymentType) are never sent.
 */
export interface ShippingCostRequest {
  originRegionId: number;
  destinationRegionId: number;
  destinationVillageId: number;
  parcelTypeId?: number;
  serviceTypeId?: number;
  vehicleTypeId?: number;
  weight?: number;
  length?: number;
  width?: number;
  depth?: number;
}
export interface ShippingCostResult { cost: number; currency: string | null; raw: unknown }

const BASE = '/secure/integration';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const int = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null);
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function contractError(what: string): AppError {
  return AppError.serviceUnavailable(`Logestechs returned an unexpected ${what} response`, { outcome: 'UNKNOWN' });
}

function asArray(body: unknown, what: string): unknown[] {
  if (Array.isArray(body)) return body;
  throw contractError(what);
}

/** Provider items carry `name`, `arabicName` and, for some lists, `englishName` or `type`/`arabicType`. */
function toOption(item: unknown): ShippingOption | null {
  if (!isRecord(item)) return null;
  const id = int(item.id);
  const arabicName = text(item.arabicName) ?? text(item.arabicType);
  const name = text(item.name) ?? text(item.englishName) ?? text(item.type) ?? arabicName;
  if (id === null || !name) return null;
  return {
    id, name, arabicName,
    ...('regionId' in item && { regionId: int(item.regionId) }),
    ...('cityId' in item && { cityId: int(item.cityId) }),
  };
}

function options(body: unknown, what: string): ShippingOption[] {
  return asArray(body, what).map(toOption).filter((item): item is ShippingOption => item !== null);
}

function matches(option: ShippingOption, search?: string): boolean {
  if (!search) return true;
  const term = search.trim().toLocaleLowerCase();
  return option.name.toLocaleLowerCase().includes(term) || (option.arabicName ?? '').toLocaleLowerCase().includes(term);
}

/** Small in-process TTL cache for reference data. Cost requests are never cached. */
export class TtlCache {
  private readonly entries = new Map<string, { expires: number; value: Promise<unknown> }>();
  constructor(private readonly ttlMs: number, private readonly now: () => number = Date.now) {}

  get<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expires > this.now()) return hit.value as Promise<T>;
    const value = load();
    this.entries.set(key, { expires: this.now() + this.ttlMs, value });
    // Failed loads are not cached.
    value.catch(() => { if (this.entries.get(key)?.value === value) this.entries.delete(key); });
    return value;
  }
}

export class LogestechsClient {
  constructor(private readonly http: ProviderHttp, private readonly cache = new TtlCache(10 * 60_000)) {}

  private cached<T>(path: string, map: (body: unknown) => T): Promise<T> {
    return this.cache.get(path, async () => map(await this.http.request(`${BASE}${path}`)));
  }

  /** The provider ignores `search` on regions, so filtering happens locally over the cached list. */
  async regions(search?: string): Promise<ShippingOption[]> {
    return (await this.cached('/address/regions', (body) => options(body, 'regions'))).filter((item) => matches(item, search));
  }
  async citiesOfRegion(regionId: number, search?: string): Promise<ShippingOption[]> {
    const list = await this.cached(`/address/regions/${regionId}/cities`, (body) => options(body, 'cities'));
    return list.filter((item) => matches(item, search));
  }
  async villagesOfCity(cityId: number, search?: string): Promise<ShippingOption[]> {
    const list = await this.cached(`/address/cities/${cityId}/villages`, (body) => options(body, 'villages'));
    return list.filter((item) => matches(item, search));
  }
  /** Company address book (all cities). */
  async cities(search?: string): Promise<ShippingOption[]> {
    return (await this.cached('/address/cities', (body) => options(body, 'cities'))).filter((item) => matches(item, search));
  }
  /**
   * Paginated villages. The observed `totalRecordsNo` is 0 even when rows are returned,
   * so `hasMore` is derived from a full page rather than a total.
   */
  async villages(query: VillageQuery): Promise<VillagePage> {
    const params = new URLSearchParams({ page: String(query.page), pageSize: String(query.pageSize) });
    if (query.search) params.set('search', query.search);
    if (query.cityId) params.set('cityId', String(query.cityId));
    if (query.regionId) params.set('regionId', String(query.regionId));
    const body = await this.cached(`/address/villages?${params}`, (value) => value);
    if (!isRecord(body) || !Array.isArray(body.data)) throw contractError('villages');
    return { items: options(body.data, 'villages'), page: query.page, pageSize: query.pageSize, hasMore: body.data.length >= query.pageSize };
  }
  serviceTypes(): Promise<ShippingOption[]> {
    return this.cached('/packages/service-type', (body) => options(body, 'service types'));
  }
  vehicleTypes(): Promise<ShippingOption[]> {
    return this.cached('/vehicle-types', (body) => options(body, 'vehicle types'));
  }
  parcelTypes(): Promise<ParcelTypeOption[]> {
    return this.cached('/parcel-types', (body) => asArray(body, 'parcel types').flatMap((item) => {
      const option = toOption(item);
      if (!option || !isRecord(item) || item.isDeleted === true) return [];
      return [{ ...option, weight: num(item.weight), length: num(item.length), width: num(item.width), height: num(item.height) }];
    }));
  }

  /** Quote only: this endpoint does not create a package. */
  async calculateCost(body: ShippingCostRequest): Promise<ShippingCostResult> {
    const raw = await this.http.request(`${BASE}/packages/cost`, 'POST', body);
    if (!isRecord(raw)) throw contractError('cost');
    const cost = num(raw.cost);
    if (cost === null || cost < 0) throw contractError('cost');
    const currency = text(raw.currency);
    return { cost: Math.round(cost * 100) / 100, currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null, raw };
  }

  packageStatus(identifier: PackageIdentifier): Promise<unknown> {
    return this.http.request(`${BASE}/packages/status?${new URLSearchParams(identifier)}`);
  }
  returnPackage(identifier: PackageIdentifier): Promise<unknown> {
    return this.http.request(`${BASE}/packages/return?${new URLSearchParams(identifier)}`, 'PUT');
  }
  async createShipment(): Promise<never> {
    throw AppError.serviceUnavailable('Logestechs shipment response/identifier mapping and create idempotency contract are required before shipment creation');
  }
}

/** Logestechs rejects payloads with `{ "error": "..." }` (observed: HTTP 403 "Invalid payload"). */
export function describeLogestechsError(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  return text(body.error) ?? text(body.message) ?? undefined;
}
