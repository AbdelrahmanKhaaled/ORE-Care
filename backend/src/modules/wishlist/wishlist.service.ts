import { AppError } from '../../common/errors/AppError.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import type { WishlistItemDetail, WishlistRepository } from './wishlist.repository.js';
import type {
  AddWishlistItemInput,
  WishlistAvailability,
  WishlistItemResponse,
  WishlistResponse,
} from './wishlist.types.js';

export class WishlistService {
  constructor(private readonly wishlistRepository: WishlistRepository) {}

  /**
   * Returns the authenticated user's wishlist. A user with no entries simply has an empty wishlist.
   */
  async getWishlist(userId: string): Promise<WishlistResponse> {
    const items = await this.wishlistRepository.getWishlistItems(userId);
    const responseItems = items.map((item) => this.toWishlistItemResponse(item));

    return {
      items: responseItems,
      totalItems: responseItems.length,
    };
  }

  /**
   * Adds an ACTIVE product to the user's wishlist; duplicates are rejected with 409.
   */
  async addItem(userId: string, input: AddWishlistItemInput): Promise<WishlistResponse> {
    const product = await this.wishlistRepository.findProductById(input.productId);

    if (!product || product.deletedAt !== null || product.status !== ProductStatus.ACTIVE) {
      throw AppError.notFound('Product not found or not available');
    }

    const existing = await this.wishlistRepository.findWishlistItem(userId, input.productId);
    if (existing) {
      throw AppError.conflict('Product is already in your wishlist');
    }

    try {
      await this.wishlistRepository.addWishlistItem(userId, input.productId);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('Product is already in your wishlist');
      }
      throw error;
    }

    return this.getWishlist(userId);
  }

  /**
   * Removes a product from the user's own wishlist.
   */
  async removeItem(userId: string, productId: string): Promise<WishlistResponse> {
    const removed = await this.wishlistRepository.removeWishlistItem(userId, productId);

    if (removed === 0) {
      throw AppError.notFound('Product is not in your wishlist');
    }

    return this.getWishlist(userId);
  }

  private toWishlistItemResponse(item: WishlistItemDetail): WishlistItemResponse {
    const { product } = item;
    const prices = product.variants.map((variant) => Number(variant.price));

    return {
      productId: item.productId,
      name: product.name,
      slug: product.slug,
      brand: {
        id: product.brand.id,
        name: product.brand.name,
        slug: product.brand.slug,
      },
      primaryImage: product.images[0]?.url ?? null,
      minPrice: prices.length > 0 ? Math.min(...prices) : null,
      availability: this.resolveAvailability(item),
      addedAt: item.createdAt,
    };
  }

  private resolveAvailability(item: WishlistItemDetail): WishlistAvailability {
    const { product } = item;

    if (product.status !== ProductStatus.ACTIVE || product.variants.length === 0) {
      return 'UNAVAILABLE';
    }

    const hasStock = product.variants.some((variant) => (variant.inventory?.quantityOnHand ?? 0) > 0);
    return hasStock ? 'IN_STOCK' : 'OUT_OF_STOCK';
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}
