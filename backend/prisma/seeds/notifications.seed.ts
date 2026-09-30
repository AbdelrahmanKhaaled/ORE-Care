import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export async function seedNotifications(prisma: PrismaClient) {
  const customers = await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
    include: { orders: { take: 1 } },
  });

  if (customers.length === 0) {
    console.warn('[seedNotifications] No customers found, skipping');
    return { entity: 'notifications', total: 0, created: 0 };
  }

  let createdCount = 0;

  for (let i = 0; i < customers.length; i++) {
    const customer = customers[i]!;
    const recentOrder = customer.orders[0] ?? null;

    const existingCount = await prisma.notification.count({
      where: { userId: customer.id },
    });

    if (existingCount > 0) {
      continue;
    }

    const notifications = [
      // 1. Order Status Notification
      {
        type: 'ORDER_STATUS' as const,
        title: recentOrder ? `Order #${recentOrder.orderNumber} Status Updated` : 'Welcome to ORÈ CARE',
        body: recentOrder
          ? `Your order is currently ${recentOrder.status.toLowerCase().replace(/_/g, ' ')}. Track live courier progress in the app.`
          : 'Thank you for joining ORÈ CARE. Your personalized skincare journey begins today.',
        data: recentOrder ? { orderId: recentOrder.id, orderNumber: recentOrder.orderNumber } : {},
        readAt: i % 2 === 0 ? new Date(Date.now() - 3600000 * 12) : null,
        createdAt: new Date(Date.now() - 3600000 * 24),
      },
      // 2. Promotion Notification
      {
        type: 'PROMOTION' as const,
        title: 'Flash Sale: 20% Off La Roche-Posay Anthelios',
        body: 'Shield your skin against harmful UV rays with dermatological sun defense. Offer ends tonight at midnight!',
        data: { promoCode: 'SUN20', category: 'sunscreen' },
        readAt: i % 3 === 0 ? new Date(Date.now() - 3600000 * 4) : null,
        createdAt: new Date(Date.now() - 3600000 * 48),
      },
      // 3. Routine Reminder Notification
      {
        type: 'ROUTINE' as const,
        title: 'Time for your Evening Skincare Ritual',
        body: 'Do not forget your gentle cleanser and restorative barrier cream tonight to wake up with hydrated skin.',
        data: { routineTime: 'PM' },
        readAt: null,
        createdAt: new Date(Date.now() - 3600000 * 2),
      },
    ];

    for (const notif of notifications) {
      await prisma.notification.create({
        data: {
          id: generateUuidV7(),
          userId: customer.id,
          type: notif.type,
          title: notif.title,
          body: notif.body,
          data: notif.data,
          readAt: notif.readAt,
          createdAt: notif.createdAt,
        },
      });
      createdCount++;
    }
  }

  return { entity: 'notifications', total: customers.length * 3, created: createdCount };
}
