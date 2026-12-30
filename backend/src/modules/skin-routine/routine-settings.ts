import { z } from 'zod';

import type { AuditService } from '../audit/audit.service.js';
import type { SettingsRepository } from '../settings/settings.repository.js';
import { VersionedSetting } from '../settings/versioned-setting.js';

export const ROUTINE_SETTINGS_KEY = 'routine_settings';

const whole = (min: number, max: number) => z.number().int('Must be a whole number').min(min, `At least ${min}`).max(max, `At most ${max}`);

/** How routines are operated. What makes a product safe for a routine is not a setting. */
export const routineConfigSchema = z.strictObject({
  /** New routines and replaced products per customer in 24 hours. */
  changesPerDay: whole(5, 200),
  /** A reminder that is later than this many minutes is skipped instead of sent at an odd time. */
  reminderMaxDelayMinutes: whole(15, 180),
});
export type RoutineConfig = z.infer<typeof routineConfigSchema>;

/** Provisional, until there is experience with real customers. */
export const DEFAULT_ROUTINE_CONFIG: RoutineConfig = { changesPerDay: 30, reminderMaxDelayMinutes: 60 };

export const saveRoutineSettingsSchema = z.strictObject({ expectedVersion: z.number().int().min(0), config: routineConfigSchema });
export type SaveRoutineSettingsInput = z.infer<typeof saveRoutineSettingsSchema>;

export class RoutineSettingsService extends VersionedSetting<RoutineConfig> {
  constructor(repository: SettingsRepository, audit?: AuditService) {
    super({ key: ROUTINE_SETTINGS_KEY, schema: routineConfigSchema, defaults: DEFAULT_ROUTINE_CONFIG, auditAction: 'ROUTINE_SETTINGS_UPDATED' }, repository, audit);
  }
}
