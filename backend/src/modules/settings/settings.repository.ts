import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

const settingSelect = {
  key: true,
  value: true,
  updatedAt: true,
  updatedByUser: { select: { id: true, fullName: true } },
} satisfies Prisma.AppSettingSelect;

export type AppSettingRecord = Prisma.AppSettingGetPayload<{ select: typeof settingSelect }>;

/** Reads and writes rows of the existing `app_settings` key/value store. */
export class SettingsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  find(key: string, db: PrismaClient | Prisma.TransactionClient = this.prisma): Promise<AppSettingRecord | null> {
    return db.appSetting.findUnique({ where: { key }, select: settingSelect });
  }

  /** Takes the row lock (InnoDB) for the rest of the transaction; a no-op when the row does not exist yet. */
  async lock(key: string, updatedBy: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.appSetting.updateMany({ where: { key }, data: { updatedBy } });
  }

  save(
    key: string,
    value: Prisma.InputJsonObject,
    updatedBy: string,
    db: PrismaClient | Prisma.TransactionClient = this.prisma,
  ): Promise<AppSettingRecord> {
    return db.appSetting.upsert({
      where: { key },
      create: { key, value, updatedBy },
      update: { value, updatedBy },
      select: settingSelect,
    });
  }

  /** Fails with a unique constraint error when the key exists, so a first save cannot overwrite another first save. */
  create(key: string, value: Prisma.InputJsonObject, updatedBy: string, db: PrismaClient | Prisma.TransactionClient = this.prisma): Promise<AppSettingRecord> {
    return db.appSetting.create({ data: { key, value, updatedBy }, select: settingSelect });
  }

  runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }
}
