import type { Cart, CartItem, Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

export type CartRecord = Pick<Cart, 'id' | 'userId' | 'couponId'>;

export type CartItemOwnership = Pick<CartItem, 'id' | 'cartId' | 'productId' | 'quantity'> & {
  cart: Pick<Cart, 'userId'>;
};

const cartSelect = {
  id: true,
  userId: true,
  couponId: true,
} satisfies Prisma.CartSelect;

export const cartItemDetailSelect = {
  id: true,
  productId: true,
  quantity: true,
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      sku: true,
      sizeValue: true,
      sizeUnit: true,
      regularPrice: true,
      salePrice: true,
      compareAtPrice: true,
      status: true,
      deletedAt: true,
      inventory: {
        select: { erpAvailable: true, reservedQuantity: true },
      },
      brand: { select: { id: true, name: true, slug: true } },
      images: {
        select: { url: true },
        orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        take: 1,
      },
    },
  },
} satisfies Prisma.CartItemSelect;

export type CartItemDetail = Prisma.CartItemGetPayload<{ select: typeof cartItemDetailSelect }>;

export class CartRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Finds the cart owned by a user.
   */
  async getCartByUserId(userId: string): Promise<CartRecord | null> {
    return this.prisma.cart.findUnique({
      where: { userId },
      select: cartSelect,
    });
  }

  /**
   * Creates an empty cart for a user. Upsert keeps concurrent first requests from
   * failing on the unique `userId` constraint.
   */
  async createCartForUser(id: string, userId: string): Promise<CartRecord> {
    try {
      return await this.prisma.cart.upsert({
        where: { userId },
        create: { id, userId },
        update: {},
        select: cartSelect,
      });
    } catch (error) {
      // MySQL has no single-statement upsert in Prisma, so the second of two first requests can still meet the constraint.
      if (typeof error !== 'object' || error === null || (error as { code?: unknown }).code !== 'P2002') throw error;
      return this.prisma.cart.findUniqueOrThrow({ where: { userId }, select: cartSelect });
    }
  }

  /**
   * Retrieves all items of a cart with the product, primary image and stock needed for display.
   */
  async getCartItems(cartId: string): Promise<CartItemDetail[]> {
    return this.prisma.cartItem.findMany({
      where: { cartId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: cartItemDetailSelect,
    });
  }

  /**
   * Finds a cart item by ID together with the owning user of its cart.
   */
  async getCartItemById(id: string): Promise<CartItemOwnership | null> {
    return this.prisma.cartItem.findUnique({
      where: { id },
      select: {
        id: true,
        cartId: true,
        productId: true,
        quantity: true,
        cart: { select: { userId: true } },
      },
    });
  }

  /**
   * Finds the cart line of a given product within a cart.
   */
  async getCartItemByProductId(
    cartId: string,
    productId: string,
  ): Promise<Pick<CartItem, 'id' | 'quantity'> | null> {
    return this.prisma.cartItem.findUnique({
      where: { cartId_productId: { cartId, productId } },
      select: { id: true, quantity: true },
    });
  }

  /**
   * Creates a new cart line and records the product addition. One nested write, so the line and
   * `lastActivityAt` are committed together or not at all.
   */
  async addCartItem(
    cartId: string,
    line: { id: string; productId: string; quantity: number },
    addedAt: Date,
  ): Promise<void> {
    await this.prisma.cart.update({
      where: { id: cartId },
      data: { lastActivityAt: addedAt, items: { create: line } },
      select: { id: true },
    });
  }

  /**
   * Raises the quantity of an existing line through an addition and records it, in one nested write.
   * Quantity edits from the cart page use `updateCartItemQuantity`, which leaves the timer alone.
   */
  async increaseCartItemQuantity(cartId: string, itemId: string, quantity: number, addedAt: Date): Promise<void> {
    await this.prisma.cart.update({
      where: { id: cartId },
      data: { lastActivityAt: addedAt, items: { update: { where: { id: itemId }, data: { quantity } } } },
      select: { id: true },
    });
  }

  /**
   * Sets the quantity of a cart line without counting as a product addition.
   */
  async updateCartItemQuantity(id: string, quantity: number): Promise<Pick<CartItem, 'id'>> {
    return this.prisma.cartItem.update({
      where: { id },
      data: { quantity },
      select: { id: true },
    });
  }

  /**
   * Deletes a cart line.
   */
  async deleteCartItem(id: string): Promise<void> {
    await this.prisma.cartItem.delete({
      where: { id },
    });
  }

  /**
   * Removes every line of a cart and returns how many were deleted.
   */
  async clearCart(cartId: string): Promise<number> {
    const result = await this.prisma.cartItem.deleteMany({
      where: { cartId },
    });
    return result.count;
  }
}
