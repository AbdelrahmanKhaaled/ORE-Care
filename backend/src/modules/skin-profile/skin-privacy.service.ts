import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import { NOTICE_VERSION } from '../skin-questionnaire/questionnaire.catalogue.js';
import type { PersonalizationInput } from './questionnaire-answers.validation.js';
import { activityPermission } from './activity-permission.js';
import { eraseBehaviour, eraseSkinData, lockCustomer } from './skin-data-erasure.js';

export type PersonalizationStatus = 'NOT_SET' | 'GRANTED' | 'DECLINED';

/** Choices about optional use of the skin profile, and deleting it. */
export class SkinPrivacyService {
  constructor(private readonly prisma: PrismaClient) {}

  async getPrivacy(userId: string) {
    const [latest, activity] = await Promise.all([
      this.prisma.skinPersonalizationConsent.findFirst({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { granted: true, noticeVersion: true, createdAt: true },
      }),
      activityPermission(this.prisma, userId),
    ]);
    return {
      personalization: {
        status: personalizationStatus(latest),
        noticeVersion: latest?.noticeVersion ?? null,
        decidedAt: latest?.createdAt ?? null,
      },
      /** Whether what the customer does in the shop may be used, and if not, why. */
      activity,
      currentNoticeVersion: NOTICE_VERSION,
    };
  }

  /**
   * Records the choice as a new row; earlier choices stay as evidence of what was agreed to. Allowing needs the current
   * notice, withdrawing never does and also deletes the recorded activity.
   */
  async setPersonalization(userId: string, { granted, noticeVersion }: PersonalizationInput) {
    if (granted && noticeVersion !== NOTICE_VERSION) {
      throw AppError.conflict('The information about how your answers are used has changed. Please review it again.', { reason: 'NOTICE_CHANGED' });
    }
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      await tx.skinPersonalizationConsent.create({ data: { id: generateUuidV7(), userId, granted, noticeVersion }, select: { id: true } });
      if (!granted) await eraseBehaviour(tx, userId);
    });
    return this.getPrivacy(userId);
  }

  /** Deletes all skin data, including past assessments. The personalisation choice stays so it keeps being respected. */
  async deleteAllSkinData(userId: string): Promise<{ message: string }> {
    await this.prisma.$transaction(async (tx) => {
      await lockCustomer(tx, userId);
      await eraseSkinData(tx, userId);
    });
    return { message: 'Your skin data was deleted' };
  }
}

export const personalizationStatus = (latest: { granted: boolean } | null | undefined): PersonalizationStatus =>
  !latest ? 'NOT_SET' : latest.granted ? 'GRANTED' : 'DECLINED';
