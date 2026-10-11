import type { Prisma, Product, WishlistItem } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

const wishlistItemDetailSelect = {
  productId: true,
  createdAt: true,
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      shortDescription: true,
      isFeatured: true,
      ratingAvg: true,
      ratingCount: true,
      brand: {
        select: { id: true, name: true, slug: true },
      },
      images: {
        select: { url: true },
        orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        take: 1,
      },
      variants: {
        where: { isActive: true },
        orderBy: [{ price: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          sku: true,
          sizeValue: true,
          sizeUnit: true,
          price: true,
          compareAtPrice: true,
          inventory: { select: { quantityOnHand: true, lowStockThreshold: true } },
        },
      },
    },
  },
} satisfies Prisma.WishlistItemSelect;

export type WishlistItemDetail = Prisma.WishlistItemGetPayload<{
  select: typeof wishlistItemDetailSelect;
}>;

export type ProductStatusRecord = Pick<Product, 'id' | 'status' | 'deletedAt'>;

/**
 * The schema has no separate Wishlist table: a user's wishlist is the set of
 * `WishlistItem` rows keyed by `(userId, productId)`.
 */
export class WishlistRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Retrieves the user's wishlist items (newest first), skipping soft-deleted products.
   */
  async getWishlistItems(userId: string): Promise<WishlistItemDetail[]> {
    return this.prisma.wishlistItem.findMany({
      where: { userId, product: { deletedAt: null } },
      orderBy: [{ createdAt: 'desc' }, { productId: 'asc' }],
      select: wishlistItemDetailSelect,
    });
  }

  /**
   * Finds a single wishlist entry of a user.
   */
  async findWishlistItem(
    userId: string,
    productId: string,
  ): Promise<Pick<WishlistItem, 'userId' | 'productId'> | null> {
    return this.prisma.wishlistItem.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { userId: true, productId: true },
    });
  }

  /**
   * Adds a product to the user's wishlist.
   */
  async addWishlistItem(userId: string, productId: string): Promise<void> {
    await this.prisma.wishlistItem.create({
      data: { userId, productId },
      select: { productId: true },
    });
  }

  /**
   * Removes a product from the user's wishlist. Returns the number of deleted rows.
   */
  async removeWishlistItem(userId: string, productId: string): Promise<number> {
    const result = await this.prisma.wishlistItem.deleteMany({
      where: { userId, productId },
    });
    return result.count;
  }

  /**
   * Looks up a product's publication status.
   */
  async findProductById(productId: string): Promise<ProductStatusRecord | null> {
    return this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, status: true, deletedAt: true },
    });
  }
}
