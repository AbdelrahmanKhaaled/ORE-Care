import type { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { AppSettingRecord, SettingsRepository } from './settings.repository.js';

interface Definition<T> {
  /** Row of `app_settings`. */
  key: string;
  schema: z.ZodType<T>;
  defaults: T;
  auditAction: string;
}

/**
 * A group of settings that is saved as a whole in one row of `app_settings`. Every save names the version it is based on, so
 * two administrators cannot overwrite each other, and is written to the audit log with the old and the new values.
 */
export class VersionedSetting<T> {
  constructor(
    private readonly definition: Definition<T>,
    private readonly repository: SettingsRepository,
    private readonly audit?: AuditService,
  ) {}

  /** Pass the transaction when there is one: a second connection could otherwise be waited for while holding the first. */
  async getConfig(db?: Prisma.TransactionClient): Promise<T> {
    return this.read(await this.repository.find(this.definition.key, db)).config;
  }

  async getState() {
    return this.toState(await this.repository.find(this.definition.key));
  }

  /** Replaces all settings. Refused when someone else saved since this copy was read. */
  async save({ expectedVersion, config }: { expectedVersion: number; config: T }, audit: AuditActorContext) {
    const { key } = this.definition;
    const stale = () => AppError.conflict('These settings were changed by someone else. Reload them and try again.', { reason: 'STALE_VERSION' });
    let previous: T;
    let saved: AppSettingRecord;
    try {
      ({ previous, saved } = await this.repository.runInTransaction(async (tx) => {
        await this.repository.lock(key, audit.adminId, tx);
        const current = this.read(await this.repository.find(key, tx));
        if (current.version !== expectedVersion) throw stale();
        const value = { version: current.version + 1, config } as unknown as Prisma.InputJsonObject;
        // The first save has no row to lock, so it must insert: of two first saves the second one is refused.
        const record = current.version === 0 && !current.exists
          ? await this.repository.create(key, value, audit.adminId, tx)
          : await this.repository.save(key, value, audit.adminId, tx);
        return { previous: current.config, saved: record };
      }));
    } catch (error) {
      if (typeof error === 'object' && error !== null && ['P2002', 'P2034'].includes(String((error as { code?: unknown }).code))) throw stale();
      throw error;
    }
    await this.audit?.log({
      ...audit, action: this.definition.auditAction, module: 'SETTINGS', entityType: 'AppSetting', entityId: key,
      oldValue: { version: expectedVersion, config: previous } as Prisma.InputJsonObject, newValue: { version: expectedVersion + 1, config } as Prisma.InputJsonObject,
    });
    return this.toState(saved);
  }

  /** A damaged row (only possible by editing the database) falls back to the defaults: it must never stop the shop. */
  private read(record: AppSettingRecord | null): { version: number; config: T; exists: boolean } {
    const { key, schema, defaults } = this.definition;
    if (!record) return { version: 0, config: defaults, exists: false };
    const value = record.value as { version?: unknown; config?: unknown } | null;
    const version = typeof value?.version === 'number' ? value.version : 0;
    const parsed = schema.safeParse(value?.config);
    if (parsed.success) return { version, config: parsed.data, exists: true };
    logger.error(`app_settings.${key} is malformed; the default settings are used`);
    return { version, config: defaults, exists: true };
  }

  private toState(record: AppSettingRecord | null) {
    const { version, config } = this.read(record);
    return {
      version,
      config,
      defaults: this.definition.defaults,
      updatedAt: record?.updatedAt ?? null,
      updatedBy: record?.updatedByUser ? { id: record.updatedByUser.id, fullName: record.updatedByUser.fullName } : null,
    };
  }
}
