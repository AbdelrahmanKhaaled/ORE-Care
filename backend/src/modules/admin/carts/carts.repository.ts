import type { Prisma } from '../../../generated/prisma/client.js';
import { UserRole } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';
import { cartItemDetailSelect } from '../../cart/cart.repository.js';

const abandonedCartSelect = {
  id: true,
  couponId: true,
  lastActivityAt: true,
  user: { select: { id: true, fullName: true, phoneE164: true, email: true } },
  items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: cartItemDetailSelect },
} satisfies Prisma.CartSelect;

export type AbandonedCartRecord = Prisma.CartGetPayload<{ select: typeof abandonedCartSelect }>;

export interface AbandonedCartFilters {
  /** Carts whose last product addition is at or before this moment. */
  addedBefore: Date;
  skip: number;
  take: number;
  search?: string;
}

/**
 * A cart is abandoned when it belongs to a non-deleted customer, still has at least one line and its
 * last product addition is at least the threshold old. Checkout empties the cart, so ordered carts
 * drop out on their own.
 */
function abandonedWhere(addedBefore: Date, search?: string): Prisma.CartWhereInput {
  return {
    lastActivityAt: { not: null, lte: addedBefore },
    items: { some: {} },
    user: {
      role: UserRole.CUSTOMER,
      deletedAt: null,
      ...(search !== undefined && {
        OR: [{ fullName: { contains: search } }, { phoneE164: { contains: search } }, { email: { contains: search } }],
      }),
    },
  };
}

export class AdminCartsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Most recently abandoned first. */
  async listAbandoned(filters: AbandonedCartFilters): Promise<{ items: AbandonedCartRecord[]; total: number }> {
    const where = abandonedWhere(filters.addedBefore, filters.search);
    const [items, total] = await Promise.all([
      this.prisma.cart.findMany({
        where,
        orderBy: [{ lastActivityAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: abandonedCartSelect,
      }),
      this.prisma.cart.count({ where }),
    ]);
    return { items, total };
  }

  /** The cart only if it is abandoned right now. */
  async findAbandoned(id: string, addedBefore: Date): Promise<AbandonedCartRecord | null> {
    return this.prisma.cart.findFirst({
      where: { id, ...abandonedWhere(addedBefore) },
      select: abandonedCartSelect,
    });
  }
}
