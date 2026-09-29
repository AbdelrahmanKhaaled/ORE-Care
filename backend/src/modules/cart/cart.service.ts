import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { CartItemDetail, CartRecord, CartRepository } from './cart.repository.js';
import type {
  AddCartItemInput,
  CartItemResponse,
  CartResponse,
  UpdateCartItemInput,
} from './cart.types.js';
import { MAX_CART_ITEM_QUANTITY } from './cart.validation.js';

export class CartService {
  constructor(
    private readonly cartRepository: CartRepository,
    private readonly inventoryService: InventoryService,
  ) {}

  /**
   * Returns the authenticated user's cart, creating an empty one on first access.
   */
  async getCart(userId: string): Promise<CartResponse> {
    const existing = await this.cartRepository.getCartByUserId(userId);

    if (!existing) {
      const created = await this.cartRepository.createCartForUser(generateUuidV7(), userId);
      return this.buildCartResponse(created.id, []);
    }

    return this.loadCart(existing.id);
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
      await this.cartRepository.updateCartItemQuantity(existingItem.id, requestedQuantity);
    } else {
      await this.cartRepository.addCartItem({
        id: generateUuidV7(),
        cartId: cart.id,
        variantId: input.variantId,
        quantity: requestedQuantity,
      });
    }

    return this.loadCart(cart.id);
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
      return this.loadCart(item.cartId);
    }

    const available = await this.getAvailableStock(item.variantId);
    this.assertSufficientStock(input.quantity, available);

    await this.cartRepository.updateCartItemQuantity(item.id, input.quantity);
    return this.loadCart(item.cartId);
  }

  /**
   * Removes a cart item owned by the user.
   */
  async removeItem(userId: string, itemId: string): Promise<CartResponse> {
    const item = await this.getOwnedCartItem(userId, itemId);
    await this.cartRepository.deleteCartItem(item.id);
    return this.loadCart(item.cartId);
  }

  /**
   * Removes every item from the user's cart.
   */
  async clearCart(userId: string): Promise<CartResponse> {
    const cart = await this.getOrCreateCart(userId);
    await this.cartRepository.clearCart(cart.id);
    return this.buildCartResponse(cart.id, []);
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

  private async loadCart(cartId: string): Promise<CartResponse> {
    const items = await this.cartRepository.getCartItems(cartId);
    return this.buildCartResponse(cartId, items);
  }

  private buildCartResponse(cartId: string, items: CartItemDetail[]): CartResponse {
    const responseItems = items.map((item) => this.toCartItemResponse(item));

    const totalItems = responseItems.reduce((sum, item) => sum + item.quantity, 0);
    const totalPriceCents = responseItems.reduce((sum, item) => sum + toCents(item.subtotal), 0);

    return {
      id: cartId,
      items: responseItems,
      summary: {
        totalItems,
        totalPrice: fromCents(totalPriceCents),
      },
    };
  }

  private toCartItemResponse(item: CartItemDetail): CartItemResponse {
    const { variant } = item;
    const { product } = variant;
    const unitPriceCents = toCents(variant.price);
    const stock = variant.inventory?.quantityOnHand ?? 0;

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
      image: product.images[0]?.url ?? null,
      quantity: item.quantity,
      unitPrice: fromCents(unitPriceCents),
      compareAtPrice: variant.compareAtPrice !== null ? Number(variant.compareAtPrice) : null,
      subtotal: fromCents(unitPriceCents * item.quantity),
      isAvailable:
        variant.isActive &&
        product.deletedAt === null &&
        product.status === ProductStatus.ACTIVE &&
        stock >= item.quantity,
    };
  }
}

/** Money is summed in integer cents to avoid floating point drift. */
function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

function fromCents(cents: number): number {
  return cents / 100;
}
