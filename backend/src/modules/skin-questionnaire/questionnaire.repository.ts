import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { QuestionnaireConfig } from './questionnaire.types.js';

type Db = PrismaClient | Prisma.TransactionClient;

const actor = { select: { id: true, fullName: true } } as const;
const include = { updatedBy: actor, publishedBy: actor } satisfies Prisma.SkinQuestionnaireDefinitionInclude;
const DRAFT = 1;

export type DefinitionRecord = Prisma.SkinQuestionnaireDefinitionGetPayload<{ include: typeof include }>;

export class QuestionnaireRepository {
  constructor(private readonly prisma: PrismaClient) {}

  runInTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  findLatest(db: Db = this.prisma): Promise<DefinitionRecord | null> {
    return db.skinQuestionnaireDefinition.findFirst({ where: { version: { not: null } }, orderBy: { version: 'desc' }, include });
  }

  findVersion(version: number, db: Db = this.prisma): Promise<DefinitionRecord | null> {
    return db.skinQuestionnaireDefinition.findUnique({ where: { version }, include });
  }

  findDraft(db: Db = this.prisma): Promise<DefinitionRecord | null> {
    return db.skinQuestionnaireDefinition.findUnique({ where: { draftSlot: DRAFT }, include });
  }

  listVersions() {
    return this.prisma.skinQuestionnaireDefinition.findMany({
      where: { version: { not: null } },
      orderBy: { version: 'desc' },
      select: { version: true, publishedAt: true, publishedBy: actor },
    });
  }

  async createDraft(config: QuestionnaireConfig, adminId: string): Promise<void> {
    await this.prisma.skinQuestionnaireDefinition.create({
      data: { id: generateUuidV7(), draftSlot: DRAFT, config: json(config), updatedById: adminId },
      select: { id: true },
    });
  }

  /** False when the draft was changed, published or discarded by someone else first. */
  async updateDraft(expectedRevision: number, config: QuestionnaireConfig, adminId: string): Promise<boolean> {
    const { count } = await this.prisma.skinQuestionnaireDefinition.updateMany({
      where: { draftSlot: DRAFT, revision: expectedRevision },
      data: { config: json(config), updatedById: adminId, revision: { increment: 1 } },
    });
    return count === 1;
  }

  async deleteDraft(expectedRevision: number): Promise<boolean> {
    const { count } = await this.prisma.skinQuestionnaireDefinition.deleteMany({ where: { draftSlot: DRAFT, revision: expectedRevision } });
    return count === 1;
  }

  async publishDraft(expectedRevision: number, version: number, adminId: string, db: Db): Promise<boolean> {
    const { count } = await db.skinQuestionnaireDefinition.updateMany({
      where: { draftSlot: DRAFT, revision: expectedRevision },
      data: { draftSlot: null, version, publishedById: adminId, publishedAt: new Date() },
    });
    return count === 1;
  }

  /** Active, canonical options of the managed lists the questions use. */
  async listTaxonomies() {
    const where = { isActive: true };
    const orderBy = [{ sortOrder: 'asc' as const }, { name: 'asc' as const }];
    const select = { id: true, code: true, name: true, nameAr: true, nameEn: true } as const;
    const described = { ...select, description: true, descriptionAr: true, descriptionEn: true } as const;
    const [skinTypes, concerns, goals] = await Promise.all([
      this.prisma.skinType.findMany({ where, orderBy, select: described }),
      this.prisma.skinConcern.findMany({ where: { ...where, canonicalId: null }, orderBy, select: described }),
      this.prisma.beautyGoal.findMany({ where, orderBy, select }),
    ]);
    return { SKIN_TYPES: skinTypes, SKIN_CONCERNS: concerns, BEAUTY_GOALS: goals };
  }
}

const json = (config: QuestionnaireConfig) => config as unknown as Prisma.InputJsonValue;
