import { AppError } from '../../common/errors/AppError.js';
import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import { MAX_CART_ITEM_QUANTITY } from '../cart/cart.validation.js';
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
    const pricing = resolveProductPricing(product);
    const purchasable = product.status === ProductStatus.ACTIVE && product.deletedAt === null;
    const sellable = Math.max(0, (product.inventory?.erpAvailable ?? 0) - (product.inventory?.reservedQuantity ?? 0));
    const lowStockThreshold = product.inventory?.lowStockThreshold ?? 0;

    return {
      productId: item.productId,
      name: product.name,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      slug: product.slug,
      shortDescription: product.shortDescription,
      isFeatured: product.isFeatured,
      sku: product.sku,
      brand: product.brand ? { id: product.brand.id, name: product.brand.name, slug: product.brand.slug } : null,
      primaryImage: product.images[0]?.url ?? null,
      sizeValue: product.sizeValue !== null ? Number(product.sizeValue) : null,
      sizeUnit: product.sizeUnit,
      price: pricing.price,
      regularPrice: pricing.regularPrice,
      salePrice: pricing.salePrice,
      compareAtPrice: pricing.compareAtPrice,
      onSale: pricing.onSale,
      currency: product.currency,
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      stockStatus: sellable <= 0 ? 'OUT_OF_STOCK' : sellable <= lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK',
      inStock: purchasable && sellable > 0,
      availableQuantity: purchasable ? Math.min(sellable, MAX_CART_ITEM_QUANTITY) : 0,
      availability: this.resolveAvailability(purchasable, sellable),
      addedAt: item.createdAt,
    };
  }

  private resolveAvailability(purchasable: boolean, sellable: number): WishlistAvailability {
    if (!purchasable) {
      return 'UNAVAILABLE';
    }
    return sellable > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK';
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
