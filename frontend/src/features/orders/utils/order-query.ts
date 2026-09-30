import type { OrderListQuery } from "@/services/api/orders.api";
import type { OrderFilterValues } from "../types/order.types";

export const EMPTY_ORDER_FILTERS: OrderFilterValues = { search: "", status: "", from: "", to: "" };

/** Date inputs are local calendar days; the range covers the whole of both days. */
export function toDateRange(from: string, to: string): Pick<OrderListQuery, "from" | "to"> {
  return {
    from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
  };
}

export function hasActiveOrderFilters(filters: OrderFilterValues): boolean {
  return Boolean(filters.search.trim() || filters.status || filters.from || filters.to);
}

/** Full delivery address on one line, skipping missing parts. */
export function formatAddressLine(address: {
  building: string;
  street: string;
  floor: string | null;
  apartment: string | null;
}): string {
  return [
    address.building && `Bldg ${address.building}`,
    address.street,
    address.floor && `Floor ${address.floor}`,
    address.apartment && `Apt ${address.apartment}`,
  ]
    .filter(Boolean)
    .join(", ");
}
