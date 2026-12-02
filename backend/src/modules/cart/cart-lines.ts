import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import type { CartItemDetail } from './cart.repository.js';
import type { CartItemUnavailableReason } from './cart.types.js';

/**
 * Pricing and availability of cart lines, shared by the customer cart and the admin abandoned-cart
 * views so both always show the same numbers.
 */

/** Sellable stock of the line's product (ERP stock minus local reservations); a missing inventory row counts as none. */
export function stockOf(item: CartItemDetail): number {
  const inventory = item.product.inventory;
  return Math.max(0, (inventory?.erpAvailable ?? 0) - (inventory?.reservedQuantity ?? 0));
}

/** Why a line cannot be checked out as it is; null when it can. */
export function unavailableReasonOf(item: CartItemDetail): CartItemUnavailableReason | null {
  const { product } = item;
  if (product.deletedAt !== null || product.status !== ProductStatus.ACTIVE) {
    return 'PRODUCT_UNAVAILABLE';
  }
  const stock = stockOf(item);
  if (stock <= 0) return 'OUT_OF_STOCK';
  if (stock < item.quantity) return 'INSUFFICIENT_STOCK';
  return null;
}

/** Current unit price (ERP price rule), the price checkout charges. */
export function unitPriceCentsOf(item: CartItemDetail): number {
  return toCents(resolveProductPricing(item.product).price);
}

/** Sum of the lines at current prices, the same subtotal checkout charges. */
export function subtotalCentsOf(items: CartItemDetail[]): number {
  return items.reduce((sum, item) => sum + unitPriceCentsOf(item) * item.quantity, 0);
}

/** Money is summed in integer cents to avoid floating point drift. */
export function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}
