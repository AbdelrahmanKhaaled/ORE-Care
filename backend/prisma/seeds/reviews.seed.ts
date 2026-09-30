import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

const SAMPLE_COMMENTS_5 = [
  'Absolute holy grail product! Transformed my skin barrier within two weeks.',
  'Leaves my skin feeling deeply hydrated, plump, and never oily. 10/10 recommendation.',
  'Dermatologist recommended this to me and it did not disappoint. Extremely gentle.',
  'Obsessed with the texture. Lightweight, absorbs immediately with zero stickiness.',
  'The best skincare investment I have made this year. Cleared my redness completely.',
  'Noticeable radiance boost after 10 days of consistent morning use.',
];

const SAMPLE_COMMENTS_4 = [
  'Very solid formula! Effective and gentle, though a bit pricey without discounts.',
  'Works well for my combination skin. Helps control shine throughout the afternoon.',
  'Great packaging and pleasant formula. Visible results on dark spots after a month.',
  'Hydrates well without clogging my pores. Will likely repurchase.',
];

const SAMPLE_COMMENTS_3 = [
  'Decent product, but took longer than expected to see noticeable improvement.',
  'Good hydration, but slightly tacky finish if you apply too much.',
  'Average performance for the price point. Neither bad nor spectacular.',
];

const SAMPLE_COMMENTS_2 = [
  'Unfortunately broke me out slightly along my jawline. Might be too rich.',
  'Did not see any significant change in texture after four weeks of daily use.',
];

const SAMPLE_COMMENTS_1 = [
  'Caused stinging and irritation on my sensitive cheeks. Stopped using after 3 days.',
];

export async function seedReviews(prisma: PrismaClient) {
  const customers = await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
  });

  const products = await prisma.product.findMany({
    where: { status: 'ACTIVE' },
  });

  if (customers.length === 0 || products.length === 0) {
    console.warn('[seedReviews] Prerequisite customers or products missing, skipping');
    return { entity: 'reviews', total: 0, created: 0 };
  }

  let createdReviews = 0;

  // We want 100 reviews across 20 customers (5 reviews per customer)
  const reviewsPerCustomer = 5;
  const targetTotal = Math.min(100, customers.length * reviewsPerCustomer);

  for (let cIdx = 0; cIdx < customers.length; cIdx++) {
    const customer = customers[cIdx]!;

    for (let rIdx = 0; rIdx < reviewsPerCustomer; rIdx++) {
      if (createdReviews >= 100) break;

      // Select distinct product for this customer
      const product = products[(cIdx * reviewsPerCustomer + rIdx) % products.length]!;

      const existingReview = await prisma.productReview.findUnique({
        where: {
          userId_productId: {
            userId: customer.id,
            productId: product.id,
          },
        },
      });

      if (existingReview) {
        continue;
      }

      // Generate realistic rating distribution:
      // ~60% 5-star, 25% 4-star, 8% 3-star, 5% 2-star, 2% 1-star
      const dice = (cIdx * 7 + rIdx * 13) % 100;
      let rating: number;
      let commentPool: string[];

      if (dice < 60) {
        rating = 5;
        commentPool = SAMPLE_COMMENTS_5;
      } else if (dice < 85) {
        rating = 4;
        commentPool = SAMPLE_COMMENTS_4;
      } else if (dice < 93) {
        rating = 3;
        commentPool = SAMPLE_COMMENTS_3;
      } else if (dice < 98) {
        rating = 2;
        commentPool = SAMPLE_COMMENTS_2;
      } else {
        rating = 1;
        commentPool = SAMPLE_COMMENTS_1;
      }

      const comment = commentPool[(cIdx + rIdx) % commentPool.length]!;
      // Mark 4% as HIDDEN for moderation testing
      const status = dice === 42 || dice === 77 ? 'HIDDEN' : 'PUBLISHED';
      const daysAgo = 1 + ((cIdx * 3 + rIdx * 5) % 35);
      const createdAt = new Date(Date.now() - daysAgo * 86400000);

      await prisma.productReview.create({
        data: {
          id: generateUuidV7(),
          productId: product.id,
          userId: customer.id,
          rating,
          comment,
          status,
          createdAt,
          updatedAt: createdAt,
        },
      });

      createdReviews++;
    }
  }

  // Recalculate ratingAvg and ratingCount for all products
  for (const product of products) {
    const publishedReviews = await prisma.productReview.findMany({
      where: { productId: product.id, status: 'PUBLISHED' },
      select: { rating: true },
    });

    const count = publishedReviews.length;
    const avg = count > 0
      ? publishedReviews.reduce((sum, r) => sum + r.rating, 0) / count
      : 0;

    await prisma.product.update({
      where: { id: product.id },
      data: {
        ratingAvg: Number(avg.toFixed(2)),
        ratingCount: count,
      },
    });
  }

  return { entity: 'reviews', total: targetTotal, created: createdReviews };
}
