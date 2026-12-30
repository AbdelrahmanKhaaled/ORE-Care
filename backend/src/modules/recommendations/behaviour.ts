import { v5 as uuidv5 } from 'uuid';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { SlidingWindowRateLimiter } from '../../common/utils/rate-limiter.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { activityPermission, agreedToActivity, type ActivityPermission } from '../skin-profile/activity-permission.js';
import { lockCustomer } from '../skin-profile/skin-data-erasure.js';
import type { ProductActivity } from './interest.js';
import { epoch, fromEpoch, keptPurchases } from './purchase-evidence.js';
import type { RecommendationContexts } from './recommendation-context.js';
import type { RecommendationConfig } from './recommendation-settings.js';
import type { RecommendationEventInput } from './recommendations.validation.js';

type Db = PrismaClient | Prisma.TransactionClient;
type EventRow = Prisma.RecommendationEventCreateManyInput;

/** Fixed: changing it would let a repeated event be stored a second time. */
const EVENT_NAMESPACE = 'b3f0c0a2-5c1d-4d43-9f0e-2f7a86c1d5a4';
const eventId = (...parts: string[]) => uuidv5(parts.join('|'), EVENT_NAMESPACE);

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Opening a product again within the same half hour is the same visit, however often the page is refreshed. */
export const VISIT_MS = 30 * MINUTE;
/** An app may send what happened while it was offline, but nothing older. */
const MAX_DELAY_MS = DAY;
const CLOCK_SKEW_MS = 5 * MINUTE;
const REQUESTS = { limit: 60, windowMs: MINUTE };
/** Visits stored per customer and day. A person does not reach it. */
const MAX_VISITS_PER_DAY = 300;
/** A cart addition belongs to a recommendation when the same customer clicked it at most this long before. */
export const CART_ATTRIBUTION_MS = DAY;
const MAX_HISTORY = { purchases: 300, others: 200 };

/** Whether what this customer does may be recorded and used: an adult's explicit yes to a notice that says so. */
const behaviourAllowed = async (db: Db, userId: string): Promise<boolean> => (await activityPermission(db, userId)) === 'ALLOWED';

export class BehaviourService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly contexts: RecommendationContexts,
    /** While personal suggestions are not released nothing is recorded about anyone. */
    private readonly released: boolean,
    private readonly now: () => Date = () => new Date(),
    private readonly limiter = new SlidingWindowRateLimiter(),
  ) {}

  async mayUseBehaviour(userId: string): Promise<boolean> {
    return this.released && behaviourAllowed(this.prisma, userId);
  }

  permissionOf(userId: string): Promise<ActivityPermission> {
    return activityPermission(this.prisma, userId);
  }

  agreed(userId: string): Promise<boolean> {
    return agreedToActivity(this.prisma, userId);
  }

  /**
   * Stores what a client reports. Every row's ID is made from what happened, so repeating a request, sending it twice at
   * once or refreshing a page stores nothing new. Purchases, carts, wishlists and ratings are not accepted here: the server
   * knows them itself.
   */
  async record(viewer: { userId: string | null; address: string }, events: RecommendationEventInput[]) {
    const { userId } = viewer;
    const decision = this.limiter.consume([{ key: `events:${userId ?? viewer.address}`, rule: REQUESTS }]);
    if (!decision.allowed) throw AppError.tooManyRequests('Too many requests. Please try again later.', { retryAfterSeconds: Math.ceil(decision.retryAfterMs / 1000) });

    const now = this.now();
    /** Rows that say what a customer did, and rows that only count how a section is used. */
    const visits: EventRow[] = [];
    const counts: EventRow[] = [];
    for (const event of events) {
      if (event.type === 'PRODUCT_VIEW') {
        const at = this.momentOf(event.occurredAt, now);
        if (!userId || !at) continue;
        const visit = String(Math.floor(at.getTime() / VISIT_MS));
        const type = event.source === 'SEARCH' ? 'SEARCH_OPEN' : 'PRODUCT_VIEW';
        visits.push({ id: eventId(userId, 'PRODUCT_VIEW', event.productId, visit), userId, type: 'PRODUCT_VIEW', productId: event.productId, occurredAt: at });
        if (type === 'SEARCH_OPEN') visits.push({ id: eventId(userId, type, event.productId, visit), userId, type, productId: event.productId, occurredAt: at });
        continue;
      }
      const context = this.contexts.read(event.contextId, userId, now);
      if (!context) continue;
      const base = { section: context.section, contextId: context.id, personal: context.personal, occurredAt: now };
      if (event.type === 'IMPRESSION') counts.push({ ...base, id: eventId(context.id, 'IMPRESSION'), type: 'IMPRESSION', productIds: context.productIds });
      else if (context.productIds.includes(event.productId)) counts.push({ ...base, id: eventId(context.id, 'CLICK', event.productId), type: 'CLICK', productId: event.productId });
    }

    const wanted = visits.length + counts.length;
    const stored = wanted === 0 ? 0 : await this.store(userId, visits, counts, now);
    return { received: events.length, stored };
  }

  /** The time the client gives, if it is believable. */
  private momentOf(value: Date | undefined, now: Date): Date | null {
    if (!value) return now;
    const age = now.getTime() - value.getTime();
    if (age > MAX_DELAY_MS || age < -CLOCK_SKEW_MS) return null;
    return age < 0 ? now : value;
  }

  private async store(userId: string | null, visits: EventRow[], counts: EventRow[], now: Date): Promise<number> {
    const ids = [...new Set([...visits, ...counts].flatMap((row) => (row.productId ? [row.productId] : [])))];
    const existing = new Set((await this.prisma.product.findMany({ where: { id: { in: ids }, status: 'ACTIVE', deletedAt: null }, select: { id: true } })).map((p) => p.id));
    const valid = (rows: EventRow[]) => rows.filter((row) => !row.productId || existing.has(row.productId));
    const insert = async (db: Db, rows: EventRow[]) => (rows.length === 0 ? 0 : (await db.recommendationEvent.createMany({ data: rows, skipDuplicates: true })).count);

    if (!userId || !(await this.mayUseBehaviour(userId))) return insert(this.prisma, valid(counts));
    // Withdrawing and deleting take the same lock: nothing can be written after them.
    return this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      if (!(await behaviourAllowed(tx, userId))) return insert(tx, valid(counts));
      const today = await tx.recommendationEvent.count({ where: { userId, type: 'PRODUCT_VIEW', occurredAt: { gte: new Date(now.getTime() - DAY) } } });
      const personal = today >= MAX_VISITS_PER_DAY ? [] : valid(visits);
      return insert(tx, [...personal, ...valid(counts).map((row) => ({ ...row, userId }))]);
    });
  }

  /**
   * Remembers that a cart addition followed a click on a recommendation. Called by the cart after the line is saved, so it
   * never delays or fails it. Without such a click nothing is stored.
   */
  async cartLineAdded(userId: string, productId: string, lineId: string): Promise<void> {
    try {
      if (!(await this.mayUseBehaviour(userId))) return;
      const now = this.now();
      await this.prisma.$transaction(async (tx) => {
        await lockCustomer(tx, userId);
        if (!(await behaviourAllowed(tx, userId))) return;
        const click = await tx.recommendationEvent.findFirst({
          where: { userId, type: 'CLICK', productId, occurredAt: { gte: new Date(now.getTime() - CART_ATTRIBUTION_MS) } }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        });
        if (!click) return;
        await tx.recommendationEvent.createMany({
          data: [{ id: eventId(userId, 'CART_ADD', lineId), userId, type: 'CART_ADD', productId, section: click.section, contextId: click.contextId, personal: click.personal, occurredAt: now }], skipDuplicates: true,
        });
      });
    } catch (error) {
      logger.warn('A cart addition could not be linked to a recommendation', error instanceof Error ? error.message : undefined);
    }
  }

  // ---- "Not interested" and history ----

  async setNotInterested(userId: string, productId: string): Promise<{ productId: string; notInterested: boolean }> {
    if ((await this.prisma.product.count({ where: { id: productId, deletedAt: null } })) === 0) throw AppError.notFound('Product not found');
    const id = eventId(userId, 'NOT_INTERESTED', productId);
    const occurredAt = this.now();
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const permission = await activityPermission(tx, userId);
      if (permission === 'AGE_RESTRICTED') throw AppError.conflict('This is only available to customers who told us they are 18 or older.', { reason: 'AGE_RESTRICTED' });
      if (permission !== 'ALLOWED') throw AppError.conflict('Allow personal suggestions first.', { reason: 'PERSONALIZATION_NOT_ALLOWED' });
      await tx.recommendationEvent.upsert({ where: { id }, create: { id, userId, type: 'NOT_INTERESTED', productId, occurredAt }, update: { occurredAt }, select: { id: true } });
    });
    return { productId, notInterested: true };
  }

  async clearNotInterested(userId: string, productId: string): Promise<{ productId: string; notInterested: boolean }> {
    await this.prisma.recommendationEvent.deleteMany({ where: { userId, type: 'NOT_INTERESTED', productId } });
    return { productId, notInterested: false };
  }

  /** Forgets everything recorded so far. The permission stays, so new activity is recorded again. */
  async clearHistory(userId: string): Promise<{ message: string }> {
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      await tx.recommendationEvent.deleteMany({ where: { userId } });
    });
    return { message: 'Your browsing history was deleted' };
  }

  // ---- reading ----

  /** Everything that counts as interest, one entry per product. Six bounded queries, whatever the customer's history. */
  async getActivity(userId: string, config: Pick<RecommendationConfig, 'retention'>): Promise<ProductActivity[]> {
    const since = new Date(this.now().getTime() - config.retention.days * DAY);
    const [events, wishlist, cart, reviews, purchases] = await Promise.all([
      this.prisma.recommendationEvent.groupBy({
        by: ['productId', 'type'],
        where: { userId, type: { in: ['PRODUCT_VIEW', 'SEARCH_OPEN', 'NOT_INTERESTED'] }, occurredAt: { gte: since } },
        _count: true, _max: { occurredAt: true }, orderBy: { _max: { occurredAt: 'desc' } }, take: MAX_HISTORY.others * 2,
      }),
      this.prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: MAX_HISTORY.others, select: { productId: true, createdAt: true } }),
      this.prisma.cartItem.findMany({ where: { cart: { userId } }, take: MAX_HISTORY.others, select: { productId: true, createdAt: true } }),
      this.prisma.productReview.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: MAX_HISTORY.others, select: { productId: true, rating: true, updatedAt: true } }),
      this.prisma.$queryRaw<Array<{ product_id: string; bought: unknown }>>(Prisma.sql`
        SELECT k.product_id, ${epoch(Prisma.sql`MAX(k.bought_at)`)} AS bought FROM (${keptPurchases(Prisma.sql`AND o.user_id = ${userId}`)}) k
        GROUP BY k.product_id ORDER BY MAX(k.bought_at) DESC, k.product_id LIMIT ${MAX_HISTORY.purchases}`),
    ]);
    const activity = new Map<string, ProductActivity>();
    const of = (productId: string) => {
      const entry = activity.get(productId) ?? { productId };
      activity.set(productId, entry);
      return entry;
    };
    for (const row of events) {
      const at = row._max.occurredAt;
      if (!row.productId || !at) continue;
      if (row.type === 'PRODUCT_VIEW') of(row.productId).views = { count: row._count, lastAt: at };
      else if (row.type === 'SEARCH_OPEN') of(row.productId).searchedAt = at;
      else of(row.productId).notInterestedAt = at;
    }
    for (const row of wishlist) of(row.productId).wishlistedAt = row.createdAt;
    for (const row of cart) of(row.productId).inCartAt = row.createdAt;
    for (const row of reviews) of(row.productId).rating = { stars: row.rating, at: row.updatedAt };
    for (const row of purchases) of(row.product_id).purchasedAt = fromEpoch(row.bought);
    return [...activity.values()];
  }
}
