import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

type OrderStatusType =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

// Status distribution across 50 orders
const STATUS_DISTRIBUTION: OrderStatusType[] = [
  // 6 PENDING
  'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING',
  // 8 CONFIRMED
  'CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'CONFIRMED', 'CONFIRMED',
  // 8 PREPARING
  'PREPARING', 'PREPARING', 'PREPARING', 'PREPARING', 'PREPARING', 'PREPARING', 'PREPARING', 'PREPARING',
  // 8 OUT_FOR_DELIVERY
  'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY', 'OUT_FOR_DELIVERY',
  // 17 DELIVERED
  'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED',
  'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'DELIVERED',
  // 3 CANCELLED
  'CANCELLED', 'CANCELLED', 'CANCELLED',
];

export async function seedOrders(prisma: PrismaClient) {
  const customers = await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
    include: { addresses: { include: { area: { include: { city: true } } } } },
  });

  const products = await prisma.product.findMany({
    where: { status: 'ACTIVE' },
    include: { brand: true, variants: true, images: true },
  });

  const admin = await prisma.user.findFirst({
    where: { role: 'SUPER_ADMIN' },
  });

  if (customers.length === 0 || products.length === 0) {
    console.warn('[seedOrders] Prerequisite customers or products missing, skipping');
    return { entity: 'orders', total: 0, created: 0 };
  }

  let createdOrders = 0;
  const now = Date.now();

  for (let i = 0; i < STATUS_DISTRIBUTION.length; i++) {
    const orderNum = `ORD-2026-${String(i + 1).padStart(4, '0')}`;
    const targetStatus = STATUS_DISTRIBUTION[i]!;

    const existingOrder = await prisma.order.findUnique({
      where: { orderNumber: orderNum },
    });

    if (existingOrder) {
      continue;
    }

    const customer = customers[i % customers.length]!;
    const address = customer.addresses[0] ?? null;

    // Pick 1 to 3 items per order
    const itemCount = (i % 3) + 1;
    const orderItemsData: Array<{
      productId: string;
      variantId: string;
      productName: string;
      brandName: string;
      sku: string;
      sizeLabel: string;
      keyIngredient: string;
      imageUrl: string | null;
      unitPrice: number;
      originalUnitPrice: number;
      quantity: number;
      lineTotal: number;
    }> = [];

    let subtotal = 0;
    for (let k = 0; k < itemCount; k++) {
      const prod = products[(i * 3 + k) % products.length]!;
      const variant = prod.variants[0] ?? null;
      if (!variant) continue;

      const unitPrice = Number(variant.price);
      const originalUnitPrice = variant.compareAtPrice ? Number(variant.compareAtPrice) : unitPrice;
      const quantity = (k % 2) + 1;
      const lineTotal = unitPrice * quantity;
      subtotal += lineTotal;

      orderItemsData.push({
        productId: prod.id,
        variantId: variant.id,
        productName: prod.name,
        brandName: prod.brand.name,
        sku: variant.sku,
        sizeLabel: variant.sizeValue && variant.sizeUnit ? `${variant.sizeValue} ${variant.sizeUnit}` : 'Standard',
        keyIngredient: prod.keyIngredient ?? 'Active Complex',
        imageUrl: prod.images[0]?.url ?? null,
        unitPrice,
        originalUnitPrice,
        quantity,
        lineTotal,
      });
    }

    const deliveryFee = 50;
    const discountAmount = i % 4 === 0 ? 40 : 0;
    const totalAmount = Math.max(0, subtotal + deliveryFee - discountAmount);

    // Realistic timestamp: distributed across past 40 days
    // Older orders are delivered/cancelled; newer orders are pending/preparing
    const daysAgo = targetStatus === 'DELIVERED' || targetStatus === 'CANCELLED'
      ? 10 + (i % 30)
      : targetStatus === 'OUT_FOR_DELIVERY'
        ? 1 + (i % 3)
        : targetStatus === 'PREPARING'
          ? 2 + (i % 2)
          : (i % 3); // PENDING or CONFIRMED is recent (0-2 days ago)

    const placedAt = new Date(now - daysAgo * 86400000 - (i * 3600000));
    const completedAt = targetStatus === 'DELIVERED' ? new Date(placedAt.getTime() + 86400000 * 2) : null;
    const cancelledAt = targetStatus === 'CANCELLED' ? new Date(placedAt.getTime() + 3600000 * 4) : null;

    const orderId = generateUuidV7();

    // 1. Create Order
    await prisma.order.create({
      data: {
        id: orderId,
        orderNumber: orderNum,
        userId: customer.id,
        status: targetStatus,
        fulfillmentType: 'DELIVERY',
        currency: 'SAR',
        subtotalAmount: subtotal,
        discountAmount,
        deliveryFee,
        totalAmount,
        couponCode: discountAmount > 0 ? 'WELCOME40' : null,
        customerName: customer.fullName,
        customerPhone: customer.phoneE164,
        notes: i % 5 === 0 ? 'Please call before arrival at the gate.' : null,
        placedAt,
        completedAt,
        cancelledAt,
        cancelReason: targetStatus === 'CANCELLED' ? 'Customer requested cancellation via call center' : null,
        createdAt: placedAt,
        updatedAt: completedAt ?? placedAt,
      },
    });

    // 2. Create OrderItems
    for (const item of orderItemsData) {
      await prisma.orderItem.create({
        data: {
          id: generateUuidV7(),
          orderId,
          productId: item.productId,
          variantId: item.variantId,
          productName: item.productName,
          brandName: item.brandName,
          sku: item.sku,
          sizeLabel: item.sizeLabel,
          keyIngredient: item.keyIngredient,
          imageUrl: item.imageUrl,
          unitPrice: item.unitPrice,
          originalUnitPrice: item.originalUnitPrice,
          quantity: item.quantity,
          lineTotal: item.lineTotal,
        },
      });
    }

    // 3. Create OrderDelivery
    const cityName = address?.area?.city?.name ?? 'Cairo';
    const areaName = address?.area?.name ?? 'New Cairo';

    await prisma.orderDelivery.create({
      data: {
        orderId,
        addressId: address?.id ?? null,
        recipientName: customer.fullName,
        recipientPhone: customer.phoneE164,
        cityName,
        areaName,
        street: address?.street ?? `El-Teseen St, Sector ${i + 1}`,
        building: address?.building ?? `Building ${i * 2 + 1}`,
        floor: '2',
        apartment: `Apt ${i + 12}`,
        landmark: 'Near Waterway Mall',
        method: 'STANDARD',
        courierName: targetStatus === 'OUT_FOR_DELIVERY' || targetStatus === 'DELIVERED' ? 'Ahmed Mostafa' : null,
        courierPhone: targetStatus === 'OUT_FOR_DELIVERY' || targetStatus === 'DELIVERED' ? '+201012345678' : null,
        dispatchedAt: targetStatus === 'OUT_FOR_DELIVERY' || targetStatus === 'DELIVERED' ? new Date(placedAt.getTime() + 86400000) : null,
        deliveredAt: targetStatus === 'DELIVERED' ? completedAt : null,
        createdAt: placedAt,
        updatedAt: completedAt ?? placedAt,
      },
    });

    // 4. Create Payment
    const isPaid = targetStatus === 'DELIVERED';
    await prisma.payment.create({
      data: {
        id: generateUuidV7(),
        orderId,
        method: 'CASH_ON_DELIVERY',
        status: isPaid ? 'PAID' : targetStatus === 'CANCELLED' ? 'CANCELLED' : 'PENDING',
        amount: totalAmount,
        currency: 'SAR',
        paidAt: isPaid ? completedAt : null,
        collectedBy: isPaid ? admin?.id ?? null : null,
        provider: 'COD_CASH',
        providerReference: `COD-${orderNum}`,
        createdAt: placedAt,
        updatedAt: completedAt ?? placedAt,
      },
    });

    // 5. Create OrderStatusHistory chain
    // Every order starts with PENDING
    await prisma.orderStatusHistory.create({
      data: {
        id: generateUuidV7(),
        orderId,
        fromStatus: null,
        toStatus: 'PENDING',
        note: 'Order submitted by customer via mobile app',
        changedBy: customer.id,
        createdAt: placedAt,
      },
    });

    if (targetStatus !== 'PENDING') {
      const confirmTime = new Date(placedAt.getTime() + 1800000); // +30m
      await prisma.orderStatusHistory.create({
        data: {
          id: generateUuidV7(),
          orderId,
          fromStatus: 'PENDING',
          toStatus: targetStatus === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED',
          note: targetStatus === 'CANCELLED' ? 'Cancelled by customer' : 'Automated inventory verification confirmed',
          changedBy: admin?.id ?? null,
          createdAt: confirmTime,
        },
      });

      if (targetStatus !== 'CONFIRMED' && targetStatus !== 'CANCELLED') {
        const prepTime = new Date(placedAt.getTime() + 3600000); // +1h
        await prisma.orderStatusHistory.create({
          data: {
            id: generateUuidV7(),
            orderId,
            fromStatus: 'CONFIRMED',
            toStatus: 'PREPARING',
            note: 'Package dispatched to fulfillment staging',
            changedBy: admin?.id ?? null,
            createdAt: prepTime,
          },
        });

        if (targetStatus === 'OUT_FOR_DELIVERY' || targetStatus === 'DELIVERED') {
          const dispatchTime = new Date(placedAt.getTime() + 86400000); // +24h
          await prisma.orderStatusHistory.create({
            data: {
              id: generateUuidV7(),
              orderId,
              fromStatus: 'PREPARING',
              toStatus: 'OUT_FOR_DELIVERY',
              note: 'Assigned to courier for express doorstep delivery',
              changedBy: admin?.id ?? null,
              createdAt: dispatchTime,
            },
          });

          if (targetStatus === 'DELIVERED') {
            await prisma.orderStatusHistory.create({
              data: {
                id: generateUuidV7(),
                orderId,
                fromStatus: 'OUT_FOR_DELIVERY',
                toStatus: 'DELIVERED',
                note: 'Successfully handed over to recipient and cash collected',
                changedBy: admin?.id ?? null,
                createdAt: completedAt!,
              },
            });
          }
        }
      }
    }

    createdOrders++;
  }

  return { entity: 'orders', total: STATUS_DISTRIBUTION.length, created: createdOrders };
}
