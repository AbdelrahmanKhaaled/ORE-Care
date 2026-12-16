import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { AdminSettingsController } from './settings.controller.js';
import { SettingsRepository } from './settings.repository.js';
import { ShippingSettingsService } from './shipping-settings.service.js';

export interface SettingsModuleDependencies {
  database: PrismaClient;
  auditService?: AuditService;
}

export interface SettingsModule {
  shippingSettings: ShippingSettingsService;
  controller: AdminSettingsController;
}

/** Admin-editable store settings. The admin routes are mounted by the admin module; checkout reads `shippingSettings`. */
export function createSettingsModule({ database, auditService }: SettingsModuleDependencies): SettingsModule {
  const shippingSettings = new ShippingSettingsService(new SettingsRepository(database), auditService);
  return { shippingSettings, controller: new AdminSettingsController(shippingSettings) };
}
