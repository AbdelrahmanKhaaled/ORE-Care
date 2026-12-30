import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { DEFAULT_TEMPLATE, type RoutineTemplateConfig, type StepDefinition } from './routine-template.js';

export type RoutineDb = PrismaClient | Prisma.TransactionClient;
export type Tx = Prisma.TransactionClient;

/** Bounds the work of one generation. The products with the highest admin priority are read first. */
export const MAX_CANDIDATES_PER_STEP = 150;

const productSelect = {
  id: true,
  slug: true,
  sku: true,
  name: true,
  nameAr: true,
  nameEn: true,
  status: true,
  deletedAt: true,
  regularPrice: true,
  salePrice: true,
  compareAtPrice: true,
  currency: true,
  sizeValue: true,
  sizeUnit: true,
  brand: { select: { name: true } },
  images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' as const }, { sortOrder: 'asc' as const }], take: 1 },
  inventory: { select: { erpAvailable: true, reservedQuantity: true } },
} satisfies Prisma.ProductSelect;
export type RoutineProduct = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

const routineInclude = { steps: { orderBy: [{ period: 'asc' as const }, { stepOrder: 'asc' as const }] } } satisfies Prisma.RoutineInclude;
export type RoutineRecord = Prisma.RoutineGetPayload<{ include: typeof routineInclude }>;

const creator = { createdBy: { select: { id: true, fullName: true } } } as const;

/** Rows without an engine version come from an old seed file and are not real routines. */
const generated = { engineVersion: { not: null } } as const;

export interface StepCounts {
  classified: number;
  incomplete: number;
  switchedOff: number;
  draft: number;
  pendingReview: number;
  needsRevision: number;
}
const NO_COUNTS: StepCounts = { classified: 0, incomplete: 0, switchedOff: 0, draft: 0, pendingReview: 0, needsRevision: 0 };
export const countsOf = (counts: Map<string, StepCounts>, stepId: string) => counts.get(stepId) ?? NO_COUNTS;

export class RoutineRepository {
  constructor(readonly prisma: PrismaClient) {}

  // ---- structure ----

  listStepDefinitions(db: RoutineDb = this.prisma): Promise<StepDefinition[]> {
    return db.routineStepDefinition.findMany({
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, nameEn: true, nameAr: true, sortOrder: true, defaultMorning: true, defaultEvening: true, isCore: true, isActive: true },
    });
  }

  activeSkinTypes() {
    return this.prisma.skinType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, code: true, name: true, nameAr: true } });
  }

  /** Active products assigned to each step, and what keeps the ones that cannot be used back. A product may count twice. */
  async countByStep(): Promise<Map<string, StepCounts>> {
    const rows = await this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
      SELECT pi.routine_step_id AS id, COUNT(*) AS classified, SUM(pi.missing_fields <> '') AS incomplete, SUM(pi.routine_enabled = 0) AS switchedOff,
        SUM(pi.review_status = 'DRAFT') AS draft, SUM(pi.review_status = 'PENDING_REVIEW') AS pendingReview, SUM(pi.review_status = 'NEEDS_REVISION') AS needsRevision
      FROM product_intelligence pi JOIN products p ON p.id = pi.product_id
      WHERE pi.routine_step_id IS NOT NULL AND p.status = 'ACTIVE' AND p.deleted_at IS NULL GROUP BY pi.routine_step_id`);
    return new Map(rows.map(({ id, ...counts }) => [String(id), Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)])) as unknown as StepCounts]));
  }

  async activeSkinTypeIds(): Promise<string[]> {
    return (await this.prisma.skinType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' }, select: { id: true } })).map((row) => row.id);
  }

  /** Version 1 is stored by the migration; the built-in copy only covers a database where it is missing. */
  async currentTemplate(db: RoutineDb = this.prisma) {
    const row = await db.routineTemplate.findFirst({ orderBy: { version: 'desc' }, include: creator });
    return row
      ? { version: row.version, config: row.config as unknown as RoutineTemplateConfig, note: row.note, createdAt: row.createdAt as Date | null, createdBy: row.createdBy }
      : { version: 1, config: DEFAULT_TEMPLATE, note: null, createdAt: null, createdBy: null };
  }

  async findTemplate(version: number) {
    const row = await this.prisma.routineTemplate.findUnique({ where: { version }, include: creator });
    return row && { version: row.version, config: row.config as unknown as RoutineTemplateConfig, note: row.note, createdAt: row.createdAt, createdBy: row.createdBy };
  }

  listTemplates() {
    return this.prisma.routineTemplate.findMany({ orderBy: { version: 'desc' }, take: 100, select: { version: true, note: true, createdAt: true, ...creator } });
  }

  /** The version is the primary key, so of two administrators saving at once only one can succeed. */
  async createTemplate(version: number, config: RoutineTemplateConfig, note: string | null, createdById: string): Promise<void> {
    await this.prisma.routineTemplate.create({ data: { version, config: config as unknown as Prisma.InputJsonValue, note, createdById }, select: { version: true } });
  }

  // ---- candidates ----

  /**
   * Products an administrator approved for these steps. Only narrows the search, with the same conditions as the product
   * list filter `routineEligibility=ELIGIBLE`; the decision itself is always `ProductIntelligenceService`'s. Written out so
   * that the database reads each step in order from `idx_product_intelligence_candidates` and stops at the limit.
   */
  async approvedProductIds(stepIds: string[]): Promise<{ ids: string[]; truncated: boolean }> {
    const lists = await Promise.all(
      stepIds.map((stepId) => this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT pi.product_id AS id FROM product_intelligence pi
        JOIN products p ON p.id = pi.product_id JOIN routine_step_definitions d ON d.id = pi.routine_step_id
        WHERE pi.routine_step_id = ${stepId} AND pi.review_status = 'APPROVED' AND pi.care_class = 'FACE_SKINCARE' AND pi.routine_enabled = 1 AND pi.missing_fields = ''
          AND d.is_active = 1 AND p.status = 'ACTIVE' AND p.deleted_at IS NULL
        ORDER BY pi.admin_priority DESC, pi.product_id LIMIT ${MAX_CANDIDATES_PER_STEP + 1}`)),
    );
    return { ids: lists.flatMap((list) => list.slice(0, MAX_CANDIDATES_PER_STEP).map((p) => p.id)), truncated: lists.some((list) => list.length > MAX_CANDIDATES_PER_STEP) };
  }

  async findProducts(ids: string[]): Promise<Map<string, RoutineProduct>> {
    const rows = ids.length === 0 ? [] : await this.prisma.product.findMany({ where: { id: { in: ids } }, select: productSelect });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** Products an administrator marked as similar, in either direction. Complementary products are not alternatives. */
  async similarProductIds(productId: string): Promise<Set<string>> {
    const rows = await this.prisma.productRelation.findMany({
      where: { type: 'SIMILAR', isActive: true, OR: [{ productId }, { relatedProductId: productId }] },
      select: { productId: true, relatedProductId: true },
    });
    return new Set(rows.map((row) => (row.productId === productId ? row.relatedProductId : row.productId)));
  }

  /**
   * Locks the approvals the routine was built on until it is saved, and returns what they are now. An administrator who
   * withdraws one at the same moment either comes first and is seen here, or waits and marks the saved routine.
   */
  async lockApprovals(productIds: string[], tx: Tx): Promise<Map<string, { version: number; safetyVersion: number }>> {
    if (productIds.length === 0) return new Map();
    const rows = await tx.$queryRaw<Array<{ product_id: string; version: number; safety_version: number }>>(
      Prisma.sql`SELECT product_id, version, safety_version FROM product_intelligence WHERE product_id IN (${Prisma.join([...productIds].sort())}) AND review_status = 'APPROVED' ORDER BY product_id FOR SHARE`,
    );
    return new Map(rows.map((row) => [row.product_id, { version: Number(row.version), safetyVersion: Number(row.safety_version) }]));
  }

  // ---- saved routines ----

  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, { timeout: 20_000 });
  }

  findActive(userId: string, db: RoutineDb = this.prisma): Promise<RoutineRecord | null> {
    return db.routine.findUnique({ where: { activeUserId: userId }, include: routineInclude });
  }

  /** Another customer's routine is reported like one that does not exist. */
  findOwned(userId: string, id: string, db: RoutineDb = this.prisma): Promise<RoutineRecord | null> {
    return db.routine.findFirst({ where: { id, userId, ...generated }, include: routineInclude });
  }

  findByKey(userId: string, idempotencyKey: string, db: RoutineDb = this.prisma): Promise<RoutineRecord | null> {
    return db.routine.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, include: routineInclude });
  }

  findById(id: string): Promise<(RoutineRecord & { user: { status: string; deletedAt: Date | null } }) | null> {
    return this.prisma.routine.findUnique({ where: { id }, include: { ...routineInclude, user: { select: { status: true, deletedAt: true } } } });
  }

  async list(userId: string, page: { skip: number; take: number }) {
    const where = { userId, ...generated };
    const [items, total] = await Promise.all([
      this.prisma.routine.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...page, include: { steps: { select: { status: true } } } }),
      this.prisma.routine.count({ where }),
    ]);
    return { items, total };
  }

  countSince(userId: string, since: Date, tx: Tx): Promise<number> {
    return tx.routine.count({ where: { userId, ...generated, createdAt: { gte: since } } });
  }

  /**
   * Archives the active routine if there is one. It is read first, under the customer's lock: an update that finds no row
   * would lock the gap in the index, and two customers who make their first routine at once would block each other.
   */
  async archiveActive(userId: string, tx: Tx): Promise<void> {
    const active = await tx.routine.findUnique({ where: { activeUserId: userId }, select: { id: true } });
    if (!active) return;
    await tx.routine.update({
      where: { id: active.id },
      select: { id: true },
      data: { activeUserId: null, isActive: false, archivedAt: new Date(), version: { increment: 1 }, reminderRevision: { increment: 1 } },
    });
  }

  async create(data: Omit<Prisma.RoutineUncheckedCreateInput, 'id' | 'steps'>, steps: Array<Omit<Prisma.RoutineStepUncheckedCreateWithoutRoutineInput, 'id'>>, tx: Tx): Promise<RoutineRecord> {
    return tx.routine.create({ data: { ...data, id: generateUuidV7(), steps: { create: steps.map((step) => ({ ...step, id: generateUuidV7() })) } }, include: routineInclude });
  }
}
