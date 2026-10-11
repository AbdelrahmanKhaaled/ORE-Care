import { AppError } from '../../common/errors/AppError.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import { MAX_CART_ITEM_QUANTITY } from '../cart/cart.validation.js';
import type { WishlistItemDetail, WishlistRepository } from './wishlist.repository.js';
import type {
  AddWishlistItemInput,
  WishlistAvailability,
  WishlistItemResponse,
  WishlistResponse,
  WishlistVariantResponse,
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
    const cheapest = product.variants.reduce<(typeof product.variants)[number] | undefined>(
      (lowest, variant) => (!lowest || Number(variant.price) < Number(lowest.price) ? variant : lowest),
      undefined,
    );
    const purchasable = product.status === ProductStatus.ACTIVE;

    return {
      productId: item.productId,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      isFeatured: product.isFeatured,
      brand: {
        id: product.brand.id,
        name: product.brand.name,
        slug: product.brand.slug,
      },
      primaryImage: product.images[0]?.url ?? null,
      minPrice: cheapest ? Number(cheapest.price) : null,
      compareAtPrice: cheapest?.compareAtPrice ? Number(cheapest.compareAtPrice) : null,
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      hasMultipleVariants: product.variants.length > 1,
      variants: purchasable ? product.variants.map((variant) => this.toVariantResponse(variant)) : [],
      availability: this.resolveAvailability(item),
      addedAt: item.createdAt,
    };
  }

  private toVariantResponse(variant: WishlistItemDetail['product']['variants'][number]): WishlistVariantResponse {
    const onHand = Math.max(0, variant.inventory?.quantityOnHand ?? 0);
    const lowStockThreshold = variant.inventory?.lowStockThreshold ?? 0;
    return {
      id: variant.id,
      sku: variant.sku,
      sizeValue: variant.sizeValue !== null ? Number(variant.sizeValue) : null,
      sizeUnit: variant.sizeUnit,
      price: Number(variant.price),
      compareAtPrice: variant.compareAtPrice !== null ? Number(variant.compareAtPrice) : null,
      isActive: true,
      stockStatus: onHand <= 0 ? 'OUT_OF_STOCK' : onHand <= lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK',
      availableQuantity: Math.min(onHand, MAX_CART_ITEM_QUANTITY),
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
