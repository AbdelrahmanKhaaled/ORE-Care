import { AppError } from '../../common/errors/AppError.js';
import type { ProviderHttp } from './provider-http.js';

export const LOGESTECHS_LOOKUPS = {
  regions: '/address/regions', cities: '/address/cities', villages: '/address/villages',
  serviceTypes: '/packages/service-type', vehicleTypes: '/vehicle-types', parcelTypes: '/parcel-types',
} as const;

export type PackageIdentifier = { id: string } | { barcode: string } | { invoice: string };

export class LogestechsClient {
  constructor(private readonly http: ProviderHttp) {}

  lookup(kind: keyof typeof LOGESTECHS_LOOKUPS): Promise<unknown> {
    return this.http.request(`/secure/integration${LOGESTECHS_LOOKUPS[kind]}`);
  }
  cities(regionId: string): Promise<unknown> {
    return this.http.request(`/secure/integration/address/regions/${encodeURIComponent(regionId)}/cities`);
  }
  villages(cityId: string): Promise<unknown> {
    return this.http.request(`/secure/integration/address/cities/${encodeURIComponent(cityId)}/villages`);
  }
  packageStatus(identifier: PackageIdentifier): Promise<unknown> {
    return this.http.request(`/secure/integration/packages/status?${new URLSearchParams(identifier)}`);
  }
  returnPackage(identifier: PackageIdentifier): Promise<unknown> {
    return this.http.request(`/secure/integration/packages/return?${new URLSearchParams(identifier)}`, 'PUT');
  }

  /** Do not send guessed cost fields or infer a price from an undocumented response. */
  async calculateCost(): Promise<never> {
    throw AppError.serviceUnavailable('Logestechs cost request requirements and response schema are missing from the supplied collection');
  }
  async createShipment(): Promise<never> {
    throw AppError.serviceUnavailable('Logestechs shipment response/identifier mapping and create idempotency contract are required before shipment creation');
  }
}
