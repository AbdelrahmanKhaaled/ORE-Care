/**
 * One-off: publishes order ratings saved before they became product reviews, so they show on
 * product pages and in the dashboard. Only creates missing reviews; products the customer already
 * reviewed are skipped, so running it again is safe.
 *
 *   npm run reviews:backfill -w @ore-care/backend
 */
import { disconnectPrisma, prisma } from '../../src/database/prisma.js';
import { createReviewsModule } from '../../src/modules/reviews/reviews.module.js';

async function main(): Promise<void> {
  const { service } = createReviewsModule({ database: prisma });
  const reviews = await prisma.orderReview.findMany({
    select: {
      userId: true,
      rating: true,
      comment: true,
      order: { select: { items: { select: { id: true, productId: true } } } },
    },
  });

  for (const review of reviews) {
    const items = review.order.items.flatMap((item) => (item.productId ? [{ id: item.id, productId: item.productId }] : []));
    await service.publishOrderRating(review.userId, items, { rating: review.rating, comment: review.comment });
  }
  console.log(`Checked ${reviews.length} order rating(s); missing product reviews were published.`);
}

main()
  .catch((error: unknown) => {
    console.error('Order review backfill failed', error);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());
