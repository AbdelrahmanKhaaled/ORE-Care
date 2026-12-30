import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { OrderStatus, ProductStatus, type OwnedProductUsage } from '../../generated/prisma/enums.js';
import { lockCustomer } from './skin-data-erasure.js';

export const MAX_OWNED_PRODUCTS = 50;
const MAX_SUGGESTIONS = 12;

const productSelect = {
  id: true,
  slug: true,
  name: true,
  nameAr: true,
  nameEn: true,
  status: true,
  deletedAt: true,
  brand: { select: { name: true } },
  images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' as const }, { sortOrder: 'asc' as const }], take: 1 },
} satisfies Prisma.ProductSelect;

type OwnedProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

/** Products a customer tells us they already own. Purchases are only ever suggested, never added for them. */
export class OwnedProductsService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(userId: string) {
    const rows = await this.prisma.customerOwnedProduct.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { usage: true, createdAt: true, updatedAt: true, product: { select: productSelect } },
    });
    return { items: rows.map(({ product, ...row }) => ({ ...row, product: toProduct(product) })), limit: MAX_OWNED_PRODUCTS };
  }

  /** Adds the product or changes how it is used. A product that is no longer sold can be kept but not newly added. */
  async put(userId: string, productId: string, usage: OwnedProductUsage) {
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const key = { userId_productId: { userId, productId } };
      if (await tx.customerOwnedProduct.findUnique({ where: key, select: { id: true } })) {
        await tx.customerOwnedProduct.update({ where: key, data: { usage }, select: { id: true } });
        return;
      }
      const product = await tx.product.findFirst({ where: { id: productId, status: ProductStatus.ACTIVE, deletedAt: null }, select: { id: true } });
      if (!product) throw AppError.notFound('Product not found');
      if ((await tx.customerOwnedProduct.count({ where: { userId } })) >= MAX_OWNED_PRODUCTS) {
        throw AppError.badRequest(`You can add up to ${MAX_OWNED_PRODUCTS} products`, { reason: 'OWNED_PRODUCTS_LIMIT', limit: MAX_OWNED_PRODUCTS });
      }
      await tx.customerOwnedProduct.create({ data: { id: generateUuidV7(), userId, productId, usage }, select: { id: true } });
    });
    return this.list(userId);
  }

  /** Removing something that is not there is not an error, so a repeated request is harmless. */
  async remove(userId: string, productId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      await tx.customerOwnedProduct.deleteMany({ where: { userId, productId } });
    });
    return this.list(userId);
  }

  /** Products from the customer's received orders that they have not added yet. Nothing is stored. */
  async suggestions(userId: string) {
    const products = await this.prisma.product.findMany({
      where: {
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        orderItems: { some: { order: { userId, status: { in: [OrderStatus.DELIVERED, OrderStatus.PICKED_UP] } } } },
        ownedBy: { none: { userId } },
      },
      orderBy: { name: 'asc' },
      take: MAX_SUGGESTIONS,
      select: productSelect,
    });
    return { items: products.map(toProduct) };
  }
}

function toProduct({ status, deletedAt, brand, images, ...product }: OwnedProduct) {
  return { ...product, brand: brand?.name ?? null, imageUrl: images[0]?.url ?? null, isAvailable: status === ProductStatus.ACTIVE && deletedAt === null };
}
