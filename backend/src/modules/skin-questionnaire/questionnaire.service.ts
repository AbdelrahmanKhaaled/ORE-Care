import { AppError } from '../../common/errors/AppError.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import { ADULT_ONLY_OPTION_CODES, DEFAULT_CONFIG, NOTICE_VERSION, QUESTION_KEYS, questionSpec } from './questionnaire.catalogue.js';
import type { DefinitionRecord, QuestionnaireRepository } from './questionnaire.repository.js';
import { findConfigProblems } from './questionnaire.rules.js';
import type { DefinitionOption, QuestionConfig, QuestionnaireConfig, QuestionnaireDefinition } from './questionnaire.types.js';
import type { SaveDraftInput } from './questionnaire.validation.js';

const NOTICE = {
  version: NOTICE_VERSION,
  textEn:
    'This assessment uses only the answers you give. It does not analyse photos and it is not a medical diagnosis. If you allow it, we use your answers and what you do in the store while signed in (products you look at, save, add to your cart, buy and rate) to suggest products. You can change this or delete this data at any time.',
  textAr:
    'يعتمد هذا التقييم على إجاباتك فقط. لا يحلل الصور وليس تشخيصًا طبيًا. إذا سمحت بذلك، نستخدم إجاباتك وما تفعله في المتجر أثناء تسجيل دخولك (المنتجات التي تشاهدها أو تحفظها أو تضيفها إلى السلة أو تشتريها أو تقيّمها) لاقتراح منتجات. يمكنك تغيير ذلك أو حذف هذه البيانات في أي وقت.',
};

export interface PublishedConfig {
  version: number;
  publishedAt: Date | null;
  config: QuestionnaireConfig;
}

export class QuestionnaireService {
  constructor(
    private readonly repository: QuestionnaireRepository,
    private readonly auditService?: AuditService,
  ) {}

  // ---- customers ----

  async getDefinition(): Promise<QuestionnaireDefinition> {
    return this.resolve(await this.currentConfig());
  }

  async getDefinitionVersion(version: number): Promise<QuestionnaireDefinition> {
    return this.resolve(await this.publishedConfig(version));
  }

  /** Version 1 is stored by the migration; the built-in copy only covers a database where it is missing. */
  async currentConfig(): Promise<PublishedConfig> {
    return toPublished(await this.repository.findLatest());
  }

  async publishedConfig(version: number): Promise<PublishedConfig> {
    const record = await this.repository.findVersion(version);
    if (!record && !(version === 1 && !(await this.repository.findLatest()))) throw AppError.notFound('Questionnaire version not found');
    return toPublished(record);
  }

  private async resolve({ version, publishedAt, config }: PublishedConfig): Promise<QuestionnaireDefinition> {
    const taxonomies = await this.repository.listTaxonomies();
    const options = (question: QuestionConfig): DefinitionOption[] => {
      const spec = questionSpec(question.key);
      const managed = spec.taxonomy
        ? taxonomies[spec.taxonomy].map((row) => ({
            value: row.id,
            code: row.code,
            labelEn: row.nameEn ?? row.name,
            labelAr: row.nameAr ?? row.nameEn ?? row.name,
            descriptionEn: 'description' in row ? (row.descriptionEn ?? row.description) : null,
            descriptionAr: 'description' in row ? (row.descriptionAr ?? null) : null,
            exclusive: false,
            adultsOnly: ADULT_ONLY_OPTION_CODES.has(row.code),
          }))
        : [];
      const fixed = question.options
        .filter((option) => option.isActive)
        .map(({ code, labelEn, labelAr }) => ({
          value: code,
          code,
          labelEn,
          labelAr,
          descriptionEn: null,
          descriptionAr: null,
          exclusive: spec.exclusive?.includes(code) ?? false,
          adultsOnly: false,
        }));
      return [...managed, ...fixed];
    };

    return {
      version,
      publishedAt,
      notice: NOTICE,
      screens: config.screens
        .map(({ questions, ...screen }) => ({
          ...screen,
          questions: questions
            .filter((question) => question.isActive)
            .map((question) => {
              const spec = questionSpec(question.key);
              const { key, titleEn, titleAr, descriptionEn, descriptionAr, visibleWhen } = question;
              return {
                key,
                type: spec.type,
                required: spec.required,
                titleEn,
                titleAr,
                descriptionEn,
                descriptionAr,
                visibleWhen,
                options: options(question),
                maxSelections: spec.maxSelections ?? null,
                min: spec.min ?? null,
                max: spec.max ?? null,
                currency: key === 'budget' ? STORE_CURRENCY : null,
              };
            }),
        }))
        .filter((screen) => screen.questions.length > 0),
    };
  }

  // ---- administration ----

  async getAdminState() {
    const [latest, draft] = await Promise.all([this.repository.findLatest(), this.repository.findDraft()]);
    return {
      current: { ...toPublished(latest), publishedBy: latest?.publishedBy ?? null },
      draft: draft ? toDraft(draft) : null,
      /** What the dashboard may offer for each question. */
      questions: QUESTION_KEYS.map((key) => {
        const spec = questionSpec(key);
        return { key, screen: spec.screen, type: spec.type, required: spec.required, protected: spec.protected, managedList: spec.taxonomy ?? null, conditionOn: spec.conditionOn ?? [] };
      }),
    };
  }

  async listVersions() {
    return { items: await this.repository.listVersions() };
  }

  /** The draft (or the published version when there is none) exactly as customers would see it. */
  async preview(): Promise<QuestionnaireDefinition & { isDraft: boolean }> {
    const [draft, current] = await Promise.all([this.repository.findDraft(), this.currentConfig()]);
    const shown = draft ? { version: current.version + 1, publishedAt: null, config: configOf(draft) } : current;
    return { ...(await this.resolve(shown)), isDraft: draft !== null };
  }

  /** `expectedRevision` 0 creates the draft. A draft that could not be published is refused here already. */
  async saveDraft({ expectedRevision, config }: SaveDraftInput, audit: AuditActorContext) {
    assertPublishable(config);
    if (expectedRevision === 0) {
      try {
        await this.repository.createDraft(config, audit.adminId);
      } catch (error) {
        if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002') throw stale();
        throw error;
      }
    } else if (!(await this.repository.updateDraft(expectedRevision, config, audit.adminId))) throw stale();
    await this.log(audit, 'SKIN_QUESTIONNAIRE_DRAFT_SAVED', { revision: expectedRevision + 1 });
    return this.getAdminState();
  }

  async discardDraft(expectedRevision: number, audit: AuditActorContext) {
    if (!(await this.repository.deleteDraft(expectedRevision))) throw stale();
    await this.log(audit, 'SKIN_QUESTIONNAIRE_DRAFT_DISCARDED', { revision: expectedRevision });
    return this.getAdminState();
  }

  /** Published versions are never edited again, so earlier answers keep the wording they were given for. */
  async publish(expectedRevision: number, audit: AuditActorContext) {
    const version = await this.repository.runInTransaction(async (tx) => {
      const draft = await this.repository.findDraft(tx);
      if (!draft || draft.revision !== expectedRevision) throw stale();
      assertPublishable(configOf(draft));
      const next = (toPublished(await this.repository.findLatest(tx)).version ?? 0) + 1;
      if (!(await this.repository.publishDraft(expectedRevision, next, audit.adminId, tx))) throw stale();
      return next;
    });
    await this.log(audit, 'SKIN_QUESTIONNAIRE_PUBLISHED', { version });
    return this.getAdminState();
  }

  private async log(audit: AuditActorContext, action: string, newValue: Prisma.InputJsonObject) {
    await this.auditService?.log({ ...audit, action, module: 'SKIN_PROFILES', entityType: 'SkinQuestionnaire', entityId: null, oldValue: null, newValue });
  }
}

const configOf = (record: DefinitionRecord) => record.config as unknown as QuestionnaireConfig;

function toPublished(record: DefinitionRecord | null): PublishedConfig {
  return record ? { version: record.version ?? 1, publishedAt: record.publishedAt, config: configOf(record) } : { version: 1, publishedAt: null, config: DEFAULT_CONFIG };
}

function toDraft(record: DefinitionRecord) {
  return { revision: record.revision, config: configOf(record), updatedAt: record.updatedAt, updatedBy: record.updatedBy };
}

function assertPublishable(config: QuestionnaireConfig) {
  const problems = findConfigProblems(config);
  if (problems.length > 0) throw AppError.validation(problems, problems.map((p) => p.message).join('. '));
}

function stale(): AppError {
  return AppError.conflict('This was changed by someone else. Reload it and try again.', { reason: 'STALE_VERSION' });
}
