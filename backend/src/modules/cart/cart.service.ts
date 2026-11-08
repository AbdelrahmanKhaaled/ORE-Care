import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { resolveVariantPricing } from '../../common/utils/variant-pricing.js';
import type { CouponsService } from '../coupons/coupons.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import { fromCents, stockOf, subtotalCentsOf, toCents, unavailableReasonOf } from './cart-lines.js';
import type { CartItemDetail, CartRecord, CartRepository } from './cart.repository.js';
import type {
  AddCartItemInput,
  ApplyCouponInput,
  CartItemResponse,
  CartLineOutcome,
  CartLineRequest,
  CartResponse,
  UpdateCartItemInput,
} from './cart.types.js';
import { MAX_CART_ITEM_QUANTITY } from './cart.validation.js';

/**
 * Only product additions (`addItem`, `addLines`) move the cart's `lastActivityAt`, the start of the
 * abandoned-cart timer; it is written in the same statement as the line it records.
 */
export class CartService {
  constructor(
    private readonly cartRepository: CartRepository,
    private readonly inventoryService: InventoryService,
    private readonly couponsService: CouponsService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Returns the authenticated user's cart, creating an empty one on first access.
   */
  async getCart(userId: string): Promise<CartResponse> {
    return this.loadCart(await this.getOrCreateCart(userId));
  }

  /**
   * Adds a variant to the cart, or increases its quantity if it is already there.
   */
  async addItem(userId: string, input: AddCartItemInput): Promise<CartResponse> {
    const available = await this.getAvailableStock(input.variantId);
    const cart = await this.getOrCreateCart(userId);
    const existingItem = await this.cartRepository.getCartItemByVariantId(cart.id, input.variantId);

    const requestedQuantity = (existingItem?.quantity ?? 0) + input.quantity;

    if (requestedQuantity > MAX_CART_ITEM_QUANTITY) {
      throw AppError.badRequest(
        `Quantity per item cannot exceed ${MAX_CART_ITEM_QUANTITY}`,
        { currentQuantity: existingItem?.quantity ?? 0, maxQuantity: MAX_CART_ITEM_QUANTITY },
      );
    }

    this.assertSufficientStock(requestedQuantity, available);

    if (existingItem) {
      await this.cartRepository.increaseCartItemQuantity(cart.id, existingItem.id, requestedQuantity, this.now());
    } else {
      await this.cartRepository.addCartItem(
        cart.id,
        { id: generateUuidV7(), variantId: input.variantId, quantity: requestedQuantity },
        this.now(),
      );
    }

    return this.loadCart(cart);
  }

  /**
   * Adds several lines at once (e.g. a reorder) without failing on the first problem: each line
   * is capped by stock and the per-item limit, and unavailable variants are skipped. Prices are
   * always the variant's current price, as for any cart item.
   */
  async addLines(
    userId: string,
    lines: ReadonlyArray<CartLineRequest>,
  ): Promise<{ cart: CartResponse; outcomes: Map<string, CartLineOutcome> }> {
    const requested = new Map<string, number>();
    for (const line of lines) requested.set(line.variantId, (requested.get(line.variantId) ?? 0) + line.quantity);

    const cart = await this.getOrCreateCart(userId);
    const outcomes = new Map<string, CartLineOutcome>();
    for (const [variantId, quantity] of requested) {
      let available: number;
      try {
        available = await this.getAvailableStock(variantId);
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 404) {
          outcomes.set(variantId, { added: 0, reason: 'UNAVAILABLE' });
          continue;
        }
        throw error;
      }

      const existingItem = await this.cartRepository.getCartItemByVariantId(cart.id, variantId);
      const current = existingItem?.quantity ?? 0;
      const target = Math.min(current + quantity, MAX_CART_ITEM_QUANTITY, Math.max(available, current));
      const added = target - current;
      if (added > 0) {
        if (existingItem) {
          await this.cartRepository.increaseCartItemQuantity(cart.id, existingItem.id, target, this.now());
        } else {
          await this.cartRepository.addCartItem(cart.id, { id: generateUuidV7(), variantId, quantity: target }, this.now());
        }
      }
      outcomes.set(variantId, { added, reason: added < quantity ? 'OUT_OF_STOCK' : null });
    }

    return { cart: await this.loadCart(cart), outcomes };
  }

  /**
   * Sets the quantity of a cart item owned by the user; quantity 0 removes the item.
   */
  async updateItemQuantity(
    userId: string,
    itemId: string,
    input: UpdateCartItemInput,
  ): Promise<CartResponse> {
    const item = await this.getOwnedCartItem(userId, itemId);

    if (input.quantity === 0) {
      await this.cartRepository.deleteCartItem(item.id);
      return this.getCart(userId);
    }

    const available = await this.getAvailableStock(item.variantId);
    this.assertSufficientStock(input.quantity, available);

    await this.cartRepository.updateCartItemQuantity(item.id, input.quantity);
    return this.getCart(userId);
  }

  /**
   * Removes a cart item owned by the user.
   */
  async removeItem(userId: string, itemId: string): Promise<CartResponse> {
    const item = await this.getOwnedCartItem(userId, itemId);
    await this.cartRepository.deleteCartItem(item.id);
    return this.getCart(userId);
  }

  /**
   * Removes every item from the user's cart. An attached coupon stays until the customer removes it.
   */
  async clearCart(userId: string): Promise<CartResponse> {
    const cart = await this.getOrCreateCart(userId);
    await this.cartRepository.clearCart(cart.id);
    return this.loadCart(cart);
  }

  /**
   * Validates a coupon code against the current cart and attaches it. The discount is always
   * computed server-side; the response carries the recalculated totals.
   */
  async applyCoupon(userId: string, input: ApplyCouponInput): Promise<CartResponse> {
    const cart = await this.getOrCreateCart(userId);
    const items = await this.cartRepository.getCartItems(cart.id);
    if (items.length === 0) {
      throw AppError.badRequest('Add products to your cart before applying a coupon.', { reason: 'CART_EMPTY' });
    }

    await this.couponsService.applyToCart({
      cartId: cart.id,
      userId,
      code: input.code,
      subtotalCents: subtotalCentsOf(items),
    });
    return this.getCart(userId);
  }

  /**
   * Detaches the cart's coupon, if any.
   */
  async removeCoupon(userId: string): Promise<CartResponse> {
    const cart = await this.getOrCreateCart(userId);
    if (cart.couponId) {
      await this.couponsService.removeFromCart(cart.id);
    }
    return this.getCart(userId);
  }

  private async getOrCreateCart(userId: string): Promise<CartRecord> {
    return (
      (await this.cartRepository.getCartByUserId(userId)) ??
      (await this.cartRepository.createCartForUser(generateUuidV7(), userId))
    );
  }

  /**
   * Items outside the user's cart are reported as not found so their existence is not revealed.
   */
  private async getOwnedCartItem(userId: string, itemId: string) {
    const item = await this.cartRepository.getCartItemById(itemId);

    if (!item || item.cart.userId !== userId) {
      throw AppError.notFound('Cart item not found');
    }

    return item;
  }

  /**
   * Delegates to the Inventory module, which enforces that the variant exists, is active,
   * and belongs to an ACTIVE, non-deleted product.
   */
  private async getAvailableStock(variantId: string): Promise<number> {
    try {
      const inventory = await this.inventoryService.getVariantInventory(variantId);
      return inventory.quantityOnHand;
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        throw AppError.notFound('Product variant is not available');
      }
      throw error;
    }
  }

  private assertSufficientStock(requested: number, available: number): void {
    if (requested > available) {
      throw AppError.conflict('Insufficient stock', { available, requested });
    }
  }

  private async loadCart(cart: CartRecord): Promise<CartResponse> {
    const items = await this.cartRepository.getCartItems(cart.id);
    const responseItems = items.map((item) => this.toCartItemResponse(item));

    const totalItems = responseItems.reduce((sum, item) => sum + item.quantity, 0);
    const subtotalCents = subtotalCentsOf(items);
    const coupon = await this.couponsService.describeForCart(cart.couponId, cart.userId, subtotalCents);
    const couponDiscountCents = coupon ? Math.round(coupon.discountAmount * 100) : 0;

    return {
      id: cart.id,
      items: responseItems,
      summary: {
        totalItems,
        totalPrice: fromCents(subtotalCents),
        couponDiscount: fromCents(couponDiscountCents),
        total: fromCents(subtotalCents - couponDiscountCents),
      },
      coupon,
    };
  }

  private toCartItemResponse(item: CartItemDetail): CartItemResponse {
    const { variant } = item;
    const { product } = variant;
    const pricing = resolveVariantPricing(variant);
    const unitPriceCents = toCents(pricing.price);
    const stock = stockOf(item);
    const unavailableReason = unavailableReasonOf(item);

    return {
      id: item.id,
      variantId: item.variantId,
      sku: variant.sku,
      sizeValue: variant.sizeValue !== null ? Number(variant.sizeValue) : null,
      sizeUnit: variant.sizeUnit,
      product: {
        id: product.id,
        name: product.name,
        slug: product.slug,
      },
      brand: { id: product.brand.id, name: product.brand.name, slug: product.brand.slug },
      availableQuantity: Math.min(stock, MAX_CART_ITEM_QUANTITY),
      unavailableReason,
      image: product.images[0]?.url ?? null,
      quantity: item.quantity,
      unitPrice: fromCents(unitPriceCents),
      compareAtPrice: pricing.compareAtPrice,
      subtotal: fromCents(unitPriceCents * item.quantity),
      isAvailable: unavailableReason === null,
    };
  }
}
