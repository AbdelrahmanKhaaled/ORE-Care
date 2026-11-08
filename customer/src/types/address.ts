/** Saved delivery address (`/users/addresses`, backend `AddressResponse`). */
export interface Address {
  id: string;
  areaId: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  isDefault: boolean;
  area?: {
    id: string;
    name: string;
    cityId: string;
    cityName?: string;
    isDeliverable: boolean;
  } | null;
}

/**
 * Body of `POST /users/addresses`; `PATCH` accepts the same fields. City and area are typed by the
 * customer: the backend reuses a matching place or adds a new one.
 */
export interface AddressInput {
  cityName: string;
  areaName: string;
  label: string;
  recipientName: string;
  recipientPhone: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  isDefault: boolean;
}

/** `GET /users/delivery-areas`: active cities with their deliverable areas, offered as suggestions. */
export interface DeliveryCity {
  id: string;
  name: string;
  areas: { id: string; name: string }[];
}
