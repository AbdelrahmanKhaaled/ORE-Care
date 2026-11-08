import { AppError } from '../../../common/errors/AppError.js';
import { resolveVariantPricing } from '../../../common/utils/variant-pricing.js';
import { STORE_CURRENCY } from '../../../config/currency.js';
import { fromCents, stockOf, subtotalCentsOf, toCents, unavailableReasonOf } from '../../cart/cart-lines.js';
import { MAX_CART_ITEM_QUANTITY } from '../../cart/cart.validation.js';
import type { CouponsService } from '../../coupons/coupons.service.js';
import type { AbandonedCartDetail, AbandonedCartSummary, Paginated } from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { AbandonedCartListQueryInput } from '../admin.validation.js';
import type { AbandonedCartRecord, AdminCartsRepository } from './carts.repository.js';

/** A cart counts as abandoned this long after its last product addition. */
export const ABANDONED_CART_THRESHOLD_MS = 60 * 60 * 1000;

/** Abandoned status is worked out at read time from `lastActivityAt`; nothing is stored or scheduled. */
export class AdminCartsService {
  constructor(
    private readonly cartsRepository: AdminCartsRepository,
    private readonly couponsService: CouponsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listAbandoned(query: AbandonedCartListQueryInput): Promise<Paginated<AbandonedCartSummary>> {
    const { items, total } = await this.cartsRepository.listAbandoned({
      ...toSkipTake(query),
      search: query.search,
      addedBefore: this.addedBefore(),
    });
    return { items: items.map(toSummary), pagination: toPagination(query, total) };
  }

  async getAbandoned(id: string): Promise<AbandonedCartDetail> {
    const cart = await this.cartsRepository.findAbandoned(id, this.addedBefore());
    if (!cart) {
      throw AppError.notFound('Abandoned cart not found');
    }

    const summary = toSummary(cart);
    const subtotalCents = subtotalCentsOf(cart.items);
    const coupon = await this.couponsService.describeForCart(cart.couponId, cart.user.id, subtotalCents);
    const couponDiscountCents = coupon ? Math.round(coupon.discountAmount * 100) : 0;

    return {
      cartId: summary.cartId,
      customer: summary.customer,
      lastActivityAt: summary.lastActivityAt,
      abandonedSince: summary.abandonedSince,
      currency: summary.currency,
      items: cart.items.map((item) => {
        const { variant } = item;
        const pricing = resolveVariantPricing(variant);
        const unitPriceCents = toCents(pricing.price);
        const unavailableReason = unavailableReasonOf(item);
        return {
          productId: variant.product.id,
          productName: variant.product.name,
          brand: { id: variant.product.brand.id, name: variant.product.brand.name },
          variantId: variant.id,
          sku: variant.sku,
          sizeValue: variant.sizeValue !== null ? Number(variant.sizeValue) : null,
          sizeUnit: variant.sizeUnit,
          image: variant.product.images[0]?.url ?? null,
          quantity: item.quantity,
          unitPrice: fromCents(unitPriceCents),
          compareAtPrice: pricing.compareAtPrice,
          lineSubtotal: fromCents(unitPriceCents * item.quantity),
          availableQuantity: Math.min(stockOf(item), MAX_CART_ITEM_QUANTITY),
          isAvailable: unavailableReason === null,
          unavailableReason,
        };
      }),
      totals: {
        itemCount: summary.itemCount,
        totalUnits: summary.totalUnits,
        currentSubtotal: summary.currentSubtotal,
        couponDiscount: fromCents(couponDiscountCents),
        total: fromCents(subtotalCents - couponDiscountCents),
        unavailableItemCount: summary.unavailableItemCount,
      },
      coupon,
    };
  }

  /** Carts whose last addition is at or before this moment are abandoned (exactly one hour counts). */
  private addedBefore(): Date {
    return new Date(this.now().getTime() - ABANDONED_CART_THRESHOLD_MS);
  }
}

function toSummary(cart: AbandonedCartRecord): AbandonedCartSummary {
  // The repository only returns carts with a last addition; the fallback keeps the type honest.
  const lastActivityAt = cart.lastActivityAt ?? new Date(0);
  return {
    cartId: cart.id,
    customer: {
      id: cart.user.id,
      fullName: cart.user.fullName,
      phone: cart.user.phoneE164,
      email: cart.user.email,
    },
    itemCount: cart.items.length,
    totalUnits: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    currentSubtotal: fromCents(subtotalCentsOf(cart.items)),
    unavailableItemCount: cart.items.filter((item) => unavailableReasonOf(item) !== null).length,
    currency: STORE_CURRENCY,
    lastActivityAt,
    abandonedSince: new Date(lastActivityAt.getTime() + ABANDONED_CART_THRESHOLD_MS),
  };
}
